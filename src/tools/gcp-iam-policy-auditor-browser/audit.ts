// src/tools/gcp-iam-policy-auditor-browser/audit.ts

import { LIMITS, PRIMITIVE_ROLES, RISKY_PATTERNS } from "./schema";
import { normalizePrincipal } from "./parse";
import type {
  AuditReport,
  Binding,
  CustomRoleDefinition,
  CustomRoleRow,
  MatrixRow,
  MemberKind,
  PolicyDocument,
  Principal,
  ProbeDecision,
  ProbeResult,
  PublicExposureRow,
  ResolvedRole,
  RiskyPermissionFinding,
} from "./types";

// ---------------------------------------------------------------------------
// Indexes
// ---------------------------------------------------------------------------

/** Map from normalized principal -> role names granted. */
export function buildMemberIndex(
  policy: PolicyDocument,
): Map<string, Binding[]> {
  const index = new Map<string, Binding[]>();
  for (const binding of policy.bindings) {
    for (const member of binding.members) {
      const list = index.get(member.normalized);
      if (list) {
        list.push(binding);
      } else {
        index.set(member.normalized, [binding]);
      }
    }
  }
  return index;
}

/** Map from normalized short role name -> custom role definition. */
export function buildRoleIndex(
  customRoles: readonly CustomRoleDefinition[],
): Map<string, CustomRoleDefinition> {
  const index = new Map<string, CustomRoleDefinition>();
  for (const role of customRoles) {
    index.set(role.shortName.toLowerCase(), role);
    index.set(role.name.toLowerCase(), role);
  }
  return index;
}

function isPrimitiveRole(role: string): boolean {
  return PRIMITIVE_ROLES.includes(role.toLowerCase());
}

function resolveRole(
  role: string,
  roleRaw: string,
  roleIndex: Map<string, CustomRoleDefinition>,
): ResolvedRole {
  const lower = role.toLowerCase();
  if (isPrimitiveRole(role)) {
    return {
      role,
      roleRaw,
      resolution: "primitive",
      permissions: [],
      isPrimitive: true,
    };
  }
  const custom = roleIndex.get(lower);
  if (custom) {
    return {
      role,
      roleRaw,
      resolution: "resolved",
      permissions: [...custom.includedPermissions].sort(),
      isPrimitive: false,
    };
  }
  return {
    role,
    roleRaw,
    resolution: "unresolved",
    permissions: [],
    isPrimitive: false,
  };
}

// ---------------------------------------------------------------------------
// Matrix
// ---------------------------------------------------------------------------

interface RoleAggregate {
  role: string;
  roleRaw: string;
  memberCount: number;
  memberKinds: Set<MemberKind>;
  conditioned: boolean;
  unconditioned: boolean;
  condition: Binding["condition"];
}

function aggregateRoles(policy: PolicyDocument): Map<string, RoleAggregate> {
  const map = new Map<string, RoleAggregate>();
  for (const binding of policy.bindings) {
    const key = binding.role;
    let agg = map.get(key);
    if (!agg) {
      agg = {
        role: binding.role,
        roleRaw: binding.roleRaw,
        memberCount: 0,
        memberKinds: new Set<MemberKind>(),
        conditioned: false,
        unconditioned: false,
        condition: null,
      };
      map.set(key, agg);
    }
    agg.memberCount += binding.members.length;
    for (const m of binding.members) {
      agg.memberKinds.add(m.kind);
    }
    if (binding.condition && !binding.condition.isEmpty) {
      agg.conditioned = true;
      if (agg.condition === null) agg.condition = binding.condition;
    } else {
      agg.unconditioned = true;
    }
  }
  return map;
}

export interface MatrixComputation {
  rows: MatrixRow[];
  truncated: boolean;
}

export function computeMatrix(
  policy: PolicyDocument,
  roleIndex: Map<string, CustomRoleDefinition>,
): MatrixComputation {
  const aggregates = aggregateRoles(policy);
  const rows: MatrixRow[] = [];
  let truncated = false;

  const sorted = [...aggregates.values()].sort((a, b) =>
    a.role.localeCompare(b.role),
  );

  for (const agg of sorted) {
    if (rows.length >= LIMITS.maxMatrixRows) {
      truncated = true;
      break;
    }
    const resolved = resolveRole(agg.role, agg.roleRaw, roleIndex);
    const permissionsAll = resolved.permissions;
    const capped = permissionsAll.slice(0, LIMITS.maxPermissionsPerRow);
    const permissionsTruncated =
      permissionsAll.length > LIMITS.maxPermissionsPerRow;
    const condition =
      agg.conditioned && !agg.unconditioned ? agg.condition : null;
    rows.push({
      role: agg.role,
      roleRaw: agg.roleRaw,
      resolution: resolved.resolution,
      memberCount: agg.memberCount,
      memberKinds: [...agg.memberKinds],
      condition,
      permissions: capped,
      permissionsTruncated,
    });
  }

  return { rows, truncated };
}

// ---------------------------------------------------------------------------
// Public exposure
// ---------------------------------------------------------------------------

export function computePublicExposure(
  policy: PolicyDocument,
): PublicExposureRow[] {
  const map = new Map<string, PublicExposureRow>();
  for (const binding of policy.bindings) {
  const publics = [
      ...new Set(binding.members.filter((m) => m.isPublic).map((m) => m.raw)),
    ];
    if (publics.length === 0) continue;
    const key = binding.role;
    const existing = map.get(key);
    if (existing) {
      for (const p of publics) {
        if (!existing.publicPrincipals.includes(p)) {
          existing.publicPrincipals.push(p);
        }
      }
      if (existing.condition === null && binding.condition) {
        existing.condition = binding.condition;
      }
    } else {
      map.set(key, {
        roleRaw: binding.roleRaw,
        publicPrincipals: publics,
        condition: binding.condition,
        isPrimitive: isPrimitiveRole(binding.role),
      });
    }
  }
  return [...map.values()].sort((a, b) =>
    a.roleRaw.localeCompare(b.roleRaw),
  );
}

