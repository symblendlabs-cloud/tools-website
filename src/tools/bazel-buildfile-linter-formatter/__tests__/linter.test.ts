import { describe, it, expect } from "vitest";
import { lint } from "../linter";
import {
  ruleEmptyLoad,
  ruleLoadOrder,
  ruleLoadArgsSorted,
  ruleDuplicateLoad,
  ruleUnusedLoad,
  ruleTrailingComma,
  ruleDoubleQuote,
  ruleGlobUnsorted,
  ruleRuleNameOrder,
  ruleDeprecatedName,
  ruleTabs,
  splitTopLevel,
} from "../linter";
import { parse } from "../parser";
import type { Diagnostic } from "../types";

const ctx = (): { out: Diagnostic[] } => ({ out: [] });

describe("ruleEmptyLoad", () => {
  it("flags load with only a label", () => {
    const p = parse('load("@r//:a.bzl")\n');
    const c = ctx();
    ruleEmptyLoad(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/empty-load");
  });
  it("does not flag load with symbols", () => {
    const p = parse('load("@r//:a.bzl", "x")\n');
    const c = ctx();
    ruleEmptyLoad(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleLoadOrder", () => {
  it("flags a load() appearing after a non-load statement", () => {
    const src = 'foo(name = "n")\nload("@r//:a.bzl", "x")\n';
    const p = parse(src);
    const c = ctx();
    ruleLoadOrder(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/load-order");
  });
  it("does not flag loads at top", () => {
    const src = 'load("@r//:a.bzl", "x")\nfoo(name = "n")\n';
    const p = parse(src);
    const c = ctx();
    ruleLoadOrder(p, c.out);
    expect(c.out).toEqual([]);
  });
  it("no-op when no loads exist", () => {
    const p = parse('foo(name = "n")\n');
    const c = ctx();
    ruleLoadOrder(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleLoadArgsSorted", () => {
  it("flags unsorted symbols", () => {
    const p = parse('load("@r//:a.bzl", "b", "a")\n');
    const c = ctx();
    ruleLoadArgsSorted(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/load-args-sorted");
  });
  it("accepts sorted symbols", () => {
    const p = parse('load("@r//:a.bzl", "a", "b")\n');
    const c = ctx();
    ruleLoadArgsSorted(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleDuplicateLoad", () => {
  it("flags duplicate label", () => {
    const src = 'load("@r//:a.bzl", "x")\nload("@r//:a.bzl", "y")\n';
    const p = parse(src);
    const c = ctx();
    ruleDuplicateLoad(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/duplicate-load");
  });
  it("accepts distinct labels", () => {
    const src = 'load("@r//:a.bzl", "x")\nload("@r//:b.bzl", "y")\n';
    const p = parse(src);
    const c = ctx();
    ruleDuplicateLoad(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleUnusedLoad", () => {
  it("flags a symbol that is never referenced", () => {
    const src = 'load("@r//:a.bzl", "x")\nfoo(name = "n")\n';
    const p = parse(src);
    const c = ctx();
    ruleUnusedLoad(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/unused-load");
  });
  it("does not flag when the symbol is referenced", () => {
    const src = 'load("@r//:a.bzl", "x")\nx(name = "n")\n';
    const p = parse(src);
    const c = ctx();
    ruleUnusedLoad(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleTrailingComma", () => {
  it("flags multiline call without trailing comma", () => {
    const src = 'cc_library(\n    name = "x"\n)\n';
    const p = parse(src);
    const c = ctx();
    ruleTrailingComma(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/trailing-comma");
  });
  it("accepts multiline call with trailing comma", () => {
    const src = 'cc_library(\n    name = "x",\n)\n';
    const p = parse(src);
    const c = ctx();
    ruleTrailingComma(p, c.out);
    expect(c.out).toEqual([]);
  });
  it("ignores single-line calls", () => {
    const src = 'cc_library(name = "x")\n';
    const p = parse(src);
    const c = ctx();
    ruleTrailingComma(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleDoubleQuote", () => {
  it("flags single-quoted string", () => {
    const p = parse("x = 'a'\n");
    const c = ctx();
    ruleDoubleQuote(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/double-quote");
  });
  it("accepts double-quoted string", () => {
    const p = parse('x = "a"\n');
    const c = ctx();
    ruleDoubleQuote(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("splitTopLevel", () => {
  it("splits simple top-level commas", () => {
    expect(splitTopLevel('"a", "b", "c"')).toEqual(["a", "b", "c"]);
  });
  it("respects nested brackets", () => {
    expect(splitTopLevel('"a", select({"//x": ["b"]})')).toEqual(["a", 'select({"//x": ["b"]})']);
  });
});

describe("ruleGlobUnsorted", () => {
  it("flags unsorted glob patterns", () => {
    const src = 'glob(["b", "a"])\n';
    const p = parse(src);
    const c = ctx();
    ruleGlobUnsorted(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/glob-unsorted");
  });
  it("accepts sorted glob patterns", () => {
    const src = 'glob(["a", "b"])\n';
    const p = parse(src);
    const c = ctx();
    ruleGlobUnsorted(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleRuleNameOrder", () => {
  it("flags name not-first", () => {
    const src = 'cc_library(srcs = ["a"], name = "x")\n';
    const p = parse(src);
    const c = ctx();
    ruleRuleNameOrder(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/rule-name-order");
  });
  it("accepts name first", () => {
    const src = 'cc_library(name = "x", srcs = ["a"])\n';
    const p = parse(src);
    const c = ctx();
    ruleRuleNameOrder(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("ruleDeprecatedName", () => {
  it("flags deprecated attr", () => {
    const src = 'cc_library(name = "x", deprecation = "old")\n';
    const p = parse(src);
    const c = ctx();
    ruleDeprecatedName(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/deprecated-name");
  });
});

describe("ruleTabs", () => {
  it("flags tab on a line", () => {
    const src = "x = 1\n\ty = 2\n";
    const p = parse(src);
    const c = ctx();
    ruleTabs(p, c.out);
    expect(c.out.length).toBe(1);
    expect(c.out[0]?.ruleId).toBe("bzl/tabs");
  });
  it("no tabs no diagnostics", () => {
    const p = parse("x = 1\n");
    const c = ctx();
    ruleTabs(p, c.out);
    expect(c.out).toEqual([]);
  });
});

describe("lint integration", () => {
  it("returns well-formed result on empty input", () => {
    const r = lint("", { fileKind: "build" });
    expect(r.diagnostics).toEqual([]);
    expect(r.counts).toEqual({ error: 0, warning: 0, info: 0 });
  });

  it("counts severities", () => {
    const src = 'load("@r//:a.bzl")\n';
    const r = lint(src, { fileKind: "build" });
    expect(r.counts.error).toBeGreaterThanOrEqual(1);
  });

  it("sorts diagnostics by line, col, rule order", () => {
    const src = "x = 'a'\ny = 'b'\n";
    const r = lint(src, { fileKind: "build" });
    for (let i = 1; i < r.diagnostics.length; i += 1) {
      const a = r.diagnostics[i - 1];
      const b = r.diagnostics[i];
      if (a === undefined || b === undefined) continue;
      const ok = a.line < b.line || (a.line === b.line && a.col <= b.col);
      expect(ok).toBe(true);
    }
  });

  it("never throws on weird input", () => {
    expect(() => lint("(((", { fileKind: "build" })).not.toThrow();
    expect(() => lint('x = "', { fileKind: "build" })).not.toThrow();
    expect(() => lint("\u0000\u0001", { fileKind: "build" })).not.toThrow();
  });
});