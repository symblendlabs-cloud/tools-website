export type AllocationStrategy = "sequential" | "best-fit";

export interface VlanInput {
  vlanId: number;
  name: string;
  hosts: number;
}

export interface PlanRow {
  vlanId: number;
  name: string;
  cidr: string;
  network: string;
  prefix: number;
  netmask: string;
  wildcard: string;
  gateway: string | null;
  firstUsable: string;
  lastUsable: string;
  broadcast: string;
  usableHosts: number;
  requiredHosts: number;
  fits: boolean;
  note: string;
}

export interface PlanSummary {
  baseCidr: string;
  totalAddresses: number;
  allocatedAddresses: number;
  freeAddresses: number;
  utilizationPct: number;
  subnetCount: number;
  warnings: string[];
}

export interface PlanResult {
  rows: PlanRow[];
  summary: PlanSummary;
}

export interface PlanOptions {
  baseCidr: string;
  vlans: VlanInput[];
  strategy: AllocationStrategy;
  reserveGateway: boolean;
  startOffset: number;
}