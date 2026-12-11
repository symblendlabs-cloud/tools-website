// src/tools/gcp-iam-policy-auditor-browser/__tests__/audit.test.ts

import { describe, expect, it } from "vitest";

import {
  buildAuditReport,
  buildMemberIndex,
  buildRoleIndex,
  computeCustomRoleRows,
  computeMatrix,
  computePublicExposure,
  computeRiskyPermissions,
  probeMember,
} from "../audit";
import { parseCustomRole, parsePolicyDocument } from "../parse";
import { LIMITS } from "../schema";
import type { CustomRoleDefinition, PolicyDocument } from "../types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function policyFrom(bindings: unknown[]): PolicyDocument {
  return parsePolicyDocument(JSON.stringify({ bindings }));
}

function customRoleFrom(partial: {
  name: string;
  includedPermissions?: string[];
}): CustomRoleDefinition {
  return parseCustomRole({
    name: partial.name,
    includedPermissions: partial.includedPermissions ?? [],
  });
}

// ---------------------------------------------------------------------------
// buildMemberIndex
// ---------------------------------------------------------------------------

describe("buildMemberIndex", () => {
  it("maps a member to every binding that grants it", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["user:a@example.com"] },
      { role: "roles/editor", members: ["user:a@example.com"] },
    ]);
    const index = buildMemberIndex(policy);
    const hits = index.get("user:a@example.com");
    expect(hits).toHaveLength(2);
    expect(hits![0]!.role).toBe("roles/viewer");
    expect(hits![1]!.role).toBe("roles/editor");
  });

  it("indexes public principals", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["allUsers"] },
    ]);
    const index = buildMemberIndex(policy);
    expect(index.has("allusers")).toBe(true);
  });

  it("returns an empty map for a policy with no members", () => {
    const policy = policyFrom([{ role: "roles/viewer", members: [] }]);
    expect(buildMemberIndex(policy).size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// buildRoleIndex
// ---------------------------------------------------------------------------

describe("buildRoleIndex", () => {
  it("indexes by shortName and full name", () => {
    const role = customRoleFrom({ name: "projects/p/roles/x" });
    const index = buildRoleIndex([role]);
    expect(index.get("roles/x")).toBe(role);
    expect(index.get("projects/p/roles/x")).toBe(role);
  });

  it("returns an empty map when no custom roles exist", () => {
    expect(buildRoleIndex([]).size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// computeMatrix
// ---------------------------------------------------------------------------

describe("computeMatrix", () => {
  it("aggregates members across duplicate bindings of the same role", () => {
    const policy = policyFrom([
      {
        role: "roles/viewer",
        members: ["user:a@example.com", "user:b@example.com"],
      },
      { role: "roles/viewer", members: ["group:eng@example.com"] },
    ]);
    const { rows } = computeMatrix(policy, buildRoleIndex([]));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.memberCount).toBe(3);
    expect(rows[0]!.memberKinds.sort()).toEqual(["group", "user"]);
  });

  it("marks primitive roles as primitive", () => {
    const policy = policyFrom([
      { role: "roles/owner", members: ["user:a@example.com"] },
    ]);
    const { rows } = computeMatrix(policy, buildRoleIndex([]));
    expect(rows[0]!.resolution).toBe("primitive");
    expect(rows[0]!.permissions).toEqual([]);
  });

  it("resolves custom roles to their permission set", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["b.b", "a.a"],
    });
    const policy = policyFrom([
      { role: "roles/x", members: ["user:a@example.com"] },
    ]);
    const { rows } = computeMatrix(policy, buildRoleIndex([role]));
    expect(rows[0]!.resolution).toBe("resolved");
    expect(rows[0]!.permissions).toEqual(["a.a", "b.b"]);
  });

  it("marks unknown roles as unresolved", () => {
    const policy = policyFrom([
      { role: "roles/unknown", members: ["user:a@example.com"] },
    ]);
    const { rows } = computeMatrix(policy, buildRoleIndex([]));
    expect(rows[0]!.resolution).toBe("unresolved");
    expect(rows[0]!.permissions).toEqual([]);
  });

  it("keeps a condition only when every binding for the role is conditioned", () => {
    const conditioned = {
      role: "roles/viewer",
      members: ["user:a@example.com"],
      condition: { title: "T", expression: "E" },
    };
    const unconditioned = {
      role: "roles/viewer",
      members: ["user:b@example.com"],
    };
    const onlyCond = policyFrom([conditioned]);
    expect(
      computeMatrix(onlyCond, buildRoleIndex([])).rows[0]!.condition?.title,
    ).toBe("T");

    const mixed = policyFrom([conditioned, unconditioned]);
    expect(
      computeMatrix(mixed, buildRoleIndex([])).rows[0]!.condition,
    ).toBeNull();
  });

  it("sorts rows by role name", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: [] },
      { role: "roles/editor", members: [] },
    ]);
    const { rows } = computeMatrix(policy, buildRoleIndex([]));
    expect(rows.map((r) => r.role)).toEqual(["roles/editor", "roles/viewer"]);
  });

  it("caps permissions per row and flags truncation", () => {
    const perms = Array.from(
      { length: LIMITS.maxPermissionsPerRow + 5 },
      (_, i) => `p.${String(i).padStart(4, "0")}`,
    );
    const role = customRoleFrom({ name: "roles/x", includedPermissions: perms });
    const policy = policyFrom([
      { role: "roles/x", members: ["user:a@example.com"] },
    ]);
    const { rows } = computeMatrix(policy, buildRoleIndex([role]));
    expect(rows[0]!.permissions).toHaveLength(LIMITS.maxPermissionsPerRow);
    expect(rows[0]!.permissionsTruncated).toBe(true);
  });

  it("caps the number of rows and flags truncation", () => {
    const bindings = Array.from(
      { length: LIMITS.maxMatrixRows + 10 },
      (_, i) => ({
        role: `roles/r${String(i).padStart(4, "0")}`,
        members: [],
      }),
    );
    const policy = policyFrom(bindings);
    const result = computeMatrix(policy, buildRoleIndex([]));
    expect(result.rows).toHaveLength(LIMITS.maxMatrixRows);
    expect(result.truncated).toBe(true);
  });

  it("returns no rows for an empty policy", () => {
    const policy = policyFrom([]);
    const { rows, truncated } = computeMatrix(policy, buildRoleIndex([]));
    expect(rows).toEqual([]);
    expect(truncated).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// computePublicExposure
// ---------------------------------------------------------------------------

describe("computePublicExposure", () => {
  it("returns nothing when no public principals exist", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["user:a@example.com"] },
    ]);
    expect(computePublicExposure(policy)).toEqual([]);
  });

  it("lists a role granted to allUsers", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["allUsers"] },
    ]);
    const rows = computePublicExposure(policy);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.roleRaw).toBe("roles/viewer");
    expect(rows[0]!.publicPrincipals).toEqual(["allUsers"]);
    expect(rows[0]!.isPrimitive).toBe(true);
  });

  it("dedupes multiple public principals on the same role", () => {
    const policy = policyFrom([
      {
        role: "roles/viewer",
        members: ["allUsers", "allAuthenticatedUsers", "allUsers"],
      },
    ]);
    const rows = computePublicExposure(policy);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.publicPrincipals.sort()).toEqual([
      "allAuthenticatedUsers",
      "allUsers",
    ]);
  });

  it("captures a condition when present", () => {
    const policy = policyFrom([
      {
        role: "roles/viewer",
        members: ["allUsers"],
        condition: { title: "T", expression: "E" },
      },
    ]);
    const rows = computePublicExposure(policy);
    expect(rows[0]!.condition?.title).toBe("T");
  });

  it("sorts rows by roleRaw", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["allUsers"] },
      { role: "roles/editor", members: ["allUsers"] },
    ]);
    const rows = computePublicExposure(policy);
    expect(rows.map((r) => r.roleRaw)).toEqual([
      "roles/editor",
      "roles/viewer",
    ]);
  });
});

