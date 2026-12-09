// src/tools/azure-rbac-role-permission-matrix/__tests__/schema.test.ts

import { describe, expect, it } from "vitest";

import { KEY_ALIASES, LIMITS, SOURCE_KEYS, SOURCE_LABELS } from "../schema";

describe("schema constants", () => {
  it("locks the documented limits", () => {
    expect(LIMITS.maxFileBytes).toBe(5 * 1024 * 1024);
    expect(LIMITS.maxExpandedPermissions).toBe(500);
    expect(LIMITS.maxRulesPerArray).toBe(20_000);
    expect(LIMITS.maxPermissionLength).toBe(512);
    expect(LIMITS.maxAssignableScopes).toBe(100);
  });

  it("freezes the objects", () => {
    expect(Object.isFrozen(LIMITS)).toBe(true);
    expect(Object.isFrozen(SOURCE_LABELS)).toBe(true);
  });

  it("exposes source arrays in display order", () => {
    expect(SOURCE_KEYS).toEqual([
      "actions",
      "notActions",
      "dataActions",
      "notDataActions",
    ]);
  });

  it("maps canonical key aliases", () => {
    expect(KEY_ALIASES.actions).toBe("actions");
    expect(KEY_ALIASES.notactions).toBe("notActions");
    expect(KEY_ALIASES.dataactions).toBe("dataActions");
    expect(KEY_ALIASES.notdataactions).toBe("notDataActions");
  });

  it("labels each source", () => {
    expect(SOURCE_LABELS.actions).toBe("Actions");
    expect(SOURCE_LABELS.notActions).toBe("NotActions");
    expect(SOURCE_LABELS.dataActions).toBe("DataActions");
    expect(SOURCE_LABELS.notDataActions).toBe("NotDataActions");
  });
});