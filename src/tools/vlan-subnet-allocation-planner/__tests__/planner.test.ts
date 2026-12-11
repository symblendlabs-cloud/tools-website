import { describe, expect, it } from "vitest";
import { planAllocation } from "../planner";
import type { PlanRow, VlanInput } from "../types";

const v = (vlanId: number, hosts: number, name = `VLAN${vlanId}`): VlanInput => ({
  vlanId,
  name,
  hosts,
});

function at(rows: PlanRow[], index: number): PlanRow {
  const row = rows[index];
  if (row === undefined) throw new Error(`Missing row at index ${index}`);
  return row;
}

function byVlan(rows: PlanRow[], vlanId: number): PlanRow {
  const row = rows.find((r) => r.vlanId === vlanId);
  if (row === undefined) throw new Error(`Missing row for VLAN ${vlanId}`);
  return row;
}

describe("planner", () => {
  it("plans sequential subnets in a /16", () => {
    const result = planAllocation({
      baseCidr: "10.0.0.0/16",
      vlans: [v(10, 50), v(20, 200), v(30, 100)],
      strategy: "sequential",
      reserveGateway: true,
      startOffset: 0,
    });
    expect(result.rows).toHaveLength(3);
    // vlan 10: /26 at 10.0.0.0/26 (64 addrs)
    expect(byVlan(result.rows, 10).network).toBe("10.0.0.0");
    expect(byVlan(result.rows, 10).prefix).toBe(26);
    expect(byVlan(result.rows, 10).gateway).toBe("10.0.0.1");
    // vlan 20: /24 must be /24-aligned, so it aligns up to 10.0.1.0
    expect(byVlan(result.rows, 20).network).toBe("10.0.1.0");
    expect(byVlan(result.rows, 20).prefix).toBe(24);
    // vlan 30: /25 starts at 10.0.2.0
    expect(byVlan(result.rows, 30).network).toBe("10.0.2.0");
    expect(byVlan(result.rows, 30).prefix).toBe(25);
    expect(result.summary.warnings).toHaveLength(0);
    expect(result.summary.subnetCount).toBe(3);
  });

  it("best-fit orders by size descending", () => {
    const result = planAllocation({
      baseCidr: "10.0.0.0/24",
      vlans: [v(1, 10), v(2, 100), v(3, 30)],
      strategy: "best-fit",
      reserveGateway: true,
      startOffset: 0,
    });
    // best-fit allocates largest first: vlan 2 (/25) then vlan 3 (/27) then vlan 1 (/28)
    expect(byVlan(result.rows, 2).network).toBe("10.0.0.0");
    expect(byVlan(result.rows, 2).prefix).toBe(25);
    expect(byVlan(result.rows, 3).network).toBe("10.0.0.128");
    expect(byVlan(result.rows, 1).network).toBe("10.0.0.160");
  });

  it("warns on duplicate VLAN IDs", () => {
    const result = planAllocation({
      baseCidr: "10.0.0.0/24",
      vlans: [v(1, 10), v(1, 20)],
      strategy: "sequential",
      reserveGateway: false,
      startOffset: 0,
    });
    expect(result.rows).toHaveLength(1);
    expect(result.summary.warnings.some((w) => w.includes("Duplicate"))).toBe(true);
  });

  it("marks exhaustion without dropping rows", () => {
    const result = planAllocation({
      baseCidr: "10.0.0.0/24",
      vlans: [v(1, 200), v(2, 200), v(3, 200)],
      strategy: "sequential",
      reserveGateway: false,
      startOffset: 0,
    });
    expect(result.rows).toHaveLength(3);
    expect(at(result.rows, 0).fits).toBe(true);
    expect(at(result.rows, 1).fits).toBe(false);
    expect(result.summary.warnings.length).toBeGreaterThan(0);
  });

  it("handles /31", () => {
    const result = planAllocation({
      baseCidr: "10.0.0.0/31",
      vlans: [v(1, 2)],
      strategy: "sequential",
      reserveGateway: true,
      startOffset: 0,
    });
    expect(at(result.rows, 0).fits).toBe(true);
    expect(at(result.rows, 0).prefix).toBe(31);
    expect(at(result.rows, 0).gateway).toBeNull();
  });

  it("computes utilization", () => {
    const result = planAllocation({
      baseCidr: "10.0.0.0/24",
      vlans: [v(1, 100)],
      strategy: "sequential",
      reserveGateway: false,
      startOffset: 0,
    });
    expect(result.summary.totalAddresses).toBe(256);
    expect(result.summary.allocatedAddresses).toBe(128);
    expect(result.summary.utilizationPct).toBe(50);
  });
});