// ---------------------------------------------------------------------------
// computeRiskyPermissions
// ---------------------------------------------------------------------------

describe("computeRiskyPermissions", () => {
  it("flags setIamPolicy on a custom role", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["storage.buckets.setIamPolicy"],
    });
    const findings = computeRiskyPermissions([role], null);
    expect(findings.some((f) => f.category === "IAM policy mutation")).toBe(
      true,
    );
  });

  it("flags actAs on a custom role", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["iam.serviceAccounts.actAs"],
    });
    const findings = computeRiskyPermissions([role], null);
    expect(
      findings.some(
        (f) => f.category === "Service account impersonation",
      ),
    ).toBe(true);
  });

  it("flags generic delete", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["compute.instances.delete"],
    });
    const findings = computeRiskyPermissions([role], null);
    expect(findings.some((f) => f.category === "Generic delete")).toBe(true);
  });

  it("flags primitive role bindings as broad", () => {
    const policy = policyFrom([
      { role: "roles/owner", members: ["user:a@example.com"] },
    ]);
    const findings = computeRiskyPermissions([], policy);
    expect(
      findings.some(
        (f) => f.category === "Broad primitive role" && f.viaPrimitiveRole,
      ),
    ).toBe(true);
  });

  it("dedupes identical findings", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["a.b.delete"],
    });
    const findings = computeRiskyPermissions([role], null);
    const keys = findings.map((f) => `${f.role}|${f.permission}|${f.category}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("sorts findings by role, then category, then permission", () => {
    const roleA = customRoleFrom({
      name: "roles/a",
      includedPermissions: ["x.delete", "y.setIamPolicy"],
    });
    const roleB = customRoleFrom({
      name: "roles/b",
      includedPermissions: ["z.delete"],
    });
    const findings = computeRiskyPermissions([roleA, roleB], null);
    const roleSeq = findings.map((f) => f.role);
    const sortedCopy = [...roleSeq].sort((a, b) => a.localeCompare(b));
    expect(roleSeq).toEqual(sortedCopy);
  });
});

// ---------------------------------------------------------------------------
// computeCustomRoleRows
// ---------------------------------------------------------------------------

describe("computeCustomRoleRows", () => {
  it("reports permission count and truncation flag", () => {
    const perms = Array.from(
      { length: LIMITS.maxPermissionsPerRow + 1 },
      (_, i) => `p.${i}`,
    );
    const role = customRoleFrom({ name: "roles/x", includedPermissions: perms });
    const rows = computeCustomRoleRows([role]);
    expect(rows[0]!.role).toBe("roles/x");
    expect(rows[0]!.permissionCount).toBe(perms.length);
    expect(rows[0]!.truncated).toBe(true);
  });

  it("carries title and stage through", () => {
    const role = parseCustomRole({
      name: "roles/x",
      title: "My role",
      stage: "beta",
      includedPermissions: [],
    });
    const rows = computeCustomRoleRows([role]);
    expect(rows[0]!.title).toBe("My role");
    expect(rows[0]!.stage).toBe("BETA");
  });

  it("carries the deleted flag", () => {
    const role = parseCustomRole({
      name: "roles/x",
      deleted: true,
      includedPermissions: [],
    });
    expect(computeCustomRoleRows([role])[0]!.deleted).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// probeMember
// ---------------------------------------------------------------------------

describe("probeMember", () => {
  it("reports has-roles with resolved permissions", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["a.a", "b.b"],
    });
    const policy = policyFrom([
      { role: "roles/x", members: ["user:a@example.com"] },
    ]);
    const probe = probeMember(
      "user:a@example.com",
      policy,
      buildRoleIndex([role]),
    );
    expect(probe.decision).toBe("has-roles");
    expect(probe.roles).toHaveLength(1);
    expect(probe.permissions).toEqual(["a.a", "b.b"]);
  });

  it("reports no-roles when the member has no bindings", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["user:other@example.com"] },
    ]);
    const probe = probeMember(
      "user:a@example.com",
      policy,
      buildRoleIndex([]),
    );
    expect(probe.decision).toBe("no-roles");
    expect(probe.roles).toEqual([]);
    expect(probe.permissions).toEqual([]);
  });

  it("reports invalid-member for unrecognized input", () => {
    const policy = policyFrom([]);
    const probe = probeMember("not-a-member", policy, buildRoleIndex([]));
    expect(probe.decision).toBe("invalid-member");
  });

  it("flags conditioned when any granting binding carries a condition", () => {
    const policy = policyFrom([
      {
        role: "roles/viewer",
        members: ["user:a@example.com"],
        condition: { title: "T", expression: "E" },
      },
    ]);
    const probe = probeMember(
      "user:a@example.com",
      policy,
      buildRoleIndex([]),
    );
    expect(probe.conditioned).toBe(true);
  });

  it("dedupes roles across multiple bindings", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["user:a@example.com"] },
      { role: "roles/viewer", members: ["user:a@example.com"] },
    ]);
    const probe = probeMember(
      "user:a@example.com",
      policy,
      buildRoleIndex([]),
    );
    expect(probe.roles).toHaveLength(1);
  });

  it("normalizes the input principal", () => {
    const policy = policyFrom([
      { role: "roles/viewer", members: ["user:a@example.com"] },
    ]);
    const probe = probeMember(
      "USER:A@EXAMPLE.COM",
      policy,
      buildRoleIndex([]),
    );
    expect(probe.decision).toBe("has-roles");
    expect(probe.normalized).toBe("user:a@example.com");
  });
});

// ---------------------------------------------------------------------------
// buildAuditReport
// ---------------------------------------------------------------------------

describe("buildAuditReport", () => {
  it("builds a report from policy + custom roles", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["a.b.delete"],
    });
    const policy = policyFrom([
      { role: "roles/x", members: ["user:a@example.com"] },
      { role: "roles/viewer", members: ["allUsers"] },
    ]);
    const report = buildAuditReport(policy, [role]);
    expect(report.stats.bindingCount).toBe(2);
    expect(report.stats.memberCount).toBe(2);
    expect(report.stats.distinctRoles).toBe(2);
    expect(report.stats.customRoleCount).toBe(1);
    expect(report.matrix.length).toBe(2);
    expect(report.publicExposure.length).toBe(1);
    expect(report.risky.length).toBeGreaterThan(0);
    expect(report.customRoleRows.length).toBe(1);
  });

  it("handles a null policy gracefully", () => {
    const role = customRoleFrom({
      name: "roles/x",
      includedPermissions: ["a.b.delete"],
    });
    const report = buildAuditReport(null, [role]);
    expect(report.policy).toBeNull();
    expect(report.matrix).toEqual([]);
    expect(report.publicExposure).toEqual([]);
    expect(report.stats.bindingCount).toBe(0);
    expect(report.stats.memberCount).toBe(0);
    expect(report.stats.distinctRoles).toBe(0);
    expect(report.risky.length).toBeGreaterThan(0);
  });

  it("handles empty custom roles + empty policy", () => {
    const policy = policyFrom([]);
    const report = buildAuditReport(policy, []);
    expect(report.matrix).toEqual([]);
    expect(report.publicExposure).toEqual([]);
    expect(report.risky).toEqual([]);
    expect(report.customRoleRows).toEqual([]);
  });
});