// src/tools/azure-rbac-role-permission-matrix/matrix.ts

import { LIMITS, SOURCE_KEYS } from "./schema";
import { isWildcardPermission } from "./parse";
import type {
  EffectivePermission,
  MatrixResult,
  PermissionRule,
  PermissionSource,
  ProbeResult,
  RoleDefinition,
} from "./types";

// ---------------------------------------------------------------------------
// Wildcard matching
// ---------------------------------------------------------------------------

/** Segment-wise wildcard match. `*` matches exactly one segment. */
function segmentsMatch(pattern: string, value: string): boolean {
  const p = pattern.split("/");
  const v = value.split("/");
  if (p.length !== v.length) return false;
  for (let i = 0; i < p.length; i += 1) {
    if (p[i] === "*") continue;
    if (p[i] !== v[i]) return false;
  }
  return true;
}

/** True when a rule (possibly wildcard) covers a concrete permission. */
export function ruleCovers(rule: PermissionRule, permission: string): boolean {
  if (!rule.isWildcard) return rule.normalized === permission;
  return segmentsMatch(rule.normalized, permission);
}

/** Specificity score: non-wildcard segments, higher = more specific. */
function specificity(rule: PermissionRule): number {
  const parts = rule.normalized.split("/");
  let score = 0;
  for (const part of parts) {
    if (part !== "*") score += 1;
  }
  return score;
}

function mostSpecific(rules: PermissionRule[]): PermissionRule | null {
  if (rules.length === 0) return null;
  return rules.reduce((best, cur) =>
    specificity(cur) > specificity(best) ? cur : best,
  );
}

// ---------------------------------------------------------------------------
// Effective set
// ---------------------------------------------------------------------------

const GRANT_SOURCES: readonly PermissionSource[] = ["actions", "dataActions"];
const DENY_SOURCES: readonly PermissionSource[] = [
  "notActions",
  "notDataActions",
];

/**
 * Expand wildcard rules only to the extent of concrete sibling permissions we
 * actually know about (wildcards cannot enumerate an infinite namespace and
 * browser-only mode forbids fetching the Azure permission catalog).
 */
function knownConcrete(role: RoleDefinition): string[] {
  const out = new Set<string>();
  for (const source of SOURCE_KEYS) {
    for (const rule of role.rules[source]) {
      if (!rule.isWildcard) out.add(rule.normalized);
    }
  }
  return [...out].sort();
}

export function computeMatrix(role: RoleDefinition): MatrixResult {
  const concrete = knownConcrete(role);

  const effective: EffectivePermission[] = [];
  const truncated: PermissionRule[] = [];
  let expandedCount = 0;

  const grantRules: PermissionRule[] = [];
  for (const source of GRANT_SOURCES) grantRules.push(...role.rules[source]);
  const denyRules: PermissionRule[] = [];
  for (const source of DENY_SOURCES) denyRules.push(...role.rules[source]);

  for (const permission of concrete) {
    if (expandedCount >= LIMITS.maxExpandedPermissions) break;

    const grants = grantRules.filter((r) => ruleCovers(r, permission));
    const denies = denyRules.filter((r) => ruleCovers(r, permission));

    // A concrete permission is allowed when some grant covers it; an exclusion
    // matching it flips the decision regardless of specificity (Azure semantics).
    const granted = grants.length > 0;
    const denied = denies.length > 0;

    const winner = mostSpecific(grants);
    const blocker = mostSpecific(denies);

    let decision: "allowed" | "denied";
    if (denied) {
      decision = "denied";
    } else if (granted) {
      decision = "allowed";
    } else {
      continue;
    }

    effective.push({
      permission,
      decision,
      grantedBy: denied ? null : (winner?.source ?? null),
      deniedBy: blocker?.source ?? null,
    });
    expandedCount += 1;
  }

  // Any wildcard rule on a grant array whose expansion was truncated is
  // reported so the UI can warn the user.
  if (expandedCount >= LIMITS.maxExpandedPermissions) {
    for (const source of GRANT_SOURCES) {
      for (const rule of role.rules[source]) {
        if (rule.isWildcard) truncated.push(rule);
      }
    }
  }

  const truncatedUnique: PermissionRule[] = [];
  const seen = new Set<string>();
  for (const rule of truncated) {
    const key = `${rule.source}\u0000${rule.normalized}`;
    if (seen.has(key)) continue;
    seen.add(key);
    truncatedUnique.push(rule);
  }

  return { effective, truncatedWildcards: truncatedUnique, expandedCount };
}

// ---------------------------------------------------------------------------
// Probe
// ---------------------------------------------------------------------------

export function probePermission(
  role: RoleDefinition,
  input: string,
): ProbeResult {
  const normalized = input.trim().toLowerCase().replace(/\s+/g, " ").replace(/\/+$/, "");

  const grantRules: PermissionRule[] = [];
  for (const source of GRANT_SOURCES) grantRules.push(...role.rules[source]);
  const denyRules: PermissionRule[] = [];
  for (const source of DENY_SOURCES) denyRules.push(...role.rules[source]);

  const matchedGrants = grantRules
    .filter((r) => ruleCovers(r, normalized))
    .sort((a, b) => specificity(b) - specificity(a));
  const matchedExclusions = denyRules
    .filter((r) => ruleCovers(r, normalized))
    .sort((a, b) => specificity(b) - specificity(a));

  const topGrant: PermissionRule | null = matchedGrants[0] ?? null;
  const topExclusion: PermissionRule | null = matchedExclusions[0] ?? null;

  if (topExclusion) {
    return {
      input,
      normalized,
      decision: "denied",
      grantedBy: topGrant,
      deniedBy: topExclusion,
      matchedGrants,
      matchedExclusions,
    };
  }
  if (topGrant) {
    return {
      input,
      normalized,
      decision: "allowed",
      grantedBy: topGrant,
      deniedBy: null,
      matchedGrants,
      matchedExclusions,
    };
  }
  return {
    input,
    normalized,
    decision: "not-covered",
    grantedBy: null,
    deniedBy: null,
    matchedGrants,
    matchedExclusions,
  };
}

/** Re-export for consumers that only need the wildcard check. */
export { isWildcardPermission };