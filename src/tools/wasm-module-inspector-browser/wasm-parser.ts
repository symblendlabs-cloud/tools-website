// src/tools/wasm-module-inspector-browser/wasm-parser.ts
// Local WASM binary parser (built from scratch). Scope: magic/version,
// LEB128 decode, section table with byte ranges, light per-section headers.
// No execution, no memory-layout logic, no .wat, no network.

import {
  WASM_MAGIC,
  WASM_VERSION_1,
  type Diagnostic,
  type InspectorReport,
  type KnownSectionId,
  type ModuleHeader,
  type SectionEntry,
  type SectionId,
} from "./types";

// ---------------------------------------------------------------------------
// Section id table
// ---------------------------------------------------------------------------

const KNOWN_SECTION_NAMES: Record<KnownSectionId, string> = {
  1: "type",
  2: "import",
  3: "function",
  4: "table",
  5: "memory",
  6: "global",
  7: "export",
  8: "start",
  9: "element",
  10: "code",
  11: "data",
};

/** Sections that may legitimately appear at most once in a valid module. */
const SINGLETON_SECTIONS: ReadonlySet<number> = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
]);

function sectionName(id: SectionId): string {
  if (id === 0) return "custom";
  if (id in KNOWN_SECTION_NAMES) return KNOWN_SECTION_NAMES[id as KnownSectionId];
  return `unknown(${id})`;
}

// ---------------------------------------------------------------------------
// Byte cursor
// ---------------------------------------------------------------------------

interface Cursor {
  bytes: Uint8Array;
  pos: number;
}

function atEnd(c: Cursor): boolean {
  return c.pos >= c.bytes.length;
}

function remaining(c: Cursor): number {
  return c.bytes.length - c.pos;
}

/** Read one u8 without advancing. */
function peekU8(c: Cursor): number | null {
  if (atEnd(c)) return null;
  const v = c.bytes[c.pos];
  return v === undefined ? null : v;
}

/** Read one u8 and advance. */
function readU8(c: Cursor): number | null {
  if (atEnd(c)) return null;
  const v = c.bytes[c.pos];
  c.pos += 1;
  return v === undefined ? null : v;
}

/**
 * Read unsigned LEB128 up to `maxBytes` bytes (default 5 = u32).
 * Returns null on truncation or on overflow beyond maxBytes.
 */
function readVarUint(c: Cursor, maxBytes = 5): number | null {
  let result = 0;
  let shift = 0;
  let count = 0;
while (count < maxBytes) {
    if (atEnd(c)) return null;
    const b = c.bytes[c.pos];
    c.pos += 1;
    count += 1;
    if (b === undefined) return null;
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return result >>> 0;
    shift += 7;
  }
  return null;
}

/** Skip n bytes, or return false if truncated. */
function skipBytes(c: Cursor, n: number): boolean {
  if (n < 0) return false;
  if (remaining(c) < n) return false;
  c.pos += n;
  return true;
}

// ---------------------------------------------------------------------------
// UTF-8 decode (local, depends on TextDecoder only)
// ---------------------------------------------------------------------------

