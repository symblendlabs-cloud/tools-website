// src/tools/gcp-iam-policy-auditor-browser/exporters.ts

import { MIME } from "./schema";
import type {
  AuditReport,
  MatrixRow,
  ProbeResult,
  PublicExposureRow,
  RiskyPermissionFinding,
} from "./types";

export { MIME };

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

function conditionLabel(row: MatrixRow): string {
  if (!row.condition) return "";
  if (row.condition.isEmpty) return "(empty condition)";
  return row.condition.title ?? row.condition.expression ?? "";
}

// ---------------------------------------------------------------------------
// Matrix CSV
// ---------------------------------------------------------------------------

export function buildMatrixCsv(rows: readonly MatrixRow[]): string {
  const header = [
    "role",
    "resolution",
    "memberCount",
    "memberKinds",
    "condition",
    "permissions",
    "permissionsTruncated",
  ];
  const lines: string[] = [csvRow(header)];
  for (const row of rows) {
    lines.push(
      csvRow([
        row.roleRaw,
        row.resolution,
        String(row.memberCount),
        row.memberKinds.join("|"),
        conditionLabel(row),
        row.permissions.join("|"),
        row.permissionsTruncated ? "true" : "false",
      ]),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------------------
// Probe JSON
// ---------------------------------------------------------------------------

export function buildProbeJson(probe: ProbeResult): string {
  const payload = {
    schemaVersion: 1,
    input: probe.input,
    normalized: probe.normalized,
    kind: probe.principal.kind,
    decision: probe.decision,
    conditioned: probe.conditioned,
    roles: probe.roles.map((r) => ({
      role: r.role,
      roleRaw: r.roleRaw,
      resolution: r.resolution,
      isPrimitive: r.isPrimitive,
      permissions: r.permissions,
    })),
    permissions: probe.permissions,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// Full report JSON
// ---------------------------------------------------------------------------

export function buildReportJson(report: AuditReport): string {
  const payload = {
    schemaVersion: 1,
    stats: report.stats,
    policy: report.policy
      ? {
          etag: report.policy.etag,
          version: report.policy.version,
          bindingCount: report.policy.bindings.length,
        }
      : null,
    matrix: report.matrix.map((row) => ({
      role: row.role,
      roleRaw: row.roleRaw,
      resolution: row.resolution,
      memberCount: row.memberCount,
      memberKinds: row.memberKinds,
      condition: row.condition,
      permissions: row.permissions,
      permissionsTruncated: row.permissionsTruncated,
    })),
    matrixTruncated: report.matrixTruncated,
    publicExposure: report.publicExposure.map((row) => ({
      roleRaw: row.roleRaw,
      publicPrincipals: row.publicPrincipals,
      condition: row.condition,
      isPrimitive: row.isPrimitive,
    })),
    risky: report.risky.map((finding) => ({
      role: finding.role,
      permission: finding.permission,
      category: finding.category,
      viaPrimitiveRole: finding.viaPrimitiveRole,
    })),
    customRoles: report.customRoleRows,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// Shared builder for a report-style CSV (kept separate from matrix CSV)
// ---------------------------------------------------------------------------

export function buildPublicExposureCsv(
  rows: readonly PublicExposureRow[],
): string {
  const header = ["role", "publicPrincipals", "condition", "isPrimitive"];
  const lines: string[] = [csvRow(header)];
  for (const row of rows) {
    const cond = row.condition
      ? (row.condition.title ?? row.condition.expression ?? "")
      : "";
    lines.push(
      csvRow([
        row.roleRaw,
        row.publicPrincipals.join("|"),
        cond,
        row.isPrimitive ? "true" : "false",
      ]),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

export function buildRiskyCsv(
  rows: readonly RiskyPermissionFinding[],
): string {
  const header = ["role", "permission", "category", "viaPrimitiveRole"];
  const lines: string[] = [csvRow(header)];
  for (const row of rows) {
    lines.push(
      csvRow([
        row.role,
        row.permission,
        row.category,
        row.viaPrimitiveRole ? "true" : "false",
      ]),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}