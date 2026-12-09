// src/tools/azure-rbac-role-permission-matrix/exporters.ts

import { SOURCE_LABELS } from "./schema";
import type { EffectivePermission, MatrixResult, ProbeResult, RoleDefinition } from "./types";

export const MIME = Object.freeze({
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
});

// ---------------------------------------------------------------------------
// Browser download helper
// ---------------------------------------------------------------------------

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// CSV primitives
// ---------------------------------------------------------------------------

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function csvRow(cells: readonly string[]): string {
  return cells.map(csvCell).join(",");
}

/** Prepend a UTF-8 BOM so Excel opens the file with correct encoding. */
function withBom(text: string): string {
  return `\uFEFF${text}\r\n`;
}

// ---------------------------------------------------------------------------
// Matrix exports
// ---------------------------------------------------------------------------

export function buildMatrixCsv(matrix: MatrixResult): string {
  const header = csvRow([
    "Permission",
    "Decision",
    "Granted By",
    "Denied By",
  ]);
  const rows = matrix.effective.map((row: EffectivePermission) =>
    csvRow([
      row.permission,
      row.decision,
      row.grantedBy ? SOURCE_LABELS[row.grantedBy] : "",
      row.deniedBy ? SOURCE_LABELS[row.deniedBy] : "",
    ]),
  );
  return withBom([header, ...rows].join("\r\n"));
}

export function buildMatrixJson(
  role: RoleDefinition,
  matrix: MatrixResult,
): string {
  const payload = {
    role: {
      name: role.name,
      id: role.id,
      isCustom: role.isCustom,
      description: role.description,
      assignableScopes: role.assignableScopes,
    },
    summary: {
      effectiveCount: matrix.effective.length,
      expandedCount: matrix.expandedCount,
      truncatedWildcards: matrix.truncatedWildcards.map((r) => ({
        source: r.source,
        raw: r.raw,
      })),
    },
    effective: matrix.effective.map((row) => ({
      permission: row.permission,
      decision: row.decision,
      grantedBy: row.grantedBy,
      deniedBy: row.deniedBy,
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// Probe export
// ---------------------------------------------------------------------------

export function buildProbeJson(probe: ProbeResult): string {
  const payload = {
    input: probe.input,
    normalized: probe.normalized,
    decision: probe.decision,
    grantedBy: probe.grantedBy?.raw ?? null,
    deniedBy: probe.deniedBy?.raw ?? null,
    matchedGrants: probe.matchedGrants.map((r) => ({
      source: r.source,
      raw: r.raw,
    })),
    matchedExclusions: probe.matchedExclusions.map((r) => ({
      source: r.source,
      raw: r.raw,
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}