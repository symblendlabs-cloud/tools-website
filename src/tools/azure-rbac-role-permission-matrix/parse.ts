// src/tools/azure-rbac-role-permission-matrix/parse.ts

import { KEY_ALIASES, LIMITS, SOURCE_KEYS } from "./schema";
import type { PermissionRule, PermissionSource, RoleDefinition } from "./types";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class RoleParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoleParseError";
  }
}

// ---------------------------------------------------------------------------
// Text -> JSON
// ---------------------------------------------------------------------------

export function parseJsonText(text: string): unknown {
  if (text.length === 0) {
    throw new RoleParseError("Input is empty.");
  }
  if (text.length > LIMITS.maxInputChars) {
    throw new RoleParseError(
      `Input exceeds ${LIMITS.maxInputChars.toLocaleString()} characters.`,
    );
  }
  const stripped = text.replace(/^\uFEFF/, "").trim();
  if (stripped.length === 0) {
    throw new RoleParseError("Input is empty.");
  }
  try {
    return JSON.parse(stripped);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new RoleParseError(`Invalid JSON: ${detail}`);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function lookupKey(
  record: Record<string, unknown>,
  ...aliases: string[]
): unknown {
  const wanted = new Set(aliases.map((a) => a.toLowerCase()));
  for (const key of Object.keys(record)) {
    if (wanted.has(key.toLowerCase())) {
      return record[key];
    }
  }
  return undefined;
}

function asStringArray(
  value: unknown,
  label: string,
  max: number,
): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new RoleParseError(`Expected "${label}" to be an array of strings.`);
  }
  if (value.length > max) {
    throw new RoleParseError(
      `"${label}" exceeds ${max.toLocaleString()} entries.`,
    );
  }
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new RoleParseError(`"${label}" must contain only strings.`);
    }
    out.push(item);
  }
  return out;
}

/**
 * Normalize a permission string: lowercase, trim, collapse whitespace,
 * strip trailing slashes. `*` is preserved verbatim.
 */
export function normalizePermission(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ").replace(/\/+$/, "");
}

const WILDCARD_RE = /(^|\/)\*/;

export function isWildcardPermission(normalized: string): boolean {
  return WILDCARD_RE.test(normalized);
}

function buildRules(
  values: string[],
  source: PermissionSource,
): PermissionRule[] {
  const seen = new Set<string>();
  const rules: PermissionRule[] = [];
  for (const value of values) {
    const raw = value.trim();
    if (raw.length === 0) continue;
    const normalized = normalizePermission(raw);
    if (normalized.length === 0) continue;
    if (normalized.length > LIMITS.maxPermissionLength) {
      throw new RoleParseError(
        `Permission in "${source}" exceeds ${LIMITS.maxPermissionLength} characters.`,
      );
    }
    const dedupeKey = `${source}\u0000${normalized}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    rules.push({
      raw,
      normalized,
      source,
      isWildcard: isWildcardPermission(normalized),
    });
  }
  return rules;
}

// ---------------------------------------------------------------------------
// JSON -> RoleDefinition
// ---------------------------------------------------------------------------

export function parseRoleDefinition(input: unknown): RoleDefinition {
  if (!isRecord(input)) {
    throw new RoleParseError(
      "Role definition must be a JSON object with Actions and NotActions arrays.",
    );
  }

  const rawActions = asStringArray(
    lookupKey(input, "Actions", "actions"),
    "Actions",
    LIMITS.maxRulesPerArray,
  );
  const rawNotActions = asStringArray(
    lookupKey(input, "NotActions", "notActions"),
    "NotActions",
    LIMITS.maxRulesPerArray,
  );
  const rawDataActions = asStringArray(
    lookupKey(input, "DataActions", "dataActions"),
    "DataActions",
    LIMITS.maxRulesPerArray,
  );
  const rawNotDataActions = asStringArray(
    lookupKey(input, "NotDataActions", "notDataActions"),
    "NotDataActions",
    LIMITS.maxRulesPerArray,
  );

  if (
    rawActions.length === 0 &&
    rawNotActions.length === 0 &&
    rawDataActions.length === 0 &&
    rawNotDataActions.length === 0
  ) {
    throw new RoleParseError(
      "Role definition contains no Actions, NotActions, DataActions, or NotDataActions entries.",
    );
  }

  const rules: Record<PermissionSource, PermissionRule[]> = {
    actions: buildRules(rawActions, "actions"),
    notActions: buildRules(rawNotActions, "notActions"),
    dataActions: buildRules(rawDataActions, "dataActions"),
    notDataActions: buildRules(rawNotDataActions, "notDataActions"),
  };

  const nameValue = lookupKey(input, "Name", "name");
  const idValue = lookupKey(input, "Id", "id");
  const descriptionValue = lookupKey(input, "Description", "description");
  const isCustomValue = lookupKey(input, "IsCustom", "isCustom");
  const scopeValue = lookupKey(
    input,
    "AssignableScopes",
    "assignableScopes",
  );

  const name =
    typeof nameValue === "string" && nameValue.trim().length > 0
      ? nameValue.trim()
      : "Untitled role";

  const id =
    typeof idValue === "string" && idValue.trim().length > 0
      ? idValue.trim()
      : null;

  const description =
    typeof descriptionValue === "string" ? descriptionValue.trim() : "";

  let isCustom = false;
  if (typeof isCustomValue === "boolean") {
    isCustom = isCustomValue;
  } else if (typeof isCustomValue === "string") {
    isCustom = isCustomValue.toLowerCase() === "true";
  }

  const scopes = asStringArray(
    scopeValue,
    "AssignableScopes",
    LIMITS.maxAssignableScopes,
  ).map((s) => s.trim()).filter((s) => s.length > 0);

  return {
    name,
    id,
    isCustom,
    description,
    assignableScopes: scopes,
    rules,
  };
}

/** Recognized source arrays, in display order. */
export function sourceArrays(): readonly PermissionSource[] {
  return SOURCE_KEYS;
}

void KEY_ALIASES;