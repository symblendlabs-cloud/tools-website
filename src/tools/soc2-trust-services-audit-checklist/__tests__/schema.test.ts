// src/tools/soc2-trust-services-audit-checklist/__tests__/schema.test.ts

import { describe, expect, it } from "vitest";

import { LIMITS, clipText, collapseWhitespace, jsonEqual, normalizeHeader } from "../schema";

describe("schema", () => {
  it("exposes positive limits", () => {
    expect(LIMITS.maxNotesLength).toBeGreaterThan(0);
    expect(LIMITS.maxJustificationLength).toBeGreaterThan(0);
    expect(LIMITS.maxOwnerLength).toBeGreaterThan(0);
    expect(LIMITS.maxImportRows).toBeGreaterThan(0);
    expect(LIMITS.maxImportFileBytes).toBeGreaterThan(0);
  });

  it("clipText trims and returns undefined for empty input", () => {
    expect(clipText(undefined, 10)).toEqual({ value: undefined, truncated: false });
    expect(clipText("   ", 10)).toEqual({ value: undefined, truncated: false });
    expect(clipText("  hi  ", 10)).toEqual({ value: "hi", truncated: false });
  });

  it("clipText truncates at limit and flags it", () => {
    const long = "x".repeat(20);
    const result = clipText(long, 5);
    expect(result.value).toBe("xxxxx");
    expect(result.truncated).toBe(true);
  });

  it("normalizeHeader is case-insensitive and punctuation tolerant", () => {
    expect(normalizeHeader("Criterion_ID")).toBe("criterion id");
    expect(normalizeHeader("  Status / State ")).toBe("status state");
    expect(normalizeHeader("readiness-status")).toBe("readiness status");
  });

  it("collapseWhitespace reduces runs to single spaces", () => {
    expect(collapseWhitespace("  a   b\tc\n")).toBe("a b c");
  });

  it("jsonEqual compares structurally", () => {
    expect(jsonEqual({ a: 1 }, { a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 2 })).toBe(false);
  });
});