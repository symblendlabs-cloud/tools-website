/**
 * ServiceNow encoded query builder — pure TypeScript.
 * Browser-only, no network. Encodes/decodes the subset of the
 * sysparm_query grammar used by the visual condition builder.
 */

export type JoinType = "AND" | "OR" | "NQ";

export type OperatorId =
  | "="
  | "!="
  | ">"
  | ">="
  | "<"
  | "<="
  | "LIKE"
  | "STARTSWITH"
  | "ENDSWITH"
  | "IN"
  | "NOT IN"
  | "ISEMPTY"
  | "ISNOTEMPTY"
  | "BETWEEN"
  | "SAMEAS"
  | "NSAMEAS";

export interface OperatorDef {
  readonly id: OperatorId;
  readonly label: string;
  readonly token: string;
  readonly needsValue: boolean;
  readonly valueKind: "single" | "list" | "pair" | "none";
  readonly help: string;
}

export const OPERATORS: readonly OperatorDef[] = [
  { id: "=",          label: "is",              token: "=",          needsValue: true,  valueKind: "single", help: "Exact match." },
  { id: "!=",         label: "is not",          token: "!=",         needsValue: true,  valueKind: "single", help: "Not equal." },
  { id: ">",          label: "greater than",    token: ">",          needsValue: true,  valueKind: "single", help: "Numeric/date compare." },
  { id: ">=",         label: "greater or equal",token: ">=",         needsValue: true,  valueKind: "single", help: "Numeric/date compare." },
  { id: "<",          label: "less than",       token: "<",          needsValue: true,  valueKind: "single", help: "Numeric/date compare." },
  { id: "<=",         label: "less or equal",   token: "<=",         needsValue: true,  valueKind: "single", help: "Numeric/date compare." },
  { id: "LIKE",       label: "contains",        token: "LIKE",       needsValue: true,  valueKind: "single", help: "Substring match." },
  { id: "STARTSWITH", label: "starts with",     token: "STARTSWITH", needsValue: true,  valueKind: "single", help: "Prefix match." },
  { id: "ENDSWITH",   label: "ends with",       token: "ENDSWITH",   needsValue: true,  valueKind: "single", help: "Suffix match." },
  { id: "IN",         label: "is one of",       token: "IN",         needsValue: true,  valueKind: "list",   help: "Comma-separated list." },
  { id: "NOT IN",     label: "is not one of",   token: "NOT IN",     needsValue: true,  valueKind: "list",   help: "Comma-separated list." },
  { id: "ISEMPTY",    label: "is empty",        token: "ISEMPTY",    needsValue: false, valueKind: "none",   help: "No value." },
  { id: "ISNOTEMPTY", label: "is not empty",    token: "ISNOTEMPTY", needsValue: false, valueKind: "none",   help: "No value." },
  { id: "BETWEEN",    label: "is between",      token: "BETWEEN",    needsValue: true,  valueKind: "pair",   help: "Exactly two comma-separated values." },
  { id: "SAMEAS",     label: "is same as",      token: "SAMEAS",     needsValue: true,  valueKind: "single", help: "Same value as another field." },
  { id: "NSAMEAS",    label: "is not same as",  token: "NSAMEAS",    needsValue: true,  valueKind: "single", help: "Not same value as another field." },
];

const OP_BY_TOKEN: ReadonlyMap<string, OperatorDef> = new Map(
  OPERATORS.map((o): [string, OperatorDef] => [o.token, o]),
);

/** Longest tokens first so IN/NOT IN/ISNOTEMPTY match before shorter prefixes. */
const TOKENS_BY_LENGTH: readonly OperatorDef[] = [...OPERATORS].sort(
  (a, b): number => b.token.length - a.token.length,
);

export interface Condition {
  readonly id: string;
  readonly join: JoinType;
  readonly field: string;
  readonly operator: OperatorId;
  readonly value: string;
}

export interface ConditionError {
  readonly rowIndex: number;
  readonly message: string;
}

export interface DecodeResult {
  readonly conditions: Condition[];
  readonly errors: ConditionError[];
}

export const MAX_ROWS = 200;

let idCounter = 0;

export function newConditionId(): string {
  idCounter += 1;
  return "c" + String(idCounter);
}

export function makeEmptyCondition(join: JoinType = "AND"): Condition {
  return {
    id: newConditionId(),
    join,
    field: "",
    operator: "=",
    value: "",
  };
}

export function getOperator(id: OperatorId): OperatorDef {
  const def = OPERATORS.find((o): boolean => o.id === id);
  if (!def) {
    throw new Error("Unknown operator: " + id);
  }
  return def;
}

/** Escape a value for inclusion inside a sysparm_query segment. */
export function escapeValue(value: string): string {
  // ServiceNow treats ^ as separator and , as list separator.
  return value.replace(/\^/g, "\\^").replace(/,/g, "\\,");
}

function unescapeValue(value: string): string {
  return value.replace(/\\,/g, ",").replace(/\\\^/g, "^");
}

function splitList(value: string): string[] {
  // Split on unescaped commas.
  const parts: string[] = [];
  let buf = "";
  let escaped = false;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value.charAt(i);
    if (escaped) {
      buf += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      buf += ch;
      escaped = true;
      continue;
    }
    if (ch === ",") {
      parts.push(buf);
      buf = "";
      continue;
    }
    buf += ch;
  }
  parts.push(buf);
  return parts;
}

export function validateCondition(cond: Condition): string | null {
  const def = getOperator(cond.operator);
  const field = cond.field.trim();
  if (field.length === 0) {
    return "Field name is required.";
  }
  if (!def.needsValue) {
    return null;
  }
  const raw = cond.value.trim();
  if (raw.length === 0) {
    return "Value is required for operator " + def.token + ".";
  }
  if (def.valueKind === "pair") {
    const parts = splitList(raw).map((p): string => p.trim());
    if (parts.length !== 2 || parts.some((p): boolean => p.length === 0)) {
      return "BETWEEN requires exactly two comma-separated values.";
    }
  }
  if (def.valueKind === "list") {
    const parts = splitList(raw).map((p): string => p.trim());
    if (parts.length === 0 || parts.some((p): boolean => p.length === 0)) {
      return "List operator requires non-empty comma-separated values.";
    }
  }
  return null;
}

/** Encode a single condition (without its join prefix). */
export function encodeCondition(cond: Condition): string {
  const def = getOperator(cond.operator);
  const field = cond.field.trim();
  if (!def.needsValue) {
    return field + def.token;
  }
  if (def.valueKind === "list") {
    const parts = splitList(cond.value.trim()).map((p): string => p.trim());
    return field + def.token + parts.map(escapeValue).join(",");
  }
  if (def.valueKind === "pair") {
    const parts = splitList(cond.value.trim()).map((p): string => p.trim());
    return field + def.token + parts.map(escapeValue).join(",");
  }
  return field + def.token + escapeValue(cond.value.trim());
}

export function encodeQuery(conditions: readonly Condition[]): string {
  const valid = conditions.filter((c): boolean => validateCondition(c) === null);
  if (valid.length === 0) {
    return "";
  }
  const parts: string[] = [];
  valid.forEach((cond, index): void => {
    const body = encodeCondition(cond);
    if (index === 0) {
      parts.push(body);
      return;
    }
    if (cond.join === "OR") {
      parts.push("^OR" + body);
    } else if (cond.join === "NQ") {
      parts.push("^NQ" + body);
    } else {
      parts.push("^" + body);
    }
  });
  return parts.join("");
}

/** Split an encoded query into segments, honoring ^NQ / ^OR / plain ^. */
function splitSegments(encoded: string): { join: JoinType; body: string }[] {
  const cleaned = encoded.startsWith("^") ? encoded.slice(1) : encoded;
  if (cleaned.length === 0) {
    return [];
  }
  const raw = cleaned.split("^");
  const out: { join: JoinType; body: string }[] = [];
  let pendingJoin: JoinType | null = null;
  raw.forEach((seg, index): void => {
    let body = seg;
    let join: JoinType = index === 0 || pendingJoin === null ? "AND" : pendingJoin;
    if (body.startsWith("OR")) {
      join = index === 0 ? "AND" : "OR";
      body = body.slice(2);
    } else if (body.startsWith("NQ")) {
      join = index === 0 ? "AND" : "NQ";
      body = body.slice(2);
    }
    pendingJoin = null;
    if (body.length === 0) {
      return;
    }
    out.push({ join, body });
  });
  return out;
}

function parseSegment(body: string): Condition | null {
  for (const def of TOKENS_BY_LENGTH) {
    const idx = body.indexOf(def.token);
    if (idx <= 0) {
      continue;
    }
    const field = body.slice(0, idx);
    const after = body.slice(idx + def.token.length);
    if (!def.needsValue) {
      if (after.length !== 0) {
        continue;
      }
      return {
        id: newConditionId(),
        join: "AND",
        field,
        operator: def.id,
        value: "",
      };
    }
    if (after.length === 0) {
      return null;
    }
    if (def.valueKind === "list" || def.valueKind === "pair") {
      const parts = splitList(after).map((p): string => unescapeValue(p.trim()));
      return {
        id: newConditionId(),
        join: "AND",
        field,
        operator: def.id,
        value: parts.join(", "),
      };
    }
    return {
      id: newConditionId(),
      join: "AND",
      field,
      operator: def.id,
      value: unescapeValue(after),
    };
  }
  return null;
}

export function decodeQuery(encoded: string): DecodeResult {
  const conditions: Condition[] = [];
  const errors: ConditionError[] = [];
  const segments = splitSegments(encoded.trim());
  if (segments.length === 0 && encoded.trim().length > 0) {
    errors.push({ rowIndex: 0, message: "No conditions found in input." });
    return { conditions, errors };
  }
  segments.forEach((seg, index): void => {
    const parsed = parseSegment(seg.body);
    if (parsed === null) {
      errors.push({ rowIndex: index, message: "Could not parse: " + seg.body });
      return;
    }
    const withJoin: Condition = { ...parsed, join: seg.join };
    conditions.push(withJoin);
  });
  return { conditions, errors };
}