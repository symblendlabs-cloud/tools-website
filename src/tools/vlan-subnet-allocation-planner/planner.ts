import type {
  AllocationStrategy,
  PlanOptions,
  PlanResult,
  PlanRow,
  PlanSummary,
  VlanInput,
} from "./types";
import {
  cidrAt,
  longToIp,
  normalizeBaseCidr,
  prefixForHosts,
  subnetSizeForPrefix,
} from "./ip";

interface NormalizedVlan extends VlanInput {
  prefix: number;
  size: number;
}

function normalizeVlans(vlans: VlanInput[], warnings: string[]): NormalizedVlan[] {
  const seen = new Set<number>();
  const out: NormalizedVlan[] = [];
  for (const v of vlans) {
    if (!Number.isInteger(v.vlanId) || v.vlanId < 0 || v.vlanId > 4094) {
      warnings.push(`VLAN ID out of range (0-4094): ${v.vlanId}`);
      continue;
    }
    if (seen.has(v.vlanId)) {
      warnings.push(`Duplicate VLAN ID skipped: ${v.vlanId}`);
      continue;
    }
    seen.add(v.vlanId);
    if (!Number.isInteger(v.hosts) || v.hosts < 1) {
      warnings.push(`Invalid host count for VLAN ${v.vlanId}: ${v.hosts}`);
      continue;
    }
    const prefix = prefixForHosts(v.hosts);
    const size = subnetSizeForPrefix(prefix);
    out.push({ ...v, prefix, size });
  }
  return out;
}

function sequentialOrder(vlans: NormalizedVlan[]): NormalizedVlan[] {
  return [...vlans].sort((a, b) => a.vlanId - b.vlanId);
}

function bestFitOrder(vlans: NormalizedVlan[]): NormalizedVlan[] {
  return [...vlans].sort((a, b) => {
    if (b.size !== a.size) return b.size - a.size;
    return a.vlanId - b.vlanId;
  });
}

function alignUp(value: number, size: number): number {
  if (size <= 1) return value;
  const remainder = value % size;
  return remainder === 0 ? value : value + (size - remainder);
}

function makeRow(
  v: NormalizedVlan,
  networkLong: number,
  fits: boolean,
  reserveGateway: boolean,
  note: string,
): PlanRow {
  const info = cidrAt(networkLong, v.prefix);
  let gateway: string | null = null;
  if (fits && reserveGateway && v.prefix <= 30) {
    gateway = info.firstUsable;
  }
  return {
    vlanId: v.vlanId,
    name: v.name,
    cidr: `${info.network}/${info.prefix}`,
    network: info.network,
    prefix: info.prefix,
    netmask: info.netmask,
    wildcard: info.wildcard,
    gateway,
    firstUsable: info.firstUsable,
    lastUsable: info.lastUsable,
    broadcast: info.broadcast,
    usableHosts: info.usableHosts,
    requiredHosts: v.hosts,
    fits,
    note,
  };
}

export function planAllocation(options: PlanOptions): PlanResult {
  const warnings: string[] = [];
  const base = normalizeBaseCidr(options.baseCidr);

  const strategy: AllocationStrategy =
    options.strategy === "best-fit" ? "best-fit" : "sequential";

  const startOffset =
    Number.isInteger(options.startOffset) && options.startOffset >= 0
      ? options.startOffset
      : 0;

  const vlans = normalizeVlans(options.vlans, warnings);
  const ordered = strategy === "best-fit" ? bestFitOrder(vlans) : sequentialOrder(vlans);

  const rows: PlanRow[] = [];
  let cursor = base.networkLong + startOffset * subnetSizeForPrefix(base.prefix);

  const parentEnd = base.broadcastLong + 1;

  for (const v of ordered) {
    const aligned = alignUp(cursor, v.size);
    const nextCursor = aligned + v.size;
    if (nextCursor > parentEnd) {
      warnings.push(
        `Parent ${base.network}/${base.prefix} exhausted before VLAN ${v.vlanId} (needs ${v.hosts} hosts).`,
      );
      rows.push(makeRow(v, cursor, false, options.reserveGateway, "Does not fit in parent"));
      continue;
    }
    rows.push(makeRow(v, aligned, true, options.reserveGateway, ""));
    cursor = nextCursor;
  }

  const finalRows = [...rows].sort((a, b) => a.vlanId - b.vlanId);

  const allocatedAddresses = finalRows.reduce(
    (sum, r) => sum + (r.fits ? subnetSizeForPrefix(r.prefix) : 0),
    0,
  );
  const totalAddresses = base.totalAddresses;
  const freeAddresses = Math.max(0, totalAddresses - allocatedAddresses);
  const utilizationPct =
    totalAddresses > 0
      ? Math.round((allocatedAddresses / totalAddresses) * 10000) / 100
      : 0;

  const summary: PlanSummary = {
    baseCidr: `${base.network}/${base.prefix}`,
    totalAddresses,
    allocatedAddresses,
    freeAddresses,
    utilizationPct,
    subnetCount: finalRows.filter((r) => r.fits).length,
    warnings,
  };

  return { rows: finalRows, summary };
}

export const _plannerInternals = {
  longToIp,
  normalizeVlans,
  sequentialOrder,
  bestFitOrder,
};