// src/tools/azure-rbac-role-permission-matrix/__tests__/matrix.test.ts

import { describe, expect, it } from "vitest";

import { computeMatrix, probePermission, ruleCovers } from "../matrix";
import { parseRoleDefinition } from "../parse";
import type { PermissionRule, RoleDefinition } from "../types";

function rule(
  raw: string,
  source: PermissionRule["source"],
): PermissionRule {
  const normalized = raw.toLowerCase().replace(/\/+$/, "");
  return {
    raw,
    normalized,
    source,
    isWildcard: /(^|\/)\*/.test(normalized),
  };
}

function role(partial: Partial<RoleDefinition>): RoleDefinition {
  return {
    name: "R",
    id: null,
    isCustom: true,
    description: "",
    assignableScopes: [],
    rules: {
      actions: [],
      notActions: [],
      dataActions: [],
      notDataActions: [],
      ...(partial.rules ?? {}),
    },
    ...partial,
  };
}

describe("ruleCovers", () => {
  it("exact match", () => {
    expect(ruleCovers(rule("a/b/read", "actions"), "a/b/read")).toBe(true);
    expect(ruleCovers(rule("a/b/read", "actions"), "a/b/write")).toBe(false);
  });

  it("trailing wildcard", () => {
    expect(ruleCovers(rule("a/b/*", "actions"), "a/b/read")).toBe(true);
    expect(ruleCovers(rule("a/*", "actions"), "a/b")).toBe(true);
  });

  it("bare star matches only single segment", () => {
    expect(ruleCovers(rule("*", "actions"), "a")).toBe(true);
    expect(ruleCovers(rule("*", "actions"), "a/b")).toBe(false);
  });

  it("middle wildcard", () => {
    expect(ruleCovers(rule("a/*/read", "actions"), "a/b/read")).toBe(true);
    expect(ruleCovers(rule("a/*/read", "actions"), "a/b/write")).toBe(false);
  });
});

describe("computeMatrix", () => {
  it("grants concrete permissions", () => {
    const r = role({
      rules: {
        actions: [rule("a/b/read", "actions"), rule("a/b/write", "actions")],
        notActions: [],
        dataActions: [],
        notDataActions: [],
      },
    });
    const m = computeMatrix(r);
    expect(m.effective).toHaveLength(2);
    expect(m.effective.every((e) => e.decision === "allowed")).toBe(true);
  });

  it("notActions overrides a matching action", () => {
    const r = role({
      rules: {
        actions: [rule("a/b/read", "actions"), rule("a/b/write", "actions")],
        notActions: [rule("a/b/write", "notActions")],
        dataActions: [],
        notDataActions: [],
      },
    });
    const m = computeMatrix(r);
    const write = m.effective.find((e) => e.permission === "a/b/write");
    expect(write?.decision).toBe("denied");
    expect(write?.deniedBy).toBe("notActions");
  });

  it("wildcard grant expanded against known concrete perms", () => {
    const r = role({
      rules: {
        actions: [rule("a/b/*", "actions")],
        notActions: [rule("a/b/secret", "notActions")],
        dataActions: [],
        notDataActions: [],
      },
    });
    const m = computeMatrix(r);
    const secret = m.effective.find((e) => e.permission === "a/b/secret");
    expect(secret?.decision).toBe("denied");
  });

  it("data actions counted separately", () => {
    const r = role({
      rules: {
        actions: [],
        notActions: [],
        dataActions: [rule("d/e/read", "dataActions")],
        notDataActions: [],
      },
    });
    const m = computeMatrix(r);
    expect(m.effective).toHaveLength(1);
    expect(m.effective[0]?.grantedBy).toBe("dataActions");
  });
});

describe("probePermission", () => {
  it("returns allowed", () => {
    const r = role({
      rules: {
        actions: [rule("a/b/read", "actions")],
        notActions: [],
        dataActions: [],
        notDataActions: [],
      },
    });
    const p = probePermission(r, "a/b/read");
    expect(p.decision).toBe("allowed");
    expect(p.grantedBy?.raw).toBe("a/b/read");
  });

  it("returns denied with exclusion", () => {
    const r = role({
      rules: {
        actions: [rule("a/b/*", "actions")],
        notActions: [rule("a/b/secret", "notActions")],
        dataActions: [],
        notDataActions: [],
      },
    });
    const p = probePermission(r, "a/b/secret");
    expect(p.decision).toBe("denied");
    expect(p.deniedBy?.raw).toBe("a/b/secret");
    expect(p.matchedGrants).toHaveLength(1);
  });

  it("returns not-covered", () => {
    const r = role({
      rules: {
        actions: [rule("a/b/read", "actions")],
        notActions: [],
        dataActions: [],
        notDataActions: [],
      },
    });
    expect(probePermission(r, "z/y/x").decision).toBe("not-covered");
  });

  it("normalizes probe input", () => {
    const r = role({
      rules: {
        actions: [rule("A/B/Read", "actions")],
        notActions: [],
        dataActions: [],
        notDataActions: [],
      },
    });
    expect(probePermission(r, "  A/B/Read  ").decision).toBe("allowed");
  });
});

describe("integration with parseRoleDefinition", () => {
  it("parses then computes", () => {
    const roleDef = parseRoleDefinition({
      Name: "Sample",
      Actions: ["Microsoft.Foo/*"],
      NotActions: ["Microsoft.Foo/secret"],
    });
    const m = computeMatrix(roleDef);
    // Only concrete perms we know: Microsoft.Foo/secret (from NotActions).
    expect(m.effective).toHaveLength(1);
    expect(m.effective[0]?.permission).toBe("microsoft.foo/secret");
    expect(m.effective[0]?.decision).toBe("denied");
  });
});