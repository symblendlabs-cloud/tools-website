// src/tools/wasm-module-inspector-browser/types.ts
// Shared types for the WASM module inspector. Types only, no runtime.

/** Maximum file size accepted by the inspector, in bytes (16 MiB). */
export const MAX_FILE_BYTES = 16 * 1024 * 1024;

/** WASM binary magic bytes: \0asm */
export const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d] as const;

/** WASM binary version 1, little-endian u32: 01 00 00 00 */
export const WASM_VERSION_1 = 1;

/** Canonical names for the 12 known section ids (0..11) plus custom (0). */
export type KnownSectionId =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11;

/** Runtime section id from the binary: 0=custom, 1..11=known, 12+=unknown. */
export type SectionId = 0 | KnownSectionId | number;

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  /** Stable code, e.g. "wrong-magic", "section-overrun". */
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  /** Byte offset into the module where the issue was observed, if known. */
  offset: number | null;
}

/**
 * One decoded section. `start` is the byte offset of the section id byte;
 * `end` is exclusive (start + 1 + sizeOf(sizeField) + size).
 */
export interface SectionEntry {
  /** Zero-based index in the section table (not byte offset). */
  index: number;
  id: SectionId;
  /** Canonical name for known sections, or "unknown(<id>)". */
  name: string;
  /** True for id 0 (custom) and ids > 11. */
  custom: boolean;
  /** For custom sections only: the decoded UTF-8 name; else null. */
  customName: string | null;
  /** Section id byte offset. */
  start: number;
  /** Exclusive end offset. */
  end: number;
  /** Payload size in bytes (excluding id byte and size LEB128 bytes). */
  payloadSize: number;
  /** Number of declared payload bytes if readable; -1 on failure. */
  declaredSize: number;
  /**
   * Light header summary. Shape is section-dependent; value types are
   * primitives so the report stays JSON-serializable.
   */
  summary: Record<string, number | string | boolean | null>;
  /** Diagnostics scoped to this section (overrun, truncation, etc.). */
  sectionDiagnostics: Diagnostic[];
}

export interface ModuleHeader {
  magic: number[];
  magicValid: boolean;
  version: number | null;
  versionValid: boolean;
  /** Total byte length of the module. */
  byteLength: number;
}

export interface InspectorReport {
  header: ModuleHeader;
  sections: SectionEntry[];
  diagnostics: Diagnostic[];
  /** True when the module parses cleanly with no error-severity diagnostics. */
  ok: boolean;
}

/** Sentinel returned when parsing cannot even reach a header. */
export interface ParseFailure {
  header: ModuleHeader;
  sections: SectionEntry[];
  diagnostics: Diagnostic[];
  ok: false;
}