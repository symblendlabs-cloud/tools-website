// src/tools/gcp-iam-policy-auditor-browser/parse.ts

import {
  CUSTOM_ROLE_MARKER,
  LIMITS,
  PRINCIPAL_PREFIXES,
  PUBLIC_PRINCIPALS,
  STAGES,
} from "./schema";
import type {
  Binding,
  ConditionSummary,
  CustomRoleDefinition,
  MemberKind,
  PolicyDocument,
  Principal,
} from "./types";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class GcpIamParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GcpIamParseError";
  }
}

// ---------------------------------------------------------------------------
// Text -> JSON
// ---------------------------------------------------------------------------

export function parseJsonText(text: string): unknown {
  if (text.length === 0) {
    throw new GcpIamParseError("Input is empty.");
  }
  if (text.length > LIMITS.maxInputChars) {
    throw new GcpIamParseError(
      `Input exceeds ${LIMITS.maxInputChars.toLocaleString()} characters.`,
    );
  }
  const stripped = text.replace(/^\uFEFF/, "").trim();
  if (stripped.length === 0) {
    throw new GcpIamParseError("Input is empty.");
  }
  try {
    return JSON.parse(stripped);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new GcpIamParseError(`Invalid JSON: ${detail}`);
  }
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(
  obj: Record<string, unknown>,
  key: string,
): string | null {
  const found = Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
  if (found === undefined) return null;
  const raw = obj[found];
  if (typeof raw !== "string") return null;
  return raw;
}

function readArray(
  obj: Record<string, unknown>,
  key: string,
): unknown[] | null {
  const found = Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
  if (found === undefined) return null;
  const raw = obj[found];
  return Array.isArray(raw) ? raw : null;
}

function readBool(
  obj: Record<string, unknown>,
  key: string,
): boolean | null {
  const found = Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
  if (found === undefined) return null;
  const raw = obj[found];
  return typeof raw === "boolean" ? raw : null;
}

function readNumber(
  obj: Record<string, unknown>,
  key: string,
): number | null {
  const found = Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
  if (found === undefined) return null;
  const raw = obj[found];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

// ---------------------------------------------------------------------------
// Principal parsing
// ---------------------------------------------------------------------------

export function normalizePrincipal(raw: string): Principal {
  const trimmed = raw.trim();
  const normalized = trimmed.toLowerCase();

  if (PUBLIC_PRINCIPALS.includes(normalized)) {
    const kind: MemberKind =
      normalized === "allusers" ? "allUsers" : "allAuthenticatedUsers";
    return {
      raw: trimmed,
      normalized,
      kind,
      identifier: null,
      isPublic: true,
    };
  }

  const colon = normalized.indexOf(":");
  if (colon > 0) {
    const prefix = normalized.slice(0, colon + 1);
    if (PRINCIPAL_PREFIXES.includes(prefix)) {
      const identifier = trimmed.slice(colon + 1);
      const kind: MemberKind =
        prefix === "user:"
          ? "user"
          : prefix === "serviceaccount:"
            ? "serviceAccount"
            : prefix === "group:"
              ? "group"
              : "domain";
      return {
        raw: trimmed,
        normalized,
        kind,
        identifier: identifier.length > 0 ? identifier : null,
        isPublic: false,
      };
    }
  }

  return {
    raw: trimmed,
    normalized,
    kind: "unknown",
    identifier: null,
    isPublic: false,
  };
}

// ---------------------------------------------------------------------------
// Condition parsing
// ---------------------------------------------------------------------------

export function parseCondition(value: unknown): ConditionSummary | null {
  if (!isPlainObject(value)) return null;
  const title = readString(value, "title");
  const expression = readString(value, "expression");
  if (title === null && expression === null) {
    return { title: null, expression: null, isEmpty: true };
  }
  const truncated =
    expression !== null && expression.length > LIMITS.maxConditionLength
      ? `${expression.slice(0, LIMITS.maxConditionLength - 1)}\u2026`
      : expression;
  return {
    title,
    expression: truncated,
    isEmpty: false,
  };
}

// ---------------------------------------------------------------------------
// Role name normalization
// ---------------------------------------------------------------------------

export interface NormalizedRoleName {
  /** Short display form. */
  role: string;
  /** Verbatim input. */
  raw: string;
  /** True when input carried a `/roles/` path segment. */
  isFullPath: boolean;
}

export function normalizeRoleName(raw: string): NormalizedRoleName {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  const markerIndex = lower.indexOf(CUSTOM_ROLE_MARKER);
  if (markerIndex >= 0) {
    const after = trimmed.slice(markerIndex + CUSTOM_ROLE_MARKER.length);
    return {
      role: `roles/${after}`,
      raw: trimmed,
      isFullPath: true,
    };
  }
  return {
    role: trimmed,
    raw: trimmed,
    isFullPath: false,
  };
}

// ---------------------------------------------------------------------------
// Policy document parsing
// ---------------------------------------------------------------------------

export function parsePolicyDocument(text: string): PolicyDocument {
  const root = parseJsonText(text);
  if (!isPlainObject(root)) {
    throw new GcpIamParseError("Policy document must be a JSON object.");
  }

  const bindingsRaw = readArray(root, "bindings");
  if (bindingsRaw === null) {
    throw new GcpIamParseError(
      'Policy document is missing a "bindings" array.',
    );
  }
  if (bindingsRaw.length > LIMITS.maxBindings) {
    throw new GcpIamParseError(
      `Policy has ${bindingsRaw.length.toLocaleString()} bindings; limit is ${LIMITS.maxBindings.toLocaleString()}.`,
    );
  }

  const etag = readString(root, "etag");
  const version = readNumber(root, "version");

  const bindings: Binding[] = [];
  for (let i = 0; i < bindingsRaw.length; i += 1) {
    const entry = bindingsRaw[i];
    if (!isPlainObject(entry)) {
      throw new GcpIamParseError(
        `Binding at index ${i} is not a JSON object.`,
      );
    }
    const roleRaw = readString(entry, "role");
    if (roleRaw === null || roleRaw.trim().length === 0) {
      throw new GcpIamParseError(
        `Binding at index ${i} is missing a non-empty "role".`,
      );
    }

    const membersRaw = readArray(entry, "members") ?? [];
    if (membersRaw.length > LIMITS.maxMembersPerBinding) {
      throw new GcpIamParseError(
        `Binding at index ${i} has ${membersRaw.length.toLocaleString()} members; limit is ${LIMITS.maxMembersPerBinding.toLocaleString()}.`,
      );
    }

    const members: Principal[] = [];
    for (const m of membersRaw) {
      if (typeof m !== "string") continue;
      const trimmed = m.trim();
      if (trimmed.length === 0) continue;
      members.push(normalizePrincipal(trimmed));
    }

    const condition = parseCondition(entry.condition);
    const normalized = normalizeRoleName(roleRaw);

    bindings.push({
      role: normalized.role,
      roleRaw: normalized.raw,
      roleIsFullPath: normalized.isFullPath,
      members,
      condition,
      index: i,
    });
  }

  return { bindings, etag, version };
}

// ---------------------------------------------------------------------------
// Custom role parsing
// ---------------------------------------------------------------------------

export function parseCustomRole(input: unknown, index = 0): CustomRoleDefinition {
  if (!isPlainObject(input)) {
    throw new GcpIamParseError(
      `Custom role at index ${index} is not a JSON object.`,
    );
  }
  const nameRaw = readString(input, "name");
  if (nameRaw === null || nameRaw.trim().length === 0) {
    throw new GcpIamParseError(
      `Custom role at index ${index} is missing a non-empty "name".`,
    );
  }
  const title = readString(input, "title");
  const stage = readString(input, "stage");
  const deleted = readBool(input, "deleted") ?? false;

  const permsRaw = readArray(input, "includedPermissions") ?? [];
  if (permsRaw.length > LIMITS.maxIncludedPermissions) {
    throw new GcpIamParseError(
      `Custom role "${nameRaw}" has ${permsRaw.length.toLocaleString()} permissions; limit is ${LIMITS.maxIncludedPermissions.toLocaleString()}.`,
    );
  }

  const seen = new Set<string>();
  const included: string[] = [];
  for (const p of permsRaw) {
    if (typeof p !== "string") continue;
    const trimmed = p.trim();
    if (trimmed.length === 0) continue;
    const lower = trimmed.toLowerCase();
    const bounded =
      lower.length > LIMITS.maxPermissionLength
        ? lower.slice(0, LIMITS.maxPermissionLength)
        : lower;
    if (seen.has(bounded)) continue;
    seen.add(bounded);
    included.push(bounded);
  }

  const normalized = normalizeRoleName(nameRaw);
  const stageNormalized =
    stage !== null && STAGES.includes(stage.toUpperCase())
      ? stage.toUpperCase()
      : stage;

  return {
    name: nameRaw,
    shortName: normalized.role,
    title,
    stage: stageNormalized,
    includedPermissions: included,
    deleted,
    permissionCountRaw: permsRaw.length,
  };
}

export function parseCustomRolesText(text: string): CustomRoleDefinition[] {
  const root = parseJsonText(text);
  const list = Array.isArray(root) ? root : [root];
  const out: CustomRoleDefinition[] = [];
  for (let i = 0; i < list.length; i += 1) {
    out.push(parseCustomRole(list[i], i));
  }
  return out;
}