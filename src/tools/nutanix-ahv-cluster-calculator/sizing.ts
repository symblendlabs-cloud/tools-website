/**
 * Nutanix AHV Cluster Calculator — pure sizing logic.
 *
 * No DOM, no network, no React. mathjs used for safe arithmetic on TB math
 * (multiply/divide/round/ceil) to avoid float drift at display boundaries.
 */
import { ceil, divide, multiply, round } from "mathjs";
import type {
  NodeBreakdown,
  ResiliencyCheck,
  ResilienceMode,
  ResiliencyFactor,
  SizingInput,
  SizingResult,
  SizingWarning,
} from "./types";

/** Minimum node counts for storage resiliency configurations on AHV. */
export const RESILIENCY_MIN_NODES: Record<ResiliencyFactor, number> = {
  RF2: 3,
  RF3: 4,
  "EC4:2": 6,
  "EC4:1": 4,
};

/** Raw-to-usable multiplier per resiliency factor (raw copies kept). */
export const RESILIENCY_FACTOR: Record<ResiliencyFactor, number> = {
  RF2: 2,
  RF3: 3,
  "EC4:2": 1.5, // 4 data + 2 parity -> 1.5x raw
  "EC4:1": 1.25, // 4 data + 1 parity -> 1.25x raw
};

/** Node count to survive per resilience mode. */
const RESILIENCE_LOSS: Record<ResilienceMode, number> = {
  "N+0": 0,
  "N+1": 1,
  "N+2": 2,
};

const EPS = 1e-9;

const asNumber = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : NaN;
};

const r2 = (n: number): number =>
  Number(round(Number.isFinite(n) ? n : 0, 2));

const r1 = (n: number): number =>
  Number(round(Number.isFinite(n) ? n : 0, 1));

const pct = (used: number, total: number): number => {
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= EPS) return 0;
  return r1(divide(multiply(used, 100), total) as unknown as number);
};

/** Validate numeric fields against the contract constraints. */
export function validateInput(input: SizingInput): string[] {
  const errors: string[] = [];
  const num = (label: string, v: number, min: number, max: number) => {
    const n = asNumber(v);
    if (Number.isNaN(n)) errors.push(`${label} must be a number.`);
    else if (n < min || n > max) errors.push(`${label} must be between ${min} and ${max}.`);
  };

  num("VM count", input.vmCount, 0, 10000);
  num("vCPU per VM", input.vcpuPerVm, 1, 256);
  num("RAM per VM (GB)", input.ramPerVmGb, 0.5, 2048);
  num("Storage per VM (GB)", input.storagePerVmGb, 1, 65536);
  num("CPU overcommit", input.cpuOvercommit, 1, 8);
  num("RAM overcommit", input.ramOvercommit, 1, 4);
  num("CPU cores per node", input.cpuCoresPerNode, 8, 256);
  num("RAM per node (GB)", input.ramPerNodeGb, 32, 4096);
  num("Storage per node (TB)", input.storagePerNodeTb, 0.5, 256);
  num("Storage efficiency", input.storageEfficiency, 0.5, 1);
  num("Snapshot reserve (%)", input.snapshotReservePct, 0, 50);
  num("Growth headroom (%)", input.growthHeadroomPct, 0, 100);

  if (!(input.resiliencyFactor in RESILIENCY_FACTOR)) errors.push("Invalid resiliency factor.");
  if (!(input.resilienceMode in RESILIENCE_LOSS)) errors.push("Invalid resilience mode.");
  return errors;
}

