import { describe, expect, it } from "vitest";
import {
  RESILIENCY_FACTOR,
  RESILIENCY_MIN_NODES,
  computeSizing,
  validateInput,
} from "../sizing";
import type { SizingInput } from "../types";

const baseInput = (over: Partial<SizingInput> = {}): SizingInput => ({
  vmCount: 50,
  vcpuPerVm: 4,
  ramPerVmGb: 16,
  storagePerVmGb: 200,
  cpuOvercommit: 4,
  ramOvercommit: 1,
  resiliencyFactor: "RF2",
  nodeModel: "NX-8155",
  cpuCoresPerNode: 64,
  ramPerNodeGb: 1024,
  storagePerNodeTb: 15.36,
  storageEfficiency: 0.85,
  snapshotReservePct: 10,
  growthHeadroomPct: 20,
  resilienceMode: "N+1",
  ...over,
});

describe("validateInput", () => {
  it("returns no errors for a valid baseline", () => {
    expect(validateInput(baseInput())).toEqual([]);
  });

  it("flags out-of-range numbers", () => {
    const errs = validateInput(baseInput({ vcpuPerVm: 0, ramPerNodeGb: 10 }));
    expect(errs.some((e) => e.includes("vCPU per VM"))).toBe(true);
    expect(errs.some((e) => e.includes("RAM per node"))).toBe(true);
  });

  it("flags non-numeric input", () => {
    const errs = validateInput(baseInput({ vmCount: NaN }));
    expect(errs.some((e) => e.includes("VM count"))).toBe(true);
  });

  it("allows vmCount = 0", () => {
    expect(validateInput(baseInput({ vmCount: 0 }))).toEqual([]);
  });
});

describe("computeSizing — baseline", () => {
  it("produces a valid result with the baseline input", () => {
    const r = computeSizing(baseInput());
    expect(r.valid).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.nodesRequired).toBeGreaterThan(0);
    expect(r.effectiveNodes).toBeGreaterThanOrEqual(r.nodesRequired);
  });

  it("returns invalid with errors for malformed input", () => {
    const r = computeSizing(baseInput({ vcpuPerVm: -1 }));
    expect(r.valid).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.nodesRequired).toBe(0);
  });

  it("reports no-workload warning when vmCount is 0", () => {
    const r = computeSizing(baseInput({ vmCount: 0 }));
    expect(r.valid).toBe(true);
    expect(r.warnings.some((w) => w.code === "no-workload")).toBe(true);
  });
});

describe("computeSizing — overcommit", () => {
  it("higher CPU overcommit reduces effective vCPU demand", () => {
    const a = computeSizing(baseInput({ cpuOvercommit: 2 }));
    const b = computeSizing(baseInput({ cpuOvercommit: 8 }));
    expect(b.demand.vcpuEffective).toBeLessThan(a.demand.vcpuEffective);
  });

  it("warns when CPU overcommit exceeds 6", () => {
    const r = computeSizing(baseInput({ cpuOvercommit: 7 }));
    expect(r.warnings.some((w) => w.code === "cpu-overcommit-high")).toBe(true);
  });

  it("warns when RAM overcommit exceeds 1", () => {
    const r = computeSizing(baseInput({ ramOvercommit: 1.5 }));
    expect(r.warnings.some((w) => w.code === "ram-overcommit")).toBe(true);
  });
});

describe("computeSizing — storage resiliency", () => {
  it("RF3 uses a 3x raw multiplier and more raw demand than RF2", () => {
    const rf2 = computeSizing(baseInput({ resiliencyFactor: "RF2" }));
    const rf3 = computeSizing(baseInput({ resiliencyFactor: "RF3" }));
    expect(RESILIENCY_FACTOR.RF3).toBe(3);
    expect(rf3.demand.storageRawTb).toBeGreaterThan(rf2.demand.storageRawTb);
  });

  it("EC4:2 uses a 1.5x raw multiplier", () => {
    expect(RESILIENCY_FACTOR["EC4:2"]).toBe(1.5);
    const r = computeSizing(baseInput({ resiliencyFactor: "EC4:2" }));
    expect(r.effectiveNodes).toBeGreaterThanOrEqual(RESILIENCY_MIN_NODES["EC4:2"]);
  });

  it("warns when storage efficiency is below 0.7", () => {
    const r = computeSizing(baseInput({ storageEfficiency: 0.6 }));
    expect(r.warnings.some((w) => w.code === "storage-efficiency-low")).toBe(true);
  });
});

describe("computeSizing — growth headroom", () => {
  it("more headroom yields >= required nodes and headroom applies before resiliency", () => {
    const low = computeSizing(baseInput({ growthHeadroomPct: 0 }));
    const high = computeSizing(baseInput({ growthHeadroomPct: 50 }));
    expect(high.nodesRequired).toBeGreaterThanOrEqual(low.nodesRequired);
    expect(high.nodesRequired).toBeGreaterThanOrEqual(high.baseNodesRequired);
  });

  it("warns when growth headroom is below 20%", () => {
    const r = computeSizing(baseInput({ growthHeadroomPct: 10 }));
    expect(r.warnings.some((w) => w.code === "headroom-low")).toBe(true);
  });
});

describe("computeSizing — resiliency feasibility", () => {
  it("N+1 on RF2 baseline passes", () => {
    const r = computeSizing(baseInput({ resilienceMode: "N+1" }));
    expect(r.resiliency.mode).toBe("N+1");
    expect(r.resiliency.pass).toBe(true);
  });

  it("tiny clusters with RF3 fail resiliency", () => {
    const r = computeSizing(
      baseInput({
        vmCount: 1,
        vcpuPerVm: 1,
        ramPerVmGb: 1,
        storagePerVmGb: 10,
        cpuOvercommit: 1,
        resiliencyFactor: "RF3",
        resilienceMode: "N+0",
        growthHeadroomPct: 0,
      })
    );
    expect(r.resiliency.pass).toBe(false);
    expect(r.warnings.some((w) => w.code === "resiliency-infeasible")).toBe(true);
  });

  it("effective nodes honor the resiliency minimum node count", () => {
    const r = computeSizing(
      baseInput({ vmCount: 1, vcpuPerVm: 1, ramPerVmGb: 1, storagePerVmGb: 5, cpuOvercommit: 1 })
    );
    expect(r.effectiveNodes).toBeGreaterThanOrEqual(RESILIENCY_MIN_NODES.RF2);
  });
});

describe("computeSizing — shape invariant", () => {
  it("strictly pure: same input returns equal numeric output", () => {
    const a = computeSizing(baseInput());
    const b = computeSizing(baseInput());
    expect(a.nodesRequired).toBe(b.nodesRequired);
    expect(a.clusterRawTb).toBe(b.clusterRawTb);
    expect(a.clusterUsableTb).toBe(b.clusterUsableTb);
  });

  it("cluster totals scale with effective node count", () => {
    const r = computeSizing(baseInput());
    expect(r.clusterRawTb).toBeGreaterThan(0);
    expect(r.clusterUsableTb).toBeLessThanOrEqual(r.clusterRawTb);
  });
});