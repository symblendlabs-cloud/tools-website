// src/tools/nats-subject-permission-tester/__tests__/subjects.test.ts

import { describe, expect, it } from "vitest";

import {
  exceedsSoftLimit,
  matches,
  normalizeText,
  parsePatternList,
  parseSubject,
  splitLines,
  validatePattern,
} from "../subjects";
import { HARD_LIMIT, SOFT_LIMIT, TOKEN_LITERAL_RE } from "../schema";

describe("normalizeText", () => {
  it("strips UTF-8 BOM", () => {
    const s = "\uFEFFhello";
    expect(normalizeText(s)).toBe("hello");
  });
  it("normalizes CRLF and CR to LF", () => {
    expect(normalizeText("a\r\nb\rc")).toBe("a\nb\nc");
  });
});

describe("splitLines", () => {
  it("skips blank lines and comments", () => {
    const { lines } = splitLines("a\n\n  # comment\nb\n");
    expect(lines).toEqual(["a", "b"]);
  });
  it("trims surrounding whitespace", () => {
    const { lines } = splitLines("  a  \n\tb\t");
    expect(lines).toEqual(["a", "b"]);
  });
});

describe("validatePattern", () => {
  it("accepts literal patterns", () => {
    expect(validatePattern("orders.create")).toBeNull();
  });
  it("accepts '*' as a whole token", () => {
    expect(validatePattern("orders.*.created")).toBeNull();
  });
  it("accepts '>' only as the final token", () => {
    expect(validatePattern("orders.>")).toBeNull();
    expect(validatePattern(">")).toBeNull();
  });
  it("rejects '>' not final", () => {
    expect(validatePattern("orders.>.x")).toMatch(/final/);
  });
  it("rejects empty token", () => {
    expect(validatePattern("a..b")).toMatch(/empty token/);
  });
  it("rejects internal whitespace", () => {
    expect(validatePattern("a b.c")).toMatch(/whitespace/);
  });
  it("rejects wildcards not whole-token", () => {
    expect(validatePattern("or*ers")).toMatch(/whole token/);
    expect(validatePattern("or>ers")).toMatch(/whole token/);
  });
  it("rejects characters outside literal set", () => {
    expect(validatePattern("orders!create")).toMatch(/NATS literal/);
  });
});

describe("parsePatternList", () => {
  it("parses valid patterns", () => {
    const r = parsePatternList("orders.*\nevents.>");
    expect(r.patterns.map((p) => p.text)).toEqual(["orders.*", "events.>"]);
    expect(r.errors).toHaveLength(0);
  });
  it("collects validation errors with 1-based line numbers", () => {
    const r = parsePatternList("ok.one\na..b\nok.two");
    expect(r.errors).toHaveLength(1);
    const [err] = r.errors;
    expect(err?.line).toBe(2);
    expect(err?.raw).toBe("a..b");
  });
  it("dedupes identical patterns and counts them", () => {
    const r = parsePatternList("a.b\na.b\na.b");
    expect(r.patterns).toHaveLength(1);
    expect(r.duplicateCount).toBe(2);
    expect(r.sourceCount).toBe(3);
  });
  it("hard-rejects lists over HARD_LIMIT", () => {
    const lines = Array.from({ length: HARD_LIMIT + 1 }, (_, i) => `s.${i}`).join(
      "\n",
    );
    const r = parsePatternList(lines);
    expect(r.patterns).toHaveLength(0);
    expect(r.errors[0]?.reason).toMatch(/hard limit/);
  });
});

describe("matches", () => {
  const m = (p: string, s: string) =>
    matches(p.split("."), s.split("."));

  it("literal exact match", () => {
    expect(m("orders.create", "orders.create")).toBe(true);
    expect(m("orders.create", "orders.delete")).toBe(false);
  });
  it("'*' matches exactly one token", () => {
    expect(m("orders.*", "orders.create")).toBe(true);
    expect(m("orders.*", "orders.create.audit")).toBe(false);
    expect(m("orders.*", "orders")).toBe(false);
  });
  it("'>' matches one or more tokens", () => {
    expect(m("orders.>", "orders.create")).toBe(true);
    expect(m("orders.>", "orders.create.audit")).toBe(true);
    expect(m("orders.>", "orders")).toBe(false);
  });
  it("root '>' matches any non-empty subject", () => {
    expect(m(">", "orders.create")).toBe(true);
    expect(m(">", "anything")).toBe(true);
  });
});

describe("parseSubject", () => {
  it("accepts plain tokens", () => {
    expect(parseSubject("orders.create")).toEqual(["orders", "create"]);
  });
  it("rejects wildcard chars", () => {
    expect(parseSubject("orders.*")).toBeNull();
    expect(parseSubject("orders.>")).toBeNull();
  });
  it("rejects empty token", () => {
    expect(parseSubject("a..b")).toBeNull();
  });
  it("rejects whitespace", () => {
    expect(parseSubject("a b")).toBeNull();
  });
});

describe("exceedsSoftLimit", () => {
  it("flags only above SOFT_LIMIT", () => {
    expect(exceedsSoftLimit(SOFT_LIMIT)).toBe(false);
    expect(exceedsSoftLimit(SOFT_LIMIT + 1)).toBe(true);
  });
});

describe("TOKEN_LITERAL_RE", () => {
  it("accepts NATS literal characters", () => {
    expect(TOKEN_LITERAL_RE.test("aZ0_/-")).toBe(true);
    expect(TOKEN_LITERAL_RE.test("a!b")).toBe(false);
  });
});