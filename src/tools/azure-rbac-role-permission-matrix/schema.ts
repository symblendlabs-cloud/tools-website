// src/tools/azure-rbac-role-permission-matrix/schema.ts

import type { PermissionSource } from "./types";

export const LIMITS = Object.freeze({
  /** Max accepted input size in bytes (matches reference tool). */
  maxFileBytes: 5 * 1024 * 1024,
  /** Max characters accepted in the paste textarea. */
  maxInputChars: 2_000_000,
  /** Max permission strings per source array. */
  maxRulesPerArray: 20_000,
  /** Max concrete permissions emitted into the matrix before summarizing. */
  maxExpandedPermissions: 500,
  /** Max characters retained per permission string (defensive). */
  maxPermissionLength: 512,
  /** Max assignable scope strings retained. */
  maxAssignableScopes: 100,
});

export const SOURCE_KEYS: readonly PermissionSource[] = Object.freeze([
  "actions",
  "notActions",
  "dataActions",
  "notDataActions",
]);

/** Canonical Azure key -> normalized source. Matching is case-insensitive. */
export const KEY_ALIASES: Readonly<Record<string, PermissionSource>> =
  Object.freeze({
    actions: "actions",
    notactions: "notActions",
    dataactions: "dataActions",
    notdataactions: "notDataActions",
  });

/** Human labels for matrix output. */
export const SOURCE_LABELS: Readonly<Record<PermissionSource, string>> =
  Object.freeze({
    actions: "Actions",
    notActions: "NotActions",
    dataActions: "DataActions",
    notDataActions: "NotDataActions",
  });