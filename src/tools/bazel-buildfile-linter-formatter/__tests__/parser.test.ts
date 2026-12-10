import { describe, it, expect } from "vitest";
import { parse, restoreEndings, stripQuotes } from "../parser";
import { tokenize } from "../tokens";

describe("tokenize", () => {
  it("tokenizes identifiers and parens", () => {
    const r = tokenize('cc_library(name = "x")');
    expect(r.unbalanced).toBe(false);
    const idents = r.tokens.filter((t) => t.kind === "ident");
    expect(idents.length).toBe(2); // cc_library, name
  });

  it("flags unbalanced open paren", () => {
    const r = tokenize("foo(bar");
    expect(r.unbalanced).toBe(true);
    expect(r.unbalancedAt?.token).toBe("\u0028");
  });

  it("flags unbalanced close paren", () => {
    const r = tokenize("foo)");
    expect(r.unbalanced).toBe(true);
  });

  it("handles strings with escaped quote", () => {
    const r = tokenize('x = "a\\"b"');
    const str = r.tokens.find((t) => t.kind === "string");
    expect(str).toBeTruthy();
  });

  it("handles single-line comments to EOL", () => {
    const r = tokenize("a  # hi\nb");
    const comment = r.tokens.find((t) => t.kind === "comment");
    expect(comment).toBeTruthy();
  });

  it("handles triple-quoted strings", () => {
    const r = tokenize('x = """multi\nline"""');
    const str = r.tokens.find((t) => t.kind === "string");
    expect(str).toBeTruthy();
  });
});

describe("parse", () => {
  it("returns no errors on empty input", () => {
    const r = parse("");
    expect(r.errors).toEqual([]);
    expect(r.statements).toEqual([]);
    expect(r.loads).toEqual([]);
  });

  it("detects CRLF input", () => {
    const r = parse("a(\r\n)\r\n");
    expect(r.hadCRLF).toBe(true);
    expect(r.source.indexOf("\r")).toBe(-1);
  });

  it("groups a top-level call", () => {
    const src = 'cc_library(\n    name = "lib",\n)\n';
    const r = parse(src);
    expect(r.statements.length).toBe(1);
    expect(r.statements[0]?.name).toBe("cc_library");
    expect(r.errors).toEqual([]);
  });

  it("extracts label and symbols from load()", () => {
    const src = 'load("@rules_cc//cc:defs.bzl", "cc_library", "cc_binary")\n';
    const r = parse(src);
    expect(r.loads.length).toBe(1);
    expect(r.loads[0]?.label).toBe("@rules_cc//cc:defs.bzl");
    expect(r.loads[0]?.symbols).toEqual(["cc_library", "cc_binary"]);
  });

  it("captures unbalanced paren error", () => {
    const src = "cc_library(name = \"x\"";
    const r = parse(src);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors[0]?.ruleId).toBe("bzl/unbalanced-parens");
  });

  it("does not throw on unterminated string", () => {
    expect(() => parse('x = "unterminated')).not.toThrow();
  });

  it("does not throw on unterminated triple-quoted input", () => {
    expect(() => parse('x = """unterminated')).not.toThrow();
  });

  it("parses two top-level statements", () => {
    const src = 'load("@r//:a.bzl", "foo")\nfoo(name = "n")\n';
    const r = parse(src);
    expect(r.statements.length).toBe(2);
  });
});

describe("restoreEndings", () => {
  it("restores CRLF when flag true", () => {
    expect(restoreEndings("a\nb", true)).toBe("a\r\nb");
  });
  it("keeps LF when flag false", () => {
    expect(restoreEndings("a\nb", false)).toBe("a\nb");
  });
});

describe("stripQuotes", () => {
  it("removes matching double quotes", () => {
    expect(stripQuotes('"abc"')).toBe("abc");
  });
  it("removes matching single quotes", () => {
    expect(stripQuotes("'abc'")).toBe("abc");
  });
  it("returns input when no matching quotes", () => {
    expect(stripQuotes("abc")).toBe("abc");
  });
});