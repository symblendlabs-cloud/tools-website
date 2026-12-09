// src/tools/nats-subject-permission-tester/__tests__/matcher.test.ts

import { describe, expect, it } from "vitest";

import {
  evaluateBatch,
  evaluateCandidate,
  prepareCandidates,
  probePattern,
  probeSet,
} from "../matcher";
import { parsePatternList, parseSubject } from "../subjects";
import type { ParsedPattern, PermissionSet } from "../types";

function pat(text: string): ParsedPattern {
  return { text, tokens: text.split(".") };
}

function set(overrides: Partial<PermissionSet> = {}): PermissionSet {
  return {
    publishAllow: [],
    publishDeny: [],
    subscribeAllow: [],
    subscribeDeny: [],
    ...overrides,
  };
}

const tokens = (s: string) => {
  const t = parseSubject(s);
  if (!t) throw new Error(`bad subject: ${s}`);
  return t;
};

describe("evaluateCandidate", () => {
  it("allow-list match alone -> allow", () => {
    const s = set({ publishAllow: [pat("orders.*")] });
    const r = evaluateCandidate("orders.create", tokens("orders.create"), s);
    expect(r.pub).toBe("allow");
    expect(r.pubReasons).toContain("allow-list match");
  });

  it("deny + allow -> deny wins", () => {
    const s = set({
      publishAllow: [pat("orders.*")],
      publishDeny: [pat("orders.delete")],
    });
    const r = evaluateCandidate("orders.delete", tokens("orders.delete"), s);
    expect(r.pub).toBe("deny");
    expect(r.pubReasons).toContain("deny-list match");
  });

  it("deny alone (no allow) -> deny, still reported as deny", () => {
    const s = set({ publishDeny: [pat("orders.>")] });
    const r = evaluateCandidate("orders.create", tokens("orders.create"), s);
    expect(r.pub).toBe("deny");
    expect(r.pubReasons).toContain("no allow match");
  });

  it("neither -> none", () => {
    const s = set({ publishAllow: [pat("orders.*")] });
    const r = evaluateCandidate("events.x", tokens("events.x"), s);
    expect(r.pub).toBe("none");
    expect(r.pubReasons).toContain("no allow or deny match");
  });

  it("pub and sub independent", () => {
    const s = set({
      publishAllow: [pat("orders.*")],
      subscribeAllow: [pat("events.*")],
    });
    const r = evaluateCandidate("orders.create", tokens("orders.create"), s);
    expect(r.pub).toBe("allow");
    expect(r.sub).toBe("none");
  });

  it("'>' requires >=1 remaining token", () => {
    const s = set({ publishAllow: [pat("orders.>")] });
    const r1 = evaluateCandidate("orders.create.audit", tokens("orders.create.audit"), s);
    const r2 = evaluateCandidate("orders", tokens("orders"), s);
    expect(r1.pub).toBe("allow");
    expect(r2.pub).toBe("none");
  });
});

describe("evaluateBatch", () => {
  it("skips invalid subjects and reports errors with 1-based lines", () => {
    const s = set({ publishAllow: [pat("orders.*")] });
    const r = evaluateBatch(["orders.create", "bad *subject", "orders.delete"], s);
    expect(r.results).toHaveLength(2);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]?.line).toBe(2);
    expect(r.subjectCount).toBe(3);
  });
});

describe("prepareCandidates", () => {
  it("drops invalid subjects", () => {
    const out = prepareCandidates(["orders.create", "a.*", "events.x"]);
    expect(out.map((c) => c.raw)).toEqual(["orders.create", "events.x"]);
  });
});

describe("probePattern", () => {
  it("returns matched concrete subjects", () => {
    const cands = prepareCandidates(["orders.create", "orders.delete", "events.x"]);
    const r = probePattern(pat("orders.*"), cands);
    expect(r.matched).toEqual(["orders.create", "orders.delete"]);
    expect(r.truncated).toBe(false);
  });

  it("empty candidate set -> empty, not truncated", () => {
    const r = probePattern(pat("orders.*"), []);
    expect(r.matched).toEqual([]);
    expect(r.truncated).toBe(false);
  });
});

describe("probeSet", () => {
  it("probes all four lists", () => {
    const s = set({
      publishAllow: [pat("orders.*")],
      publishDeny: [pat("orders.delete")],
      subscribeAllow: [pat("events.>")],
      subscribeDeny: [],
    });
    const cands = prepareCandidates([
      "orders.create",
      "orders.delete",
      "events.created",
    ]);
    const r = probeSet(s, cands);
    expect(r.pubAllow[0]?.matched).toEqual(["orders.create", "orders.delete"]);
    expect(r.pubDeny[0]?.matched).toEqual(["orders.delete"]);
    expect(r.subAllow[0]?.matched).toEqual(["events.created"]);
    expect(r.subDeny).toEqual([]);
  });
});

describe("parsePatternList -> evaluateBatch integration", () => {
  it("end-to-end precedence", () => {
    const pa = parsePatternList("orders.*\nevents.created").patterns;
    const pd = parsePatternList("orders.delete").patterns;
    const s = set({ publishAllow: pa, publishDeny: pd });
    const r = evaluateBatch(
      ["orders.create", "orders.delete", "events.created", "other.x"],
      s,
    );
    expect(r.results.map((x) => x.pub)).toEqual(["allow", "deny", "allow", "none"]);
  });
});