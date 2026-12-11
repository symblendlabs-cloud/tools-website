// src/tools/gcp-iam-policy-auditor-browser/__tests__/parse.test.ts

import { describe, expect, it } from "vitest";

import {
  GcpIamParseError,
  normalizePrincipal,
  normalizeRoleName,
  parseCondition,
  parseCustomRole,
  parseCustomRolesText,
  parseJsonText,
  parsePolicyDocument,
} from "../parse";
import { LIMITS } from "../schema";

// ---------------------------------------------------------------------------
// parseJsonText
// ---------------------------------------------------------------------------

describe("parseJsonText", () => {
  it("rejects empty input", () => {
    expect(() => parseJsonText("")).toThrow(GcpIamParseError);
    expect(() => parseJsonText("")).toThrow(/empty/i);
  });

  it("rejects whitespace-only input", () => {
    expect(() => parseJsonText("   \n\t ")).toThrow(/empty/i);
  });

  it("strips a leading BOM", () => {
    expect(parseJsonText("\uFEFF{\"a\":1}")).toEqual({ a: 1 });
  });

  it("reports invalid JSON with the underlying detail", () => {
    expect(() => parseJsonText("{ nope }")).toThrow(/Invalid JSON/);
  });

  it("rejects input over the character cap", () => {
    const big = "x".repeat(LIMITS.maxInputChars + 1);
    expect(() => parseJsonText(big)).toThrow(/exceeds/);
  });
});

// ---------------------------------------------------------------------------
// normalizePrincipal
// ---------------------------------------------------------------------------

