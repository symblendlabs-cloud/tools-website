/**
 * Nutanix AHV Cluster Calculator — shared types.
 *
 * Pure type definitions only. No runtime logic. Imported by sizing.ts,
 * format.ts, the UI component, and tests.
 */

/** Resiliency factor the storage layer must survive. */
export type ResiliencyFactor = "RF2" | "RF3" | "EC4:2" | "EC4:1";

/** Node loss the cluster must tolerate for compute/availability. */
export type ResilienceMode = "N+0" | "N+1" | "N+2";

/** Preset hardware models (catalog + common Nutanix NX SKUs). */
export type NodeModelId =
  | "custom"
  | "NX-1065"
  | "NX-3060"
  | "NX-8035"
  | "NX-8155"
  | "NX-8235";

/** Raw numeric + enum inputs collected from the form. */
export interface SizingInput {
  vmCount: number;
  vcpuPerVm: number;
  ramPerVmGb: number;
  storagePerVmGb: number;
  cpuOvercommit: number;
  ramOvercommit: number;
  resiliencyFactor: ResiliencyFactor;
  nodeModel: NodeModelId;
  cpuCoresPerNode: number;
  ramPerNodeGb: number;
  storagePerNodeTb: number;
  storageEfficiency: number;
  snapshotReservePct: number;
  growthHeadroomPct: number;
  resilienceMode: ResilienceMode;
}

/** Per-node capacity + utilization snapshot. */
export interface NodeBreakdown {
  cpuUsed: number;
  cpuAvailable: number;
  cpuHeadroomPct: number;
  ramUsedGb: number;
  ramAvailableGb: number;
  ramHeadroomPct: number;
  storageRawTb: number;
  storageUsableTb: number;
  storageHeadroomPct: number;
}

/** Resiliency feasibility result. */
export interface ResiliencyCheck {
  mode: ResilienceMode;
  requiredSurvivableNodes: number;
  nodesRequiredForResilience: number;
  pass: boolean;
  message: string;
}

/** A single actionable warning surfaced to the user. */
export interface SizingWarning {
  code: string;
  severity: "info" | "warn" | "error";
  message: string;
}

/** Full result object returned by computeSizing(). */
export interface SizingResult {
  valid: boolean;
  errors: string[];
  warnings: SizingWarning[];

  /** Nodes before growth headroom is applied. */
  baseNodesRequired: number;
  /** Nodes after growth headroom is applied (final recommendation). */
  nodesRequired: number;
  /** Nodes after resilience mode is applied (for availability). */
  effectiveNodes: number;

  clusterRawTb: number;
  clusterUsableTb: number;

  cpuHeadroomPct: number;
  ramHeadroomPct: number;
  storageHeadroomPct: number;

  perNode: NodeBreakdown;
  resiliency: ResiliencyCheck;

  /** Demand figures (post-overcommit / pre-resiliency) for transparency. */
  demand: {
    vcpuTotal: number;
    vcpuEffective: number;
    ramTotalGb: number;
    ramEffectiveGb: number;
    storageRawTb: number;
    storageUsableTb: number;
  };
}