// ---------------------------------------------------------------------------
// Risky permissions
// ---------------------------------------------------------------------------

function classifyPermission(
  permission: string,
  role: string,
  viaPrimitive: boolean,
): RiskyPermissionFinding[] {
  const findings: RiskyPermissionFinding[] = [];
  const lower = permission.toLowerCase();
  for (const pattern of RISKY_PATTERNS) {
    if (pattern.pattern.test(lower)) {
      findings.push({
        role,
        permission: lower,
        category: pattern.category,
        viaPrimitiveRole: viaPrimitive,
      });
    }
  }
  return findings;
}

export function computeRiskyPermissions(
  customRoles: readonly CustomRoleDefinition[],
  policy: PolicyDocument | null,
): RiskyPermissionFinding[] {
  const findings: RiskyPermissionFinding[] = [];

  for (const role of customRoles) {
    for (const permission of role.includedPermissions) {
      findings.push(
        ...classifyPermission(permission, role.shortName, false),
      );
    }
  }

  if (policy) {
    for (const binding of policy.bindings) {
      if (!isPrimitiveRole(binding.role)) continue;
      findings.push({
        role: binding.role,
        permission: "(primitive role)",
        category: "Broad primitive role",
        viaPrimitiveRole: true,
      });
    }
  }

  const deduped = new Map<string, RiskyPermissionFinding>();
  for (const f of findings) {
    const key = `${f.role}\u0000${f.permission}\u0000${f.category}`;
    if (!deduped.has(key)) deduped.set(key, f);
  }

  return [...deduped.values()].sort((a, b) => {
    const byRole = a.role.localeCompare(b.role);
    if (byRole !== 0) return byRole;
    const byCat = a.category.localeCompare(b.category);
    if (byCat !== 0) return byCat;
    return a.permission.localeCompare(b.permission);
  });
}

// ---------------------------------------------------------------------------
// Custom-role catalog
// ---------------------------------------------------------------------------

export function computeCustomRoleRows(
  customRoles: readonly CustomRoleDefinition[],
): CustomRoleRow[] {
  return customRoles.map((role) => {
    const truncated = role.includedPermissions.length > LIMITS.maxPermissionsPerRow;
    return {
      role: role.shortName,
      name: role.name,
      title: role.title,
      stage: role.stage,
      permissionCount: role.includedPermissions.length,
      truncated,
      deleted: role.deleted,
    };
  });
}

// ---------------------------------------------------------------------------
// Probe
// ---------------------------------------------------------------------------

export function probeMember(
  input: string,
  policy: PolicyDocument,
  roleIndex: Map<string, CustomRoleDefinition>,
): ProbeResult {
  const principal = normalizePrincipal(input);
  const index = buildMemberIndex(policy);
  const matches = index.get(principal.normalized) ?? [];

  let decision: ProbeDecision;
  if (principal.kind === "unknown") {
    decision = "invalid-member";
  } else if (matches.length === 0) {
    decision = "no-roles";
  } else {
    decision = "has-roles";
  }

  const rolesSeen = new Map<string, ResolvedRole>();
  let conditioned = false;
  for (const binding of matches) {
    if (binding.condition && !binding.condition.isEmpty) {
      conditioned = true;
    }
    if (!rolesSeen.has(binding.role)) {
      rolesSeen.set(
        binding.role,
        resolveRole(binding.role, binding.roleRaw, roleIndex),
      );
    }
  }

  const roles = [...rolesSeen.values()].sort((a, b) =>
    a.role.localeCompare(b.role),
  );

  const permissionSet = new Set<string>();
  for (const role of roles) {
    for (const p of role.permissions) permissionSet.add(p);
  }
  const permissions = [...permissionSet].sort();

  return {
    input,
    normalized: principal.normalized,
    principal,
    decision,
    roles,
    permissions,
    conditioned,
  };
}

// ---------------------------------------------------------------------------
// Full report
// ---------------------------------------------------------------------------

export function buildAuditReport(
  policy: PolicyDocument | null,
  customRoles: readonly CustomRoleDefinition[],
): AuditReport {
  const roleIndex = buildRoleIndex(customRoles);

  const matrix = policy
    ? computeMatrix(policy, roleIndex)
    : { rows: [] as MatrixRow[], truncated: false };

  const publicExposure = policy ? computePublicExposure(policy) : [];
  const risky = computeRiskyPermissions(customRoles, policy);
  const customRoleRows = computeCustomRoleRows(customRoles);

  let memberCount = 0;
  let distinctRoles = 0;
  if (policy) {
    const roles = new Set<string>();
    for (const binding of policy.bindings) {
      memberCount += binding.members.length;
      roles.add(binding.role);
    }
    distinctRoles = roles.size;
  }

  return {
    policy,
    customRoles: [...customRoles],
    matrix: matrix.rows,
    matrixTruncated: matrix.truncated,
    publicExposure,
    risky,
    customRoleRows,
    stats: {
      bindingCount: policy ? policy.bindings.length : 0,
      memberCount,
      distinctRoles,
      customRoleCount: customRoles.length,
    },
  };
}

// Re-exported for tests that need the exact Principal shape.
export type { Principal };