// src/tools/azure-rbac-role-permission-matrix/types.ts

/** Which source array a permission string originated from. */
export type PermissionSource =
  | "actions"
  | "notActions"
  | "dataActions"
  | "notDataActions";

/** A single permission rule as authored in the role definition. */
export interface PermissionRule {
  /** Raw string exactly as authored (trimmed). */
  raw: string;
  /** Lowercased normalized form used for matching. */
  normalized: string;
  /** Source array. */
  source: PermissionSource;
  /** True when the rule uses any wildcard segment. */
  isWildcard: boolean;
}

/** Normalized, non-wildcard permission placeholder used for matrix rows. */
export interface EffectivePermission {
  /** Normalized permission string (lowercase). */
  permission: string;
  /** Decision for this concrete permission. */
  decision: "allowed" | "denied";
  /** Grant source that won, or null when denied by exclusion. */
  grantedBy: PermissionSource | null;
  /** Exclusion source that overrode the grant, if any. */
  deniedBy: PermissionSource | null;
}

export type ProbeDecision = "allowed" | "denied" | "not-covered";

export interface ProbeResult {
  /** The probe permission as entered. */
  input: string;
  /** Normalized probe permission. */
  normalized: string;
  /** Final decision. */
  decision: ProbeDecision;
  /** Winning grant rule (raw), if granted. */
  grantedBy: PermissionRule | null;
  /** Winning exclusion rule (raw), if denied. */
  deniedBy: PermissionRule | null;
  /** All matching grant rules (raw), most-specific first. */
  matchedGrants: PermissionRule[];
  /** All matching exclusion rules (raw), most-specific first. */
  matchedExclusions: PermissionRule[];
}

/** A parsed and validated role definition. */
export interface RoleDefinition {
  /** Display name. */
  name: string;
  /** Role definition GUID, when present. */
  id: string | null;
  /** Whether the role is custom. */
  isCustom: boolean;
  /** Free-text description. */
  description: string;
  /** Assignable scopes, verbatim. */
  assignableScopes: string[];
  /** Rules grouped by source array. */
  rules: Record<PermissionSource, PermissionRule[]>;
}

/** Matrix summary computed from a role definition. */
export interface MatrixResult {
  /** Concrete (non-wildcard) effective permissions, sorted. */
  effective: EffectivePermission[];
  /** Wildcard rules that could not be fully expanded within the cap. */
  truncatedWildcards: PermissionRule[];
  /** Number of concrete permissions expanded before truncation. */
  expandedCount: number;
}