describe("normalizePrincipal", () => {
  it("parses a user principal", () => {
    const p = normalizePrincipal("user:alice@example.com");
    expect(p.kind).toBe("user");
    expect(p.identifier).toBe("alice@example.com");
    expect(p.isPublic).toBe(false);
    expect(p.normalized).toBe("user:alice@example.com");
  });

  it("parses a service account principal case-insensitively", () => {
    const p = normalizePrincipal("ServiceAccount:svc@proj.iam.gserviceaccount.com");
    expect(p.kind).toBe("serviceAccount");
    expect(p.identifier).toBe("svc@proj.iam.gserviceaccount.com");
  });

  it("parses a group principal", () => {
    const p = normalizePrincipal("group:eng@example.com");
    expect(p.kind).toBe("group");
  });

  it("parses a domain principal", () => {
    const p = normalizePrincipal("domain:example.com");
    expect(p.kind).toBe("domain");
    expect(p.identifier).toBe("example.com");
  });

  it("marks allUsers as public", () => {
    const p = normalizePrincipal("allUsers");
    expect(p.kind).toBe("allUsers");
    expect(p.isPublic).toBe(true);
    expect(p.identifier).toBeNull();
  });

  it("marks allAuthenticatedUsers as public (case-insensitive)", () => {
    const p = normalizePrincipal("ALLAUTHENTICATEDUSERS");
    expect(p.kind).toBe("allAuthenticatedUsers");
    expect(p.isPublic).toBe(true);
  });

  it("flags an unrecognized member as unknown", () => {
    const p = normalizePrincipal("foo");
    expect(p.kind).toBe("unknown");
    expect(p.isPublic).toBe(false);
    expect(p.identifier).toBeNull();
  });

  it("preserves the raw string trimmed", () => {
    const p = normalizePrincipal("  user:bob@example.com  ");
    expect(p.raw).toBe("user:bob@example.com");
  });

  it("treats a prefix with no identifier as having null identifier", () => {
    const p = normalizePrincipal("user:");
    expect(p.kind).toBe("user");
    expect(p.identifier).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// normalizeRoleName
// ---------------------------------------------------------------------------

describe("normalizeRoleName", () => {
  it("keeps a short roles/ name as-is", () => {
    const r = normalizeRoleName("roles/editor");
    expect(r.role).toBe("roles/editor");
    expect(r.isFullPath).toBe(false);
  });

  it("shortens a full project role path", () => {
    const r = normalizeRoleName("projects/p1/roles/customRole");
    expect(r.role).toBe("roles/customRole");
    expect(r.isFullPath).toBe(true);
    expect(r.raw).toBe("projects/p1/roles/customRole");
  });

  it("shortens a full organization role path", () => {
    const r = normalizeRoleName("organizations/123/roles/orgRole");
    expect(r.role).toBe("roles/orgRole");
    expect(r.isFullPath).toBe(true);
  });

  it("handles case-insensitive marker matching", () => {
    const r = normalizeRoleName("PROJECTS/p1/ROLES/R");
    expect(r.role).toBe("roles/R");
    expect(r.isFullPath).toBe(true);
  });

  it("trims surrounding whitespace", () => {
    const r = normalizeRoleName("  roles/viewer  ");
    expect(r.role).toBe("roles/viewer");
  });
});

// ---------------------------------------------------------------------------
// parseCondition
// ---------------------------------------------------------------------------

describe("parseCondition", () => {
  it("returns null for non-object input", () => {
    expect(parseCondition(null)).toBeNull();
    expect(parseCondition("expr")).toBeNull();
    expect(parseCondition([])).toBeNull();
  });

  it("extracts title and expression", () => {
    const c = parseCondition({
      title: "Only weekday",
      expression: "request.time.getDayOfWeek() < 6",
    });
    expect(c?.title).toBe("Only weekday");
    expect(c?.expression).toBe("request.time.getDayOfWeek() < 6");
    expect(c?.isEmpty).toBe(false);
  });

  it("flags an empty condition object", () => {
    const c = parseCondition({});
    expect(c?.isEmpty).toBe(true);
    expect(c?.title).toBeNull();
    expect(c?.expression).toBeNull();
  });

  it("truncates long expressions with an ellipsis", () => {
    const long = "x".repeat(LIMITS.maxConditionLength + 50);
    const c = parseCondition({ expression: long });
    expect(c?.expression?.endsWith("\u2026")).toBe(true);
    expect((c?.expression ?? "").length).toBe(LIMITS.maxConditionLength);
  });
});

// ---------------------------------------------------------------------------
// parsePolicyDocument
// ---------------------------------------------------------------------------

describe("parsePolicyDocument", () => {
  it("rejects a non-object root", () => {
    expect(() => parsePolicyDocument("[1,2]")).toThrow(/must be a JSON object/);
  });

  it("requires a bindings array", () => {
    expect(() => parsePolicyDocument("{}")).toThrow(/bindings/);
    expect(() => parsePolicyDocument('{"bindings":{}}')).toThrow(/bindings/);
  });

  it("parses a minimal document", () => {
    const doc = parsePolicyDocument(
      JSON.stringify({
        bindings: [
          {
            role: "roles/viewer",
            members: ["user:alice@example.com"],
          },
        ],
      }),
    );
    expect(doc.bindings).toHaveLength(1);
    expect(doc.bindings[0]!.role).toBe("roles/viewer");
    expect(doc.bindings[0]!.members).toHaveLength(1);
    expect(doc.bindings[0]!.condition).toBeNull();
    expect(doc.etag).toBeNull();
    expect(doc.version).toBeNull();
  });

  it("reads etag and version", () => {
    const doc = parsePolicyDocument(
      JSON.stringify({
        bindings: [],
        etag: "abc",
        version: 3,
      }),
    );
    expect(doc.etag).toBe("abc");
    expect(doc.version).toBe(3);
  });

  it("rejects a binding without a role", () => {
    expect(() =>
      parsePolicyDocument(
        JSON.stringify({ bindings: [{ members: [] }] }),
      ),
    ).toThrow(/role/);
  });

  it("rejects a binding whose role is empty", () => {
    expect(() =>
      parsePolicyDocument(
        JSON.stringify({ bindings: [{ role: "  ", members: [] }] }),
      ),
    ).toThrow(/role/);
  });

  it("skips non-string members and empty strings", () => {
    const doc = parsePolicyDocument(
      JSON.stringify({
        bindings: [
          {
            role: "roles/viewer",
            members: ["user:a@example.com", 42, null, "", "  "],
          },
        ],
      }),
    );
    expect(doc.bindings[0]!.members).toHaveLength(1);
    expect(doc.bindings[0]!.members[0]!.normalized).toBe("user:a@example.com");
  });

  it("preserves binding order via index", () => {
    const doc = parsePolicyDocument(
      JSON.stringify({
        bindings: [
          { role: "roles/editor", members: [] },
          { role: "roles/viewer", members: [] },
        ],
      }),
    );
    expect(doc.bindings[0]!.index).toBe(0);
    expect(doc.bindings[1]!.index).toBe(1);
  });

  it("normalizes full-path role names on bindings", () => {
    const doc = parsePolicyDocument(
      JSON.stringify({
        bindings: [
          {
            role: "projects/p/roles/x",
            members: ["user:a@example.com"],
          },
        ],
      }),
    );
    expect(doc.bindings[0]!.role).toBe("roles/x");
    expect(doc.bindings[0]!.roleIsFullPath).toBe(true);
  });

  it("rejects too many bindings", () => {
    const bindings = Array.from({ length: LIMITS.maxBindings + 1 }, () => ({
      role: "roles/viewer",
      members: [],
    }));
    expect(() => parsePolicyDocument(JSON.stringify({ bindings }))).toThrow(
      /limit/,
    );
  });

  it("rejects a binding with too many members", () => {
    const members = Array.from(
      { length: LIMITS.maxMembersPerBinding + 1 },
      (_, i) => `user:u${i}@example.com`,
    );
    expect(() =>
      parsePolicyDocument(
        JSON.stringify({
          bindings: [{ role: "roles/viewer", members }],
        }),
      ),
    ).toThrow(/limit/);
  });

  it("surfaces a condition summary when present", () => {
    const doc = parsePolicyDocument(
      JSON.stringify({
        bindings: [
          {
            role: "roles/viewer",
            members: ["user:a@example.com"],
            condition: { title: "T", expression: "E" },
          },
        ],
      }),
    );
    expect(doc.bindings[0]!.condition?.title).toBe("T");
    expect(doc.bindings[0]!.condition?.expression).toBe("E");
  });
});

// ---------------------------------------------------------------------------
// parseCustomRole
// ---------------------------------------------------------------------------

describe("parseCustomRole", () => {
  it("rejects a non-object role", () => {
    expect(() => parseCustomRole(42, 0)).toThrow(/index 0/);
  });

  it("requires a name", () => {
    expect(() => parseCustomRole({ title: "x" })).toThrow(/name/);
  });

  it("parses includedPermissions lowercased and deduplicated", () => {
    const role = parseCustomRole({
      name: "projects/p/roles/x",
      includedPermissions: [
        "storage.buckets.get",
        "Storage.Buckets.Get",
        "compute.instances.list",
      ],
    });
    expect(role.shortName).toBe("roles/x");
    expect(role.includedPermissions).toEqual([
      "storage.buckets.get",
      "compute.instances.list",
    ]);
    expect(role.permissionCountRaw).toBe(3);
  });

  it("normalizes a recognized stage to uppercase", () => {
    const role = parseCustomRole({ name: "roles/x", stage: "beta" });
    expect(role.stage).toBe("BETA");
  });

  it("preserves an unrecognized stage verbatim", () => {
    const role = parseCustomRole({ name: "roles/x", stage: "weird" });
    expect(role.stage).toBe("weird");
  });

  it("reads deleted", () => {
    expect(parseCustomRole({ name: "roles/x", deleted: true }).deleted).toBe(
      true,
    );
    expect(parseCustomRole({ name: "roles/x" }).deleted).toBe(false);
  });

  it("truncates over-long permission strings", () => {
    const long = "a".repeat(LIMITS.maxPermissionLength + 20);
    const role = parseCustomRole({
      name: "roles/x",
      includedPermissions: [long],
    });
    expect(role.includedPermissions[0]!.length).toBe(
      LIMITS.maxPermissionLength,
    );
  });

  it("rejects too many includedPermissions", () => {
    const perms = Array.from(
      { length: LIMITS.maxIncludedPermissions + 1 },
      (_, i) => `p.${i}`,
    );
    expect(() =>
      parseCustomRole({ name: "roles/x", includedPermissions: perms }),
    ).toThrow(/limit/);
  });
});

// ---------------------------------------------------------------------------
// parseCustomRolesText
// ---------------------------------------------------------------------------

describe("parseCustomRolesText", () => {
  it("accepts a single role object", () => {
    const roles = parseCustomRolesText(
      JSON.stringify({ name: "roles/x", includedPermissions: ["a.b"] }),
    );
    expect(roles).toHaveLength(1);
    expect(roles[0]!.shortName).toBe("roles/x");
  });

  it("accepts an array of roles", () => {
    const roles = parseCustomRolesText(
      JSON.stringify([
        { name: "roles/a", includedPermissions: [] },
        { name: "roles/b", includedPermissions: [] },
      ]),
    );
    expect(roles.map((r) => r.shortName)).toEqual(["roles/a", "roles/b"]);
  });

  it("reports the offending index on failure", () => {
    expect(() =>
      parseCustomRolesText(JSON.stringify([{ name: "roles/a" }, 5])),
    ).toThrow(/index 1/);
  });
});