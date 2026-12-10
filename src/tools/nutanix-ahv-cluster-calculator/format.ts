/**
 * Nutanix AHV Cluster Calculator — display formatting helpers.
 *
 * Pure. No DOM, no React, no network.
 */

const nfInt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtInt = (n: number): string =>
  Number.isFinite(n) ? nfInt.format(n) : "—";

export const fmtGb = (n: number): string =>
  Number.isFinite(n) ? `${nf1.format(n)} GB` : "—";

export const fmtTb = (n: number): string =>
  Number.isFinite(n) ? `${nf2.format(n)} TB` : "—";

export const fmtPct = (n: number): string =>
  Number.isFinite(n) ? `${nf1.format(n)}%` : "—";

export const fmtVcpu = (n: number): string =>
  Number.isFinite(n) ? `${nfInt.format(n)} vCPU` : "—";