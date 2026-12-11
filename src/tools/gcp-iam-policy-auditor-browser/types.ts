// src/tools/gcp-iam-policy-auditor-browser/types.ts

/** Principal kind parsed from a GCP IAM member string. */
export type MemberKind =
  | "user"
  | "serviceAccount"
  | "group"
  | "domain"
  | "allUsers"
  | "allAuthenticatedUsers"
  | "unknown";

/** A parsed member entry. */
export interface Principal {
  /** Raw string exactly as authored (trimmed). */
  raw: string;
  /** Lowercased form used for matching. */
  normalized: string;
  /** Parsed kind. */
  kind: MemberKind;
  /** Identifier after the prefix (email, domain, etc.), or null for public. */
  identifier: string | null;
  /** True when the member is allUsers or allAuthenticatedUsers. */
  isPublic: boolean;
}

/** Human-readable summary of an IAM condition. */
export interface ConditionSummary {
  /** Title when provided. */
  title: string | null;
  /** Expression text, truncated for display. */
  expression: string | null;
  /** True when the condition object had no usable fields. */
  isEmpty: boolean;
}

/** A single role binding in a policy document. */
export interface Binding {
  /** Role name normalized to short `roles/<x>` form for display. */
  role: string;
  /** Role name verbatim as authored. */
  roleRaw: string;
  /** True when the role name is a full `projects/P/roles/<x>` path. */
  roleIsFullPath: boolean;
  /** Parsed principals, in input order. */
  members: Principal[];
  /** Condition summary, or null when no condition was present. */
  condition: ConditionSummary | null;
  /** Index of the binding in the original document (for stable ordering). */
  index: number;
}

/** Parsed policy document. */
export interface PolicyDocument {
  /** All bindings, in input order. */
  bindings: Binding[];
  /** Etag, treated as opaque. */
  etag: string | null;
  /** Policy version when numeric. */
  version: number | null;
}

/** A parsed custom role definition. */
export interface CustomRoleDefinition {
  /** Full role name as authored. */
  name: string;
  /** Short `roles/<x>` form when derivable, else the raw name. */
  shortName: string;
  /** Title when provided. */
  title: string | null;
  /** Lifecycle stage when provided. */
  stage: string | null;
  /** Included permissions, lowercased, deduplicated. */
  includedPermissions: string[];
  /** True when the definition was marked deleted. */
  deleted: boolean;
  /** Number of raw permission entries seen before deduplication. */
  permissionCountRaw: number;
}

/** How a role's permissions were resolved for the matrix. */
export type RoleResolution = "resolved" | "primitive" | "unresolved";

/** Role entry used by the matrix and probe. */
export interface ResolvedRole {
  /** Normalized role name (short form preferred). */
  role: string;
  /** Verbatim role string from the binding. */
  roleRaw: string;
  /** Resolution status. */
  resolution: RoleResolution;
  /** Permissions when resolved from a custom role; empty otherwise. */
  permissions: string[];
  /** True when the role is a GCP primitive role. */
  isPrimitive: boolean;
}

/** Row of the effective-permission matrix. */
export interface MatrixRow {
  /** Role display name. */
  role: string;
  /** Verbatim role string. */
  roleRaw: string;
  /** Resolution status. */
  resolution: RoleResolution;
  /** Member count for this role. */
  memberCount: number;
  /** Distinct member kinds present. */
  memberKinds: MemberKind[];
  /** Condition summary when every binding for this role carried one; else null. */
  condition: ConditionSummary | null;
  /** Resolved permissions (lowercased), sorted, capped. */
  permissions: string[];
  /** True when permissions were capped. */
  permissionsTruncated: boolean;
}

/** Public-exposure finding. */
export interface PublicExposureRow {
  /** Verbatim role string. */
  roleRaw: string;
  /** Public principals granted this role. */
  publicPrincipals: string[];
  /** Condition summary when present. */
  condition: ConditionSummary | null;
  /** True when the role is a GCP primitive role. */
  isPrimitive: boolean;
}

/** A single risky-permission finding. */
export interface RiskyPermissionFinding {
  /** Role the permission was found on. */
  role: string;
  /** Permission string. */
  permission: string;
  /** Category label from the risky pattern table. */
  category: string;
  /** Broad primitive-role warning flag. */
  viaPrimitiveRole: boolean;
}

/** Final decision for a probed member. */
export type ProbeDecision = "has-roles" | "no-roles" | "invalid-member";

/** Result of probing a single member string. */
export interface ProbeResult {
  /** Verbatim input. */
  input: string;
  /** Normalized form. */
  normalized: string;
  /** Parsed principal. */
  principal: Principal;
  /** Final decision. */
  decision: ProbeDecision;
  /** Roles granted to the member with resolution status. */
  roles: ResolvedRole[];
  /** De-duplicated union of permissions across resolved roles, sorted. */
  permissions: string[];
  /** True when any granting binding carried a condition. */
  conditioned: boolean;
}

/** Row in the custom-role catalog table. */
export interface CustomRoleRow {
  /** Short role name. */
  role: string;
  /** Full role name. */
  name: string;
  /** Title when provided. */
  title: string | null;
  /** Stage when provided. */
  stage: string | null;
  /** Permission count after dedup. */
  permissionCount: number;
  /** True when permissions were capped for display. */
  truncated: boolean;
  /** True when the role was flagged deleted. */
  deleted: boolean;
}

/** Full audit report produced from one parse pass. */
export interface AuditReport {
  /** Policy document when present, else null. */
  policy: PolicyDocument | null;
  /** Custom roles, in input order. */
  customRoles: CustomRoleDefinition[];
  /** Matrix rows, sorted by role. */
  matrix: MatrixRow[];
  /** True when matrix rows were capped. */
  matrixTruncated: boolean;
  /** Public-exposure rows. */
  publicExposure: PublicExposureRow[];
  /** Risky-permission findings, sorted. */
  risky: RiskyPermissionFinding[];
  /** Custom-role catalog rows. */
  customRoleRows: CustomRoleRow[];
  /** Per-input-file summary counts. */
  stats: {
    bindingCount: number;
    memberCount: number;
    distinctRoles: number;
    customRoleCount: number;
  };
}