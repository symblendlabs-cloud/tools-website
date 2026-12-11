// src/tools/gcp-iam-policy-auditor-browser/__tests__/exporters.test.ts

import { describe, expect, it } from "vitest";

import {
  MIME,
  buildMatrixCsv,
  buildProbeJson,
  buildPublicExposureCsv,
  buildReportJson,
  buildRiskyCsv,
} from "../exporters";
import { buildAuditReport, probeMember, buildRoleIndex } from "../audit";
import { parseCustomRole, parsePolicyDocument } from "../parse";
import type {
  AuditReport,
  MatrixRow,
  ProbeResult,
  PublicExposureRow,
  RiskyPermissionFinding,
} from "../types";

// ---------------------------------------------------------------------------
// MIME
// ---------------------------------------------------------------------------

describe("MIME", () => {
  it("exposes CSV and JSON MIME types", () => {
    expect(MIME.csv).toBe("text/csv;charset=utf-8");
    expect(MIME.json).toBe("application/json;charset=utf-8");
  });
});

// ---------------------------------------------------------------------------
// buildMatrixCsv
// ---------------------------------------------------------------------------

function rowFrom(partial: Partial<MatrixRow>): MatrixRow {
  return {
    role: "roles/viewer",
    roleRaw: "roles/viewer",
    resolution: "primitive",
    memberCount: 1,
    memberKinds: ["user"],
    condition: null,
    permissions: [],
    permissionsTruncated: false,
    ...partial,
  };
}

