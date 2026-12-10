// src/tools/wasm-module-inspector-browser/inspector.ts
// Pure logic layer. Wraps the local parser and produces an InspectorReport
// ready for the UI and JSON export. No React, no DOM, no network.

import { parseWasmModule } from "./wasm-parser";
import type {
  Diagnostic,
  InspectorReport,
  SectionEntry,
} from "./types";
import { MAX_FILE_BYTES } from "./types";

export interface InspectOptions {
  /**
   * Optional byte offset window used only for diagnostics — if the caller
   * read a truncated copy of a larger file, they can report the original
   * size here so parse errors mention the right total.
   */
  originalByteLength?: number;
}

/**
 * Inspect a WASM binary. Size guard is enforced here so the UI cannot bypass
 * it. Never throws. Never mutates `bytes`.
 */
export function inspectWasm(
  bytes: Uint8Array,
  options: InspectOptions = {},
): InspectorReport {
  // Size guard — reject before parsing.
  if (bytes.length > MAX_FILE_BYTES) {
    const header: InspectorReport["header"] = {
      magic: [],
      magicValid: false,
      version: null,
      versionValid: false,
      byteLength: options.originalByteLength ?? bytes.length,
    };
    const diag: Diagnostic = {
      code: "file-too-large",
      severity: "error",
      message: `File is ${bytes.length} bytes, over the ${MAX_FILE_BYTES}-byte limit.`,
      offset: null,
    };
    return {
      header,
      sections: [],
      diagnostics: [diag],
      ok: false,
    };
  }

  return parseWasmModule(bytes);
}

// ---------------------------------------------------------------------------
// Derived helpers for the UI — pure, no side effects
// ---------------------------------------------------------------------------

export interface SectionRow {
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
  summaryEntries: Array<[string, string]>;
}

/** Flatten a section's `summary` map into display-ready string pairs. */
export function sectionToRow(section: SectionEntry): SectionRow {
  const summaryEntries: Array<[string, string]> = [];
for (const key of Object.keys(section.summary)) {
    const v = section.summary[key];
    summaryEntries.push([key, formatSummaryValue(v ?? null)]);
  }
  const overrun = section.declaredSize > section.payloadSize;
  return {
    index: section.index,
    id: section.id,
    name: section.name,
    custom: section.custom,
    customName: section.customName,
    start: section.start,
    end: section.end,
    payloadSize: section.payloadSize,
    declaredSize: section.declaredSize,
    overrun,
    summaryEntries,
  };
}

function formatSummaryValue(
  v: number | string | boolean | null,
): string {
  if (v === null) return "\u2014";
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v);
}

/** Total bytes covered by recognized (non-custom, non-unknown) sections. */
export function knownSectionByteTotal(sections: SectionEntry[]): number {
  let total = 0;
  for (const s of sections) {
    if (!s.custom) total += s.end - s.start;
  }
  return total;
}

/** Count diagnostics by severity for the summary chip row. */
export function diagnosticCounts(diags: Diagnostic[]): {
  error: number;
  warning: number;
  info: number;
} {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const d of diags) {
    counts[d.severity] += 1;
  }
  return counts;
}