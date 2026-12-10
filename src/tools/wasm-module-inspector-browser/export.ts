// src/tools/wasm-module-inspector-browser/export.ts
// Pure logic: serialize an InspectorReport to stable JSON. No DOM.

import type { InspectorReport, SectionEntry, Diagnostic } from "./types";

/** Stable serializable shape for export. Keys are ordered explicitly. */
interface ExportedDiagnostic {
  code: string;
  severity: Diagnostic["severity"];
  message: string;
  offset: number | null;
}

interface ExportedSection {
  index: number;
  id: number;
  name: string;
  custom: boolean;
  customName: string | null;
  start: number;
  end: number;
  payloadSize: number;
  declaredSize: number;
  overrun: boolean;
  summary: Record<string, number | string | boolean | null>;
  sectionDiagnostics: ExportedDiagnostic[];
}

export interface ExportedReport {
  schemaVersion: 1;
  header: {
    magicValid: boolean;
    version: number | null;
    versionValid: boolean;
    byteLength: number;
  };
  ok: boolean;
  diagnostics: ExportedDiagnostic[];
  sections: ExportedSection[];
}

function exportDiagnostic(d: Diagnostic): ExportedDiagnostic {
  return {
    code: d.code,
    severity: d.severity,
    message: d.message,
    offset: d.offset,
  };
}

function exportSection(s: SectionEntry): ExportedSection {
  // Rebuild summary with stable, sorted keys.
  const summary: Record<string, number | string | boolean | null> = {};
  for (const key of Object.keys(s.summary).sort()) {
    const v = s.summary[key];
    summary[key] = v ?? null;
  }
  return {
    index: s.index,
    id: s.id,
    name: s.name,
    custom: s.custom,
    customName: s.customName,
    start: s.start,
    end: s.end,
    payloadSize: s.payloadSize,
    declaredSize: s.declaredSize,
    overrun: s.declaredSize > s.payloadSize,
    summary,
    sectionDiagnostics: s.sectionDiagnostics.map(exportDiagnostic),
  };
}

/** Convert a report into a plain serializable shape. Deterministic. */
export function reportToExported(report: InspectorReport): ExportedReport {
  return {
    schemaVersion: 1,
    header: {
      magicValid: report.header.magicValid,
      version: report.header.version,
      versionValid: report.header.versionValid,
      byteLength: report.header.byteLength,
    },
    ok: report.ok,
    diagnostics: report.diagnostics.map(exportDiagnostic),
    sections: report.sections.map(exportSection),
  };
}

/** Serialize a report to pretty-printed JSON with a trailing newline. */
export function reportToJson(report: InspectorReport): string {
  return `${JSON.stringify(reportToExported(report), null, 2)}\n`;
}