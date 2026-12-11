import type { PlanResult, PlanRow } from "./types";

export const MIME = {
  json: "application/json",
  csv: "text/csv",
  txt: "text/plain",
} as const;

export function downloadBlob(filename: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildPlanJson(result: PlanResult): string {
  return JSON.stringify(
    {
      baseCidr: result.summary.baseCidr,
      summary: result.summary,
      rows: result.rows,
    },
    null,
    2,
  );
}

const CSV_HEADER = [
  "vlanId",
  "name",
  "cidr",
  "network",
  "prefix",
  "netmask",
  "wildcard",
  "gateway",
  "firstUsable",
  "lastUsable",
  "broadcast",
  "usableHosts",
  "requiredHosts",
  "fits",
  "note",
].join(",");

function csvCell(value: string | number | boolean | null): string {
  if (value === null) return "";
  const s = String(value);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildPlanCsv(result: PlanResult): string {
  const lines: string[] = [CSV_HEADER];
  for (const r of result.rows) {
    lines.push(
      [
        csvCell(r.vlanId),
        csvCell(r.name),
        csvCell(r.cidr),
        csvCell(r.network),
        csvCell(r.prefix),
        csvCell(r.netmask),
        csvCell(r.wildcard),
        csvCell(r.gateway),
        csvCell(r.firstUsable),
        csvCell(r.lastUsable),
        csvCell(r.broadcast),
        csvCell(r.usableHosts),
        csvCell(r.requiredHosts),
        csvCell(r.fits),
        csvCell(r.note),
      ].join(","),
    );
  }
  return lines.join("\n");
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

export function buildPlanText(result: PlanResult): string {
  const cols: Array<{ key: keyof PlanRow; label: string }> = [
    { key: "vlanId", label: "VLAN" },
    { key: "name", label: "Name" },
    { key: "cidr", label: "CIDR" },
    { key: "gateway", label: "Gateway" },
    { key: "firstUsable", label: "First" },
    { key: "lastUsable", label: "Last" },
    { key: "broadcast", label: "Broadcast" },
    { key: "usableHosts", label: "Usable" },
    { key: "fits", label: "Fits" },
  ];

  const rowsAsStrings: string[][] = result.rows.map((r) =>
    cols.map((c) => {
      const v = r[c.key];
      if (v === null || v === undefined) return "";
      return String(v);
    }),
  );

  const widths = cols.map((c, i) => {
    const headerLen = c.label.length;
    const maxCell = rowsAsStrings.reduce((m, row) => {
      const cell = row[i] ?? "";
      return Math.max(m, cell.length);
    }, 0);
    return Math.max(headerLen, maxCell);
  });

  const headerLine = cols
    .map((c, i) => pad(c.label, widths[i] ?? c.label.length))
    .join("  ");
  const sepLine = widths.map((w) => "-".repeat(w)).join("  ");
  const body = rowsAsStrings
    .map((row) => row.map((cell, i) => pad(cell, widths[i] ?? cell.length)).join("  "))
    .join("\n");

  const summary = [
    `Base: ${result.summary.baseCidr}`,
    `Subnets: ${result.summary.subnetCount}`,
    `Allocated: ${result.summary.allocatedAddresses} / ${result.summary.totalAddresses}`,
    `Utilization: ${result.summary.utilizationPct}%`,
  ].join("\n");

  return [summary, "", headerLine, sepLine, body].join("\n");
}