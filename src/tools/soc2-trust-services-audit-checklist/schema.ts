// src/tools/soc2-trust-services-audit-checklist/schema.ts

import type { ChecklistLimits } from "./types";

/**
 * Hard limits applied to user input and imports.
 * Kept in one place so tests and UI share the same source of truth.
 */
export const LIMITS: ChecklistLimits = Object.freeze({
  maxNotesLength: 5_000,
  maxJustificationLength: 1_000,
  maxOwnerLength: 200,
  maxImportRows: 5_000,
  maxImportFileBytes: 2 * 1024 * 1024,
});

/** Trim a free-text value and clip it to a limit; returns undefined for empty. */
export function clipText(
  value: string | undefined,
  maxLength: number,
): { value: string | undefined; truncated: boolean } {
  if (value === undefined) return { value: undefined, truncated: false };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { value: undefined, truncated: false };
  if (trimmed.length > maxLength) {
    return { value: trimmed.slice(0, maxLength), truncated: true };
  }
  return { value: trimmed, truncated: false };
}

/** Normalize a header cell for tolerant comparison. */
export function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_\-/]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Collapse arbitrary whitespace inside a text value. */
export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Order-independent deep-equality check for a JSON-like value.
 * Used only in tests and for change detection; no cycles expected.
 */
export function jsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}