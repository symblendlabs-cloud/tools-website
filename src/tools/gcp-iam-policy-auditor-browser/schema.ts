// src/tools/gcp-iam-policy-auditor-browser/schema.ts

import type { MemberKind } from "./types";

export const LIMITS = Object.freeze({
  /** Max accepted input size in bytes. */
  maxFileBytes: 5 * 1024 * 1024,
  /** Max characters accepted per textarea. */
  maxInputChars: 2_000_000,
  /** Max bindings accepted from a policy document. */
  maxBindings: 10_000,
  /** Max members accepted per binding. */
  maxMembersPerBinding: 5_000,
  /** Max includedPermissions accepted per custom role. */
  maxIncludedPermissions: 20_000,
  /** Max characters retained per permission string. */
  maxPermissionLength: 512,
  /** Max matrix rows emitted before summarizing the remainder. */
  maxMatrixRows: 1_000,
  /** Max permission strings emitted per matrix row. */
  maxPermissionsPerRow: 200,
  /** Max distinct roles tracked by the role index. */
  maxDistinctRoles: 5_000,
  /** Max characters retained for a condition expression summary. */
  maxConditionLength: 240,
});

/** Recognized member prefixes, matched case-insensitively. */
export const PRINCIPAL_PREFIXES: readonly string[] = Object.freeze([
  "user:",
  "serviceaccount:",
  "group:",
  "domain:",
]);

/** Public principals treated as exposed. */
export const PUBLIC_PRINCIPALS: readonly string[] = Object.freeze([
  "allusers",
  "allauthenticatedusers",
]);

/** GCP primitive roles flagged as broad. */
export const PRIMITIVE_ROLES: readonly string[] = Object.freeze([
  "roles/owner",
  "roles/editor",
  "roles/viewer",
]);

/** Lifecycle stages recognized in custom role definitions. */
export const STAGES: readonly string[] = Object.freeze([
  "ALPHA",
  "BETA",
  "GA",
  "DEPRECATED",
  "DISABLED",
  "EAP",
]);

/** Human labels for member kinds. */
export const MEMBER_KIND_LABELS: Readonly<Record<MemberKind, string>> =
  Object.freeze({
    user: "User",
    serviceAccount: "Service account",
    group: "Group",
    domain: "Domain",
    allUsers: "All users (public)",
    allAuthenticatedUsers: "All authenticated (public)",
    unknown: "Unknown",
  });

/** A risky-permission pattern with a stable category label. */
export interface RiskyPattern {
  /** Stable id for tests. */
  id: string;
  /** Category label shown in the report. */
  category: string;
  /** Regex tested against lowercased permission strings. */
  pattern: RegExp;
}

/**
 * Advisory list of high-risk GCP permission shapes.
 * This is a heuristic, not an authoritative deny list.
 */
export const RISKY_PATTERNS: readonly RiskyPattern[] = Object.freeze([
  Object.freeze({
    id: "set-iam-policy",
    category: "IAM policy mutation",
    pattern: /\.setiampolicy$/,
  }),
  Object.freeze({
    id: "get-iam-policy",
    category: "IAM policy read",
    pattern: /\.getiampolicy$/,
  }),
  Object.freeze({
    id: "act-as",
    category: "Service account impersonation",
    pattern: /^iam\.serviceaccounts\.actas$/,
  }),
  Object.freeze({
    id: "service-account-keys",
    category: "Service account key material",
    pattern: /^iam\.serviceaccounts\.keys\./,
  }),
  Object.freeze({
    id: "project-iam-mutation",
    category: "Project IAM mutation",
    pattern: /^resourcemanager\.projects\.(setiampolicy|setiampolicywithconditions)$/,
  }),
  Object.freeze({
    id: "metadata-write",
    category: "Instance metadata write",
    pattern: /^compute\.instances\.(setmetadata|setcommoninstancemetadata)$/,
  }),
  Object.freeze({
    id: "storage-destructive",
    category: "Storage destructive",
    pattern: /^storage\.(buckets|objects)\.delete$/,
  }),
  Object.freeze({
    id: "kms-destructive",
    category: "KMS destructive",
    pattern: /^cloudkms\.cryptokeys\.(destroy|setiampolicy)$/,
  }),
  Object.freeze({
    id: "generic-delete",
    category: "Generic delete",
    pattern: /\.delete$/,
  }),
  Object.freeze({
    id: "generic-create",
    category: "Generic create",
    pattern: /\.create$/,
  }),
  Object.freeze({
    id: "network-mutation",
    category: "Network firewall mutation",
    pattern: /^compute\.firewalls\.(create|delete|update|patch)$/,
  }),
]);

/** Role name forms that are always considered unresolved when no custom role matches. */
export const BUILTIN_ROLE_PREFIX = "roles/";
export const CUSTOM_ROLE_MARKER = "/roles/";

/** MIME types for exports. */
export const MIME = Object.freeze({
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
});