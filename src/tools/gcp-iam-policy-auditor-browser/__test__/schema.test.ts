// src/tools/gcp-iam-policy-auditor-browser/__tests__/schema.test.ts

import { describe, expect, it } from "vitest";

import {
  BUILTIN_ROLE_PREFIX,
  CUSTOM_ROLE_MARKER,
  LIMITS,
  MEMBER_KIND_LABELS,
  MIME,
  PRIMITIVE_ROLES,
  PRINCIPAL_PREFIXES,
  PUBLIC_PRINCIPALS,
  RISKY_PATTERNS,
  STAGES,
} from "../schema";

describe("schema constants", () => {
  it("locks the documented limits", () => {
    expect(LIMITS.maxFileBytes).toBe(5 * 1024 * 1024);
    expect(LIMITS.maxInputChars).toBe(2_000_000);
    expect(LIMITS.maxBindings).toBe(10_000);
    expect(LIMITS.maxMembersPerBinding).toBe(5_000);
    expect(LIMITS.maxIncludedPermissions).toBe(20_000);
    expect(LIMITS.maxPermissionLength).toBe(512);
    expect(LIMITS.maxMatrixRows).toBe(1_000);
    expect(LIMITS.maxPermissionsPerRow).toBe(200);
    expect(LIMITS.maxDistinctRoles).toBe(5_000);
    expect(LIMITS.maxConditionLength).toBe(240);
  });

  it("freezes the primary constant objects", () => {
    expect(Object.isFrozen(LIMITS)).toBe(true);
    expect(Object.isFrozen(MEMBER_KIND_LABELS)).toBe(true);
    expect(Object.isFrozen(MIME)).toBe(true);
    expect(Object.isFrozen(PRIMITIVE_ROLES)).toBe(true);
    expect(Object.isFrozen(PRINCIPAL_PREFIXES)).toBe(true);
    expect(Object.isFrozen(PUBLIC_PRINCIPALS)).toBe(true);
    expect(Object.isFrozen(STAGES)).toBe(true);
    expect(Object.isFrozen(RISKY_PATTERNS)).toBe(true);
  });

  it("exposes the recognized member prefixes", () => {
    expect(PRINCIPAL_PREFIXES).toEqual([
      "user:",
      "serviceaccount:",
      "group:",
      "domain:",
    ]);
  });

  it("exposes the public principals", () => {
    expect(PUBLIC_PRINCIPALS).toEqual([
      "allusers",
      "allauthenticatedusers",
    ]);
  });

  it("exposes the primitive roles", () => {
    expect(PRIMITIVE_ROLES).toEqual([
      "roles/owner",
      "roles/editor",
      "roles/viewer",
    ]);
  });

  it("exposes the lifecycle stages", () => {
    expect(STAGES).toEqual([
      "ALPHA",
      "BETA",
      "GA",
      "DEPRECATED",
      "DISABLED",
      "EAP",
    ]);
  });

  it("labels every member kind", () => {
    expect(MEMBER_KIND_LABELS.user).toBe("User");
    expect(MEMBER_KIND_LABELS.serviceAccount).toBe("Service account");
    expect(MEMBER_KIND_LABELS.group).toBe("Group");
    expect(MEMBER_KIND_LABELS.domain).toBe("Domain");
    expect(MEMBER_KIND_LABELS.allUsers).toBe("All users (public)");
    expect(MEMBER_KIND_LABELS.allAuthenticatedUsers).toBe(
      "All authenticated (public)",
    );
    expect(MEMBER_KIND_LABELS.unknown).toBe("Unknown");
  });

  it("exposes MIME types", () => {
    expect(MIME.csv).toBe("text/csv;charset=utf-8");
    expect(MIME.json).toBe("application/json;charset=utf-8");
  });

  it("keeps role name markers stable", () => {
    expect(BUILTIN_ROLE_PREFIX).toBe("roles/");
    expect(CUSTOM_ROLE_MARKER).toBe("/roles/");
  });

  it("provides stable ids for every risky pattern", () => {
    const ids = RISKY_PATTERNS.map((p) => p.id);
    expect(ids).toContain("set-iam-policy");
    expect(ids).toContain("act-as");
    expect(ids).toContain("generic-delete");
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("matches risky patterns case-insensitively on lowercased input", () => {
    const setIam = RISKY_PATTERNS.find((p) => p.id === "set-iam-policy");
    expect(setIam?.pattern.test("storage.buckets.setiampolicy")).toBe(true);
    expect(setIam?.pattern.test("storage.buckets.getiampolicy")).toBe(false);

    const actAs = RISKY_PATTERNS.find((p) => p.id === "act-as");
    expect(actAs?.pattern.test("iam.serviceaccounts.actas")).toBe(true);
    expect(actAs?.pattern.test("iam.serviceaccounts.get")).toBe(false);
  });
});