function decodeUtf8Safe(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function readHeader(c: Cursor): ModuleHeader {
  const byteLength = c.bytes.length;
  const magic: number[] = [];
  let magicValid = false;
  let version: number | null = null;
  let versionValid = false;

  for (let i = 0; i < WASM_MAGIC.length; i += 1) {
    const b = c.bytes[c.pos];
    if (b === undefined) {
      magic.push(-1);
      continue;
    }
    magic.push(b);
    c.pos += 1;
  }
  magicValid =
    magic.length === WASM_MAGIC.length &&
    magic.every((b, i) => b === WASM_MAGIC[i]);

  if (magicValid && remaining(c) >= 4) {
    const b0 = c.bytes[c.pos] ?? 0;
    const b1 = c.bytes[c.pos + 1] ?? 0;
    const b2 = c.bytes[c.pos + 2] ?? 0;
    const b3 = c.bytes[c.pos + 3] ?? 0;
    version = (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
    c.pos += 4;
    versionValid = version === WASM_VERSION_1;
  }

  return { magic, magicValid, version, versionValid, byteLength };
}

// ---------------------------------------------------------------------------
// Section header decoding
// ---------------------------------------------------------------------------

interface RawSectionHeader {
  id: SectionId;
  sizeFieldBytes: number;
  declaredSize: number;
  payloadStart: number;
  payloadEnd: number;
}

function readSectionHeader(c: Cursor): RawSectionHeader | null {
  const startPos = c.pos;
  const id = readU8(c);
  if (id === null) return null;
  const declaredSize = readVarUint(c, 5);
  if (declaredSize === null) {
    // Roll back so the caller's `start` still points at the id byte.
    c.pos = startPos;
    return null;
  }
  const sizeFieldBytes = c.pos - startPos - 1;
  const payloadStart = c.pos;
  return {
    id,
    sizeFieldBytes,
    declaredSize,
    payloadStart,
    payloadEnd: payloadStart + declaredSize,
  };
}

// ---------------------------------------------------------------------------
// Light per-section summary
// ---------------------------------------------------------------------------

function summarizeSection(
  id: SectionId,
  payload: Uint8Array,
): Record<string, number | string | boolean | null> {
  const c: Cursor = { bytes: payload, pos: 0 };
  try {
    switch (id) {
      case 0: {
        // Custom: name (vec of bytes) followed by opaque content.
        const nameLen = readVarUint(c, 5);
        if (nameLen === null || nameLen < 0 || remaining(c) < nameLen) {
          return { nameLength: nameLen ?? -1, name: null };
        }
        const nameBytes = payload.subarray(c.pos, c.pos + nameLen);
        c.pos += nameLen;
        const name = decodeUtf8Safe(nameBytes);
        return {
          nameLength: nameLen,
          name,
          nameUtf8Valid: name !== null,
          contentLength: remaining(c),
        };
      }
      case 1: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 2: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 3: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 4: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 5: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 6: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 7: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 8: {
        const funcIdx = readVarUint(c, 5);
        return { startFunction: funcIdx ?? -1 };
      }
      case 9: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 10: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      case 11: {
        const count = readVarUint(c, 5);
        return { count: count ?? -1 };
      }
      default:
        return { bytes: payload.length };
    }
  } catch {
    return { bytes: payload.length };
  }
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Parse a WASM binary. Never throws; returns a full report with diagnostics.
 * The input bytes are read but not mutated and not retained on the report.
 */
export function parseWasmModule(bytes: Uint8Array): InspectorReport {
  const diagnostics: Diagnostic[] = [];
  const sections: SectionEntry[] = [];
  const c: Cursor = { bytes, pos: 0 };

  const header = readHeader(c);

  if (!header.magicValid) {
    diagnostics.push({
      code: "wrong-magic",
      severity: "error",
      message:
        "This is not a WASM binary. First 4 bytes must be the magic 00 61 73 6D.",
      offset: 0,
    });
    return { header, sections, diagnostics, ok: false };
  }

  if (header.version === null) {
    diagnostics.push({
      code: "truncated-version",
      severity: "error",
      message: "File ends after the magic bytes; missing 4-byte version field.",
      offset: 4,
    });
    return { header, sections, diagnostics, ok: false };
  }

  if (!header.versionValid) {
    diagnostics.push({
      code: "unsupported-version",
      severity: "error",
      message: `Unsupported WASM version ${header.version}. Only version 1 is supported.`,
      offset: 4,
    });
    return { header, sections, diagnostics, ok: false };
  }

  const seenUnknownIds = new Set<number>();
  const seenSingletonIds = new Set<number>();
  let index = 0;

  while (!atEnd(c)) {
    const headerStart = c.pos;
    const raw = readSectionHeader(c);

    if (raw === null) {
      diagnostics.push({
        code: "truncated-section-header",
        severity: "error",
        message: `Truncated section header at byte ${headerStart}.`,
        offset: headerStart,
      });
      break;
    }

    const sectionDiagnostics: Diagnostic[] = [];

    if (raw.id === 0) {
      // Custom sections may repeat; nothing to check further here.
    } else if (raw.id > 11) {
      if (!seenUnknownIds.has(raw.id)) {
        seenUnknownIds.add(raw.id);
        sectionDiagnostics.push({
          code: "unknown-section-id",
          severity: "warning",
          message: `Unknown section id ${raw.id} at byte ${headerStart}.`,
          offset: headerStart,
        });
      }
    } else if (SINGLETON_SECTIONS.has(raw.id)) {
      if (seenSingletonIds.has(raw.id)) {
        sectionDiagnostics.push({
          code: "duplicate-section",
          severity: "error",
          message: `Section "${sectionName(raw.id)}" appears more than once.`,
          offset: headerStart,
        });
      } else {
        seenSingletonIds.add(raw.id);
      }
    }

    const payloadAvailable = remaining(c);
    const overrun = raw.declaredSize > payloadAvailable;

    if (overrun) {
      sectionDiagnostics.push({
        code: "section-overrun",
        severity: "error",
        message: `Section "${sectionName(raw.id)}" declares ${raw.declaredSize} bytes but only ${payloadAvailable} remain.`,
        offset: raw.payloadStart,
      });
    }

    const effectiveEnd = overrun ? bytes.length : raw.payloadEnd;
    const payload = bytes.subarray(raw.payloadStart, effectiveEnd);

    const summary = summarizeSection(raw.id, payload);

    const entry: SectionEntry = {
      index,
      id: raw.id,
      name: sectionName(raw.id),
      custom: raw.id === 0 || raw.id > 11,
      customName:
        raw.id === 0 && typeof summary.name === "string"
          ? (summary.name as string)
          : null,
      start: headerStart,
      end: effectiveEnd,
      payloadSize: payload.length,
      declaredSize: raw.declaredSize,
      summary,
      sectionDiagnostics,
    };

    sections.push(entry);
    for (const d of sectionDiagnostics) diagnostics.push(d);

    if (overrun) break;

    c.pos = raw.payloadEnd;
    index += 1;
  }

  const ok = !diagnostics.some((d) => d.severity === "error");
  return { header, sections, diagnostics, ok };
}

export type { SectionEntry, InspectorReport } from "./types";