describe("buildMatrixCsv", () => {
  it("emits a header row", () => {
    const csv = buildMatrixCsv([]);
    expect(csv.split("\r\n")[0]).toBe(
      "role,resolution,memberCount,memberKinds,condition,permissions,permissionsTruncated",
    );
  });

  it("emits one line per row with CRLF terminators", () => {
    const csv = buildMatrixCsv([rowFrom({})]);
    const lines = csv.split("\r\n").filter((l) => l.length > 0);
    expect(lines).toHaveLength(2);
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("escapes a comma-containing field", () => {
    const csv = buildMatrixCsv([
      rowFrom({ roleRaw: "roles/a,b", permissions: ["x,y"] }),
    ]);
    expect(csv).toContain('"roles/a,b"');
    expect(csv).toContain("x,y");
  });

  it("escapes a quote-containing field by doubling", () => {
    const csv = buildMatrixCsv([
      rowFrom({ roleRaw: 'roles/a"b' }),
    ]);
    expect(csv).toContain('"roles/a""b"');
  });

  it("joins memberKinds and permissions with a pipe", () => {
    const csv = buildMatrixCsv([
      rowFrom({
        memberKinds: ["user", "group"],
        permissions: ["a.a", "b.b"],
      }),
    ]);
    expect(csv).toContain("user|group");
    expect(csv).toContain("a.a|b.b");
  });

  it("emits condition title when present", () => {
    const csv = buildMatrixCsv([
      rowFrom({
        condition: { title: "T", expression: "E", isEmpty: false },
      }),
    ]);
    expect(csv).toContain("T");
  });

  it("emits (empty condition) when the condition object is empty", () => {
    const csv = buildMatrixCsv([
      rowFrom({
        condition: { title: null, expression: null, isEmpty: true },
      }),
    ]);
    expect(csv).toContain("(empty condition)");
  });

  it("emits true/false for permissionsTruncated", () => {
    const csv = buildMatrixCsv([rowFrom({ permissionsTruncated: true })]);
    expect(csv).toContain("true");
    const csv2 = buildMatrixCsv([rowFrom({ permissionsTruncated: false })]);
    expect(csv2).toContain("false");
  });
});

// ---------------------------------------------------------------------------
// buildPublicExposureCsv
// ---------------------------------------------------------------------------

function publicRowFrom(partial: Partial<PublicExposureRow>): PublicExposureRow {
  return {
    roleRaw: "roles/viewer",
    publicPrincipals: ["allUsers"],
    condition: null,
    isPrimitive: true,
    ...partial,
  };
}

describe("buildPublicExposureCsv", () => {
  it("emits a header row", () => {
    const csv = buildPublicExposureCsv([]);
    expect(csv.split("\r\n")[0]).toBe(
      "role,publicPrincipals,condition,isPrimitive",
    );
  });

  it("joins publicPrincipals with a pipe", () => {
    const csv = buildPublicExposureCsv([
      publicRowFrom({ publicPrincipals: ["allUsers", "allAuthenticatedUsers"] }),
    ]);
    expect(csv).toContain("allUsers|allAuthenticatedUsers");
  });

  it("escapes the condition when it contains commas", () => {
    const csv = buildPublicExposureCsv([
      publicRowFrom({
        condition: {
          title: "a,b",
          expression: null,
          isEmpty: false,
        },
      }),
    ]);
    expect(csv).toContain('"a,b"');
  });
});

// ---------------------------------------------------------------------------
// buildRiskyCsv
// ---------------------------------------------------------------------------

function riskyFrom(
  partial: Partial<RiskyPermissionFinding>,
): RiskyPermissionFinding {
  return {
    role: "roles/x",
    permission: "storage.buckets.setiampolicy",
    category: "IAM policy mutation",
    viaPrimitiveRole: false,
    ...partial,
  };
}

describe("buildRiskyCsv", () => {
  it("emits a header row", () => {
    const csv = buildRiskyCsv([]);
    expect(csv.split("\r\n")[0]).toBe(
      "role,permission,category,viaPrimitiveRole",
    );
  });

  it("emits true/false for viaPrimitiveRole", () => {
    expect(buildRiskyCsv([riskyFrom({ viaPrimitiveRole: true })])).toContain(
      "true",
    );
    expect(buildRiskyCsv([riskyFrom({ viaPrimitiveRole: false })])).toContain(
      "false",
    );
  });

  it("escapes commas in the category", () => {
    const csv = buildRiskyCsv([riskyFrom({ category: "a, b" })]);
    expect(csv).toContain('"a, b"');
  });
});

// ---------------------------------------------------------------------------
// buildProbeJson
// ---------------------------------------------------------------------------

describe("buildProbeJson", () => {
  it("serializes a probe result with stable shape", () => {
    const role = parseCustomRole({
      name: "roles/x",
      includedPermissions: ["a.a", "b.b"],
    });
    const policy = parsePolicyDocument(
      JSON.stringify({
        bindings: [
          { role: "roles/x", members: ["user:a@example.com"] },
        ],
      }),
    );
    const probe: ProbeResult = probeMember(
      "user:a@example.com",
      policy,
      buildRoleIndex([role]),
    );
    const json = buildProbeJson(probe);
    const parsed = JSON.parse(json) as {
      schemaVersion: number;
      decision: string;
      permissions: string[];
      roles: Array<{ role: string; resolution: string }>;
    };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.decision).toBe("has-roles");
    expect(parsed.permissions).toEqual(["a.a", "b.b"]);
    expect(parsed.roles[0]!.role).toBe("roles/x");
    expect(parsed.roles[0]!.resolution).toBe("resolved");
  });

  it("emits a trailing newline", () => {
    const policy = parsePolicyDocument(JSON.stringify({ bindings: [] }));
    const probe = probeMember("user:a@example.com", policy, buildRoleIndex([]));
    expect(buildProbeJson(probe).endsWith("\n")).toBe(true);
  });

  it("handles invalid-member probes", () => {
    const policy = parsePolicyDocument(JSON.stringify({ bindings: [] }));
    const probe = probeMember("nope", policy, buildRoleIndex([]));
    const parsed = JSON.parse(buildProbeJson(probe)) as {
      decision: string;
    };
    expect(parsed.decision).toBe("invalid-member");
  });
});

// ---------------------------------------------------------------------------
// buildReportJson
// ---------------------------------------------------------------------------

describe("buildReportJson", () => {
  it("serializes a full report with stable shape", () => {
    const role = parseCustomRole({
      name: "roles/x",
      includedPermissions: ["storage.buckets.setIamPolicy"],
    });
    const policy = parsePolicyDocument(
      JSON.stringify({
        bindings: [
          { role: "roles/x", members: ["user:a@example.com"] },
          { role: "roles/viewer", members: ["allUsers"] },
        ],
        etag: "abc",
        version: 3,
      }),
    );
    const report: AuditReport = buildAuditReport(policy, [role]);
    const parsed = JSON.parse(buildReportJson(report)) as {
      schemaVersion: number;
      stats: { bindingCount: number; memberCount: number };
      policy: { etag: string; version: number; bindingCount: number };
      matrix: unknown[];
      publicExposure: unknown[];
      risky: unknown[];
      customRoles: unknown[];
    };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.stats.bindingCount).toBe(2);
    expect(parsed.stats.memberCount).toBe(2);
    expect(parsed.policy.etag).toBe("abc");
    expect(parsed.policy.version).toBe(3);
    expect(parsed.policy.bindingCount).toBe(2);
    expect(parsed.matrix.length).toBe(2);
    expect(parsed.publicExposure.length).toBe(1);
    expect(parsed.risky.length).toBeGreaterThan(0);
    expect(parsed.customRoles.length).toBe(1);
  });

  it("emits policy: null when no policy was parsed", () => {
    const report = buildAuditReport(null, []);
    const parsed = JSON.parse(buildReportJson(report)) as {
      policy: null;
    };
    expect(parsed.policy).toBeNull();
  });

  it("emits a trailing newline", () => {
    const report = buildAuditReport(null, []);
    expect(buildReportJson(report).endsWith("\n")).toBe(true);
  });
});