/** Compute a full sizing result from validated input. Pure. */
export function computeSizing(input: SizingInput): SizingResult {
  const errors = validateInput(input);
  const warnings: SizingWarning[] = [];

  if (errors.length > 0) {
    return emptyResult(errors, warnings);
  }

  const vmCount = Math.trunc(input.vmCount);
  const rfFactor = RESILIENCY_FACTOR[input.resiliencyFactor];
  const loss = RESILIENCE_LOSS[input.resilienceMode];

  // --- Demand (post-overcommit) ---
  const vcpuTotal = multiply(vmCount, input.vcpuPerVm) as unknown as number;
  const vcpuEffective = divide(vcpuTotal, input.cpuOvercommit) as unknown as number;
  const ramTotalGb = multiply(vmCount, input.ramPerVmGb) as unknown as number;
  const ramEffectiveGb = divide(ramTotalGb, input.ramOvercommit) as unknown as number;
  const storageUsableTb = divide(
    multiply(vmCount, input.storagePerVmGb),
    1024
  ) as unknown as number;
  // Raw = usable * RF / efficiency, then add snapshot reserve.
  const storageRawTbDemand = divide(
    multiply(storageUsableTb, rfFactor),
    input.storageEfficiency
  ) as unknown as number;

  if (vmCount === 0) {
    warnings.push({
      code: "no-workload",
      severity: "info",
      message: "No workload defined (VM count is 0). Results show baseline capacity.",
    });
  }

  // --- Node count from each dimension (before growth headroom / resilience) ---
  const cpuPerNodeEff = input.cpuCoresPerNode;
  const cpuNodes = ceil(divide(vcpuEffective, cpuPerNodeEff) as unknown as number) as unknown as number;

  const ramNodes = ceil(divide(ramEffectiveGb, input.ramPerNodeGb) as unknown as number) as unknown as number;

  const snapshotFactor = 1 + input.snapshotReservePct / 100;
  const storageDemandWithSnap = multiply(storageRawTbDemand, snapshotFactor) as unknown as number;
  const storageNodes = ceil(
    divide(storageDemandWithSnap, input.storagePerNodeTb) as unknown as number
  ) as unknown as number;

  // Base before growth headroom.
  const baseNodesRequired = Math.max(cpuNodes, ramNodes, storageNodes, vmCount === 0 ? 0 : 1);

  // Growth headroom applied, then recomputed node requirement.
  const headroomFactor = 1 + input.growthHeadroomPct / 100;
const drivenNodes: number[] = [cpuNodes, ramNodes, storageNodes].map((n) =>
    Number(ceil(multiply(n, headroomFactor) as unknown as number))
  );
  const nodesRequired = Math.max(
    drivenNodes[0] ?? 0,
    drivenNodes[1] ?? 0,
    drivenNodes[2] ?? 0,
    baseNodesRequired === 0 ? 0 : 1
  );

  // Resiliency check.
  const minNodesForStorage = RESILIENCY_MIN_NODES[input.resiliencyFactor];
  const nodesRequiredForResilience = nodesRequired + loss;
  const resiliency: ResiliencyCheck = {
    mode: input.resilienceMode,
    requiredSurvivableNodes: loss,
    nodesRequiredForResilience,
    pass: nodesRequiredForResilience >= minNodesForStorage,
    message:
      nodesRequiredForResilience >= minNodesForStorage
        ? `Survives ${input.resilienceMode} (needs >= ${minNodesForStorage} nodes for ${input.resiliencyFactor}).`
        : `Insufficient nodes for ${input.resilienceMode} with ${input.resiliencyFactor} (min ${minNodesForStorage}).`,
  };
  if (!resiliency.pass) {
    warnings.push({
      code: "resiliency-infeasible",
      severity: "error",
      message: resiliency.message,
    });
  }

  const effectiveNodes = Math.max(nodesRequiredForResilience, minNodesForStorage);

  // --- Cluster totals at recommended node count ---
  const clusterRawTb = r2(
    multiply(effectiveNodes, input.storagePerNodeTb) as unknown as number
  );
  const clusterUsableTb = r2(
    divide(
      multiply(clusterRawTb, input.storageEfficiency),
      rfFactor
    ) as unknown as number
  );

  const cpuTotalAtNodes = multiply(effectiveNodes, input.cpuCoresPerNode) as unknown as number;
  const ramTotalAtNodes = multiply(effectiveNodes, input.ramPerNodeGb) as unknown as number;
  const cpuHeadroomPct = pct(cpuTotalAtNodes - vcpuEffective, cpuTotalAtNodes);
  const ramHeadroomPct = pct(ramTotalAtNodes - ramEffectiveGb, ramTotalAtNodes);
  const storageHeadroomPct = pct(
    divide(clusterUsableTb, snapshotFactor) as unknown as number - storageUsableTb,
    divide(clusterUsableTb, snapshotFactor) as unknown as number
  );

  // --- Per-node breakdown (average across required nodes) ---
  const perNode: NodeBreakdown = {
    cpuUsed: r1(divide(vcpuEffective, Math.max(1, effectiveNodes)) as unknown as number),
    cpuAvailable: input.cpuCoresPerNode,
    cpuHeadroomPct,
    ramUsedGb: r1(divide(ramEffectiveGb, Math.max(1, effectiveNodes)) as unknown as number),
    ramAvailableGb: input.ramPerNodeGb,
    ramHeadroomPct,
    storageHeadroomPct,
    storageRawTb: r2(divide(clusterRawTb, Math.max(1, effectiveNodes)) as unknown as number),
    storageUsableTb: r2(
      divide(clusterUsableTb, Math.max(1, effectiveNodes)) as unknown as number
    ),
  };

  // --- Warnings ---
  if (input.cpuOvercommit > 6) {
    warnings.push({
      code: "cpu-overcommit-high",
      severity: "warn",
      message: "CPU overcommit above 6:1 may cause contention for latency-sensitive workloads.",
    });
  }
  if (input.ramOvercommit > 1) {
    warnings.push({
      code: "ram-overcommit",
      severity: "warn",
      message: "RAM overcommit above 1.0 is risky on AHV; memory ballooning impacts availability.",
    });
  }
  if (input.storageEfficiency < 0.7) {
    warnings.push({
      code: "storage-efficiency-low",
      severity: "warn",
      message: "Storage efficiency below 70% reduces usable capacity significantly.",
    });
  }
  if (input.growthHeadroomPct < 20) {
    warnings.push({
      code: "headroom-low",
      severity: "info",
      message: "Growth headroom below 20% leaves little room for expansion.",
    });
  }
  if (input.resilienceMode === "N+2" && minNodesForStorage < 5) {
    warnings.push({
      code: "n-plus-2-low-base",
      severity: "info",
      message: "N+2 on small storage configurations can double the required node count.",
    });
  }
  if (input.resiliencyFactor === "EC4:2" && effectiveNodes < 6) {
    warnings.push({
      code: "ec4-2-min-nodes",
      severity: "warn",
      message: "EC4:2 requires a minimum of 6 nodes on AHV.",
    });
  }

  return {
    valid: true,
    errors: [],
    warnings,
    baseNodesRequired,
    nodesRequired,
    effectiveNodes,
    clusterRawTb,
    clusterUsableTb,
    cpuHeadroomPct,
    ramHeadroomPct,
    storageHeadroomPct,
    perNode,
    resiliency,
    demand: {
      vcpuTotal: r2(vcpuTotal),
      vcpuEffective: r2(vcpuEffective),
      ramTotalGb: r2(ramTotalGb),
      ramEffectiveGb: r2(ramEffectiveGb),
      storageRawTb: r2(storageRawTbDemand),
      storageUsableTb: r2(storageUsableTb),
    },
  };
}

function emptyResult(errors: string[], warnings: SizingWarning[]): SizingResult {
  return {
    valid: false,
    errors,
    warnings,
    baseNodesRequired: 0,
    nodesRequired: 0,
    effectiveNodes: 0,
    clusterRawTb: 0,
    clusterUsableTb: 0,
    cpuHeadroomPct: 0,
    ramHeadroomPct: 0,
    storageHeadroomPct: 0,
    perNode: {
      cpuUsed: 0,
      cpuAvailable: 0,
      cpuHeadroomPct: 0,
      ramUsedGb: 0,
      ramAvailableGb: 0,
      ramHeadroomPct: 0,
      storageHeadroomPct: 0,
      storageRawTb: 0,
      storageUsableTb: 0,
    },
    resiliency: {
      mode: "N+1",
      requiredSurvivableNodes: 0,
      nodesRequiredForResilience: 0,
      pass: false,
      message: "Input invalid.",
    },
    demand: {
      vcpuTotal: 0,
      vcpuEffective: 0,
      ramTotalGb: 0,
      ramEffectiveGb: 0,
      storageRawTb: 0,
      storageUsableTb: 0,
    },
  };
}