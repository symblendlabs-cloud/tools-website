// src/tools/azure-rbac-role-permission-matrix/__tests__/parse.test.ts

import { describe, expect, it } from "vitest";

import {
  RoleParseError,
  isWildcardPermission,
  normalizePermission,
  parseJsonText,
  parseRoleDefinition,
} from "../parse";

describe("normalizePermission", () => {
  it("lowercases and trims", () => {
    expect(normalizePermission("  Microsoft.Compute/virtualMachines/read ")).toBe(
      "microsoft.compute/virtualmachines/read",
    );
  });

  it("collapses internal whitespace", () => {
    expect(normalizePermission("Microsoft.Foo/  Bar")).toBe(
      "microsoft.foo/ bar",
    );
  });

  it("strips trailing slashes", () => {
    expect(normalizePermission("Microsoft.Foo/read///")).toBe(
      "microsoft.foo/read",
    );
  });

  it("preserves wildcards", () => {
    expect(normalizePermission("Microsoft.Foo/*")).toBe("microsoft.foo/*");
    expect(normalizePermission("*")).toBe("*");
  });
});

describe("isWildcardPermission", () => {
  it("detects segment wildcards", () => {
    expect(isWildcardPermission("*")).toBe(true);
    expect(isWildcardPermission("microsoft.foo/*")).toBe(true);
    expect(isWildcardPermission("microsoft.foo/*/read")).toBe(true);
  });

  it("rejects non-wildcard strings", () => {
    expect(isWildcardPermission("microsoft.foo/read")).toBe(false);
    expect(isWildcardPermission("microsoft.foo")).toBe(false);
  });

  it("does not treat inline asterisks as segment wildcards", () => {
    expect(isWildcardPermission("microsoft.foo*")).toBe(false);
  });
});

describe("parseJsonText", () => {
  it("parses valid JSON", () => {
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 });
  });

  it("strips a UTF-8 BOM", () => {
    expect(parseJsonText('\uFEFF{"a":1}')).toEqual({ a: 1 });
  });

  it("rejects empty input", () => {
    expect(() => parseJsonText("   ")).toThrow(RoleParseError);
  });

  it("reports invalid JSON", () => {
    expect(() => parseJsonText("{ not json")).toThrow(/Invalid JSON/);
  });
});

describe("parseRoleDefinition", () => {
  const role = {
    Name: "Test Role",
    Id: "11111111-1111-1111-1111-111111111111",
    IsCustom: true,
    Description: "A test role.",
    Actions: ["Microsoft.Compute/virtualMachines/read", "Microsoft.Foo/*"],
    NotActions: ["Microsoft.Foo/secret"],
    DataActions: ["Microsoft.Storage/blob/read"],
    NotDataActions: ["Microsoft.Storage/blob/delete"],
    AssignableScopes: ["/subscriptions/abc"],
  };

  it("parses the canonical shape", () => {
    const parsed = parseRoleDefinition(role);
    expect(parsed.name).toBe("Test Role");
    expect(parsed.id).toBe("11111111-1111-1111-1111-111111111111");
    expect(parsed.isCustom).toBe(true);
    expect(parsed.assignableScopes).toEqual(["/subscriptions/abc"]);
    expect(parsed.rules.actions).toHaveLength(2);
    expect(parsed.rules.actions[1]?.isWildcard).toBe(true);
    expect(parsed.rules.notActions[0]?.normalized).toBe("microsoft.foo/secret");
    expect(parsed.rules.dataActions).toHaveLength(1);
    expect(parsed.rules.notDataActions).toHaveLength(1);
  });

  it("is case-insensitive on keys", () => {
    const parsed = parseRoleDefinition({
      name: "lower",
      actions: ["a/b"],
      notactions: ["a/c"],
    });
    expect(parsed.name).toBe("lower");
    expect(parsed.rules.actions).toHaveLength(1);
    expect(parsed.rules.notActions).toHaveLength(1);
  });

  it("dedupes within an array", () => {
    const parsed = parseRoleDefinition({
      Actions: ["A/B", "a/b", "a/b/"],
    });
    expect(parsed.rules.actions).toHaveLength(1);
  });

  it("rejects non-object input", () => {
    expect(() => parseRoleDefinition([])).toThrow(RoleParseError);
    expect(() => parseRoleDefinition("x")).toThrow(RoleParseError);
  });

  it("rejects non-string array entries", () => {
    expect(() =>
      parseRoleDefinition({ Actions: [1, 2] }),
    ).toThrow(/only strings/);
  });

  it("rejects a role with no permission arrays", () => {
    expect(() => parseRoleDefinition({ Name: "empty" })).toThrow(
      /no Actions/,
    );
  });

  it("defaults missing metadata", () => {
    const parsed = parseRoleDefinition({ Actions: ["a/b"] });
    expect(parsed.name).toBe("Untitled role");
    expect(parsed.id).toBeNull();
    expect(parsed.isCustom).toBe(false);
    expect(parsed.description).toBe("");
    expect(parsed.assignableScopes).toEqual([]);
  });
});