import { describe, it, expect } from "vitest";
import { format } from "../formatter";
import {
  splitArgs,
  normalizeKeywordSpacing,
  ensureTrailingComma,
  unquote,
} from "../formatter";

describe("splitArgs", () => {
  it("splits simple comma args", () => {
    expect(splitArgs('name = "x", srcs = ["a"]')).toEqual(['name = "x"', ' srcs = ["a"]']);
  });
  it("respects nested brackets", () => {
    const parts = splitArgs('srcs = ["a", "b"], deps = [":x"]');
    expect(parts.length).toBe(2);
  });
  it("does not split inside strings", () => {
    const parts = splitArgs('x = "a,b"');
    expect(parts.length).toBe(1);
  });
  it("does not split on comment commas", () => {
    const parts = splitArgs("x = 1, # a, b\n");
    expect(parts.length).toBe(1);
  });
  it("handles triple-quoted strings", () => {
    const parts = splitArgs('x = """a,\nb""", y = 1');
    expect(parts.length).toBe(2);
  });
});

describe("normalizeKeywordSpacing", () => {
  it("normalizes single = ", () => {
    expect(normalizeKeywordSpacing('name="x"')).toBe('name = "x"');
  });
  it("leaves == untouched", () => {
    expect(normalizeKeywordSpacing('a == b')).toBe('a == b');
  });
  it("leaves != untouched", () => {
    expect(normalizeKeywordSpacing('a != b')).toBe('a != b');
  });
  it("leaves >= untouched", () => {
    expect(normalizeKeywordSpacing('a >= b')).toBe('a >= b');
  });
  it("leaves <= untouched", () => {
    expect(normalizeKeywordSpacing('a <= b')).toBe('a <= b');
  });
});

describe("ensureTrailingComma", () => {
  it("adds comma when missing", () => {
    expect(ensureTrailingComma('"a"')).toBe('"a",');
  });
  it("keeps existing comma", () => {
    expect(ensureTrailingComma('"a",')).toBe('"a",');
  });
});

describe("unquote", () => {
  it("unquotes double-quoted string", () => {
    expect(unquote('"abc"')).toBe("abc");
  });
  it("unquotes with trailing comma", () => {
    expect(unquote('"abc",')).toBe("abc");
  });
  it("passes through bare token", () => {
    expect(unquote("abc")).toBe("abc");
  });
});

describe("format integration", () => {
  it("empty input returns empty output unchanged", () => {
    const r = format("", { style: "canonical" });
    expect(r.output).toBe("");
    expect(r.changed).toBe(false);
  });

  it("preserves CRLF when input uses CRLF", () => {
    const input = 'cc_library(name="x")\r\n';
    const r = format(input, { style: "canonical" });
    expect(r.output.indexOf("\r\n")).toBeGreaterThan(-1);
  });

  it("formats load() multi-line with sorted symbols and trailing comma", () => {
    const input = 'load("@r//:a.bzl", "b", "a")\n';
    const r = format(input, { style: "canonical" });
    const text = r.output;
    expect(text.startsWith("load(")).toBe(true);
    const aIdx = text.indexOf('"a"');
    const bIdx = text.indexOf('"b"');
    expect(aIdx).toBeGreaterThan(-1);
    expect(bIdx).toBeGreaterThan(-1);
    expect(aIdx).toBeLessThan(bIdx);
    expect(text).toContain('"a",');
    expect(text).toContain('"b",');
  });

  it("formats single-arg call inline when it fits", () => {
    const input = 'cc_library(name="x")\n';
    const r = format(input, { style: "canonical" });
    expect(r.output).toBe('cc_library(name = "x")\n');
  });

  it("normalizes keyword spacing across the document", () => {
    const input = 'cc_library(name="x", srcs=["a"])\n';
    const r = format(input, { style: "canonical" });
    expect(r.output).toContain('name = "x"');
  });

  it("does not throw on unbalanced input", () => {
    expect(() => format('cc_library(name = "x"', { style: "canonical" })).not.toThrow();
  });

  it("compact style keeps one-line under 100 chars", () => {
    const input = 'cc_library(\n    name = "x",\n    srcs = ["a"],\n)\n';
    const r = format(input, { style: "compact" });
    expect(r.output).toContain("cc_library(name = \"x\", srcs = [\"a\"])");
  });

  it("idempotent on already canonical single-arg", () => {
    const input = 'cc_library(name = "x")\n';
    const r = format(input, { style: "canonical" });
    expect(r.output).toBe(input);
  });

  it("preserves top-level statement order", () => {
    const input = 'foo(name="a")\nbar(name="b")\n';
    const r = format(input, { style: "canonical" });
    const fi = r.output.indexOf("foo");
    const bi = r.output.indexOf("bar");
    expect(fi).toBeGreaterThan(-1);
    expect(bi).toBeGreaterThan(-1);
    expect(fi).toBeLessThan(bi);
  });
});