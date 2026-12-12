import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseFirestoreResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseFirestoreError {
  ok: false;
  error: string;
}

export type ParseFirestoreOutput = ParseFirestoreResult | ParseFirestoreError;

function columnRef(name: string, table: string | null): NormExpr {
  return { kind: "column", column: { name, table } };
}

function literalFromToken(token: string): NormExpr {
  const t = token.trim();
  if (/^null$/i.test(t)) return { kind: "null" };
  if (/^(true|false)$/i.test(t)) return { kind: "boolean", booleanValue: /^true$/i.test(t) };
  if (/^-?\d+(\.\d+)?$/.test(t)) return { kind: "number", numberValue: Number.parseFloat(t) };
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    return { kind: "string", stringValue: t.slice(1, -1) };
  }
  return { kind: "unsupported", unsupportedType: "firestore-literal" };
}

const OPERATOR_MAP: Readonly<Record<string, "=" | "!=" | "<" | "<=" | ">" | ">=">> = {
  "==": "=",
  "!=": "!=",
  "<": "<",
  "<=": "<=",
  ">": ">",
  ">=": ">=",
};

export function parseFirestore(text: string): ParseFirestoreOutput {
  const trimmed = text.trim();
  const collectionMatch = trimmed.match(/^(?:db\.)?collection\(\s*['"]([^'"]+)['"]\s*\)([\s\S]*)$/);
  if (collectionMatch === null || collectionMatch[1] === undefined) {
    return {
      ok: false,
      error:
        "Unrecognized Firestore query. Expected collection('name').where('field', 'op', value)...",
    };
  }
  const collectionName = collectionMatch[1];
  const rest = collectionMatch[2] ?? "";
  const table: NormTableRef = { table: collectionName, schema: null, alias: null };

  const select: NormalizedSelect = {
    kind: "select",
    distinct: false,
    distinctOn: null,
    items: [{ expr: { kind: "star" }, alias: null }],
    from: { base: table, joins: [] },
    where: null,
    groupBy: [],
    having: null,
    orderBy: [],
    limit: { limit: null, offset: null },
    unsupported: [],
  };

  const whereRegex = /\.where\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*([^)]+?)\s*\)/g;
  let conditions: NormCondition | null = null;
  let match: RegExpExecArray | null = whereRegex.exec(rest);
  while (match !== null) {
    const field = match[1];
    const op = match[2];
    const valueRaw = match[3];
    if (field !== undefined && op !== undefined && valueRaw !== undefined) {
      const mapped = OPERATOR_MAP[op];
      if (mapped !== undefined) {
        const cond: NormCondition = {
          kind: "comparison",
          operator: mapped,
          left: columnRef(field, null),
          right: literalFromToken(valueRaw),
        };
        conditions = conditions === null
          ? cond
          : { kind: "logical", operator: "AND", left: conditions, right: cond };
      } else if (op === "array-contains" || op === "in" || op === "array-contains-any") {
        const values = valueRaw.replace(/^\[|\]$/g, "").split(",");
        const cond: NormCondition = {
          kind: "in",
          negated: false,
          column: { name: field, table: null },
          values: values.map(literalFromToken),
        };
        conditions = conditions === null
          ? cond
          : { kind: "logical", operator: "AND", left: conditions, right: cond };
      } else {
        const cond: NormCondition = { kind: "unsupported", construct: `firestore ${op}` };
        conditions = conditions === null
          ? cond
          : { kind: "logical", operator: "AND", left: conditions, right: cond };
      }
    }
    match = whereRegex.exec(rest);
  }
  select.where = conditions;

  const limitMatch = rest.match(/\.limit\(\s*(\d+)\s*\)/);
  if (limitMatch !== null && limitMatch[1] !== undefined) {
    const n = Number.parseInt(limitMatch[1], 10);
    if (!Number.isNaN(n)) select.limit.limit = n;
  }

  const selectMatch = rest.match(/\.select\(\s*\[([^\]]*)\]\s*\)/);
  if (selectMatch !== null && selectMatch[1] !== undefined) {
    const fields = selectMatch[1]
      .split(",")
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ""))
      .filter((s) => s.length > 0);
    if (fields.length > 0) {
      select.items = fields.map((f) => ({ expr: columnRef(f, null), alias: null }));
    }
  }

  return { ok: true, select };
}