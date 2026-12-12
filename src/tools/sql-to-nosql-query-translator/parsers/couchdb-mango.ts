import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseMangoResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseMangoError {
  ok: false;
  error: string;
}

export type ParseMangoOutput = ParseMangoResult | ParseMangoError;

interface RawDoc {
  [key: string]: unknown;
}

function isObject(value: unknown): value is RawDoc {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function columnRef(name: string, table: string | null): NormExpr {
  return { kind: "column", column: { name, table } };
}

function literalFromValue(value: unknown): NormExpr {
  if (value === null) return { kind: "null" };
  switch (typeof value) {
    case "string":
      return { kind: "string", stringValue: value };
    case "number":
      return { kind: "number", numberValue: value };
    case "boolean":
      return { kind: "boolean", booleanValue: value };
    default:
      return { kind: "unsupported", unsupportedType: typeof value };
  }
}

function normalizeField(field: string): string {
  const dot = field.indexOf(".");
  return dot === -1 ? field : field.slice(dot + 1);
}

function conditionFromSelector(selector: RawDoc): NormCondition {
  const keys = Object.keys(selector);
  let combined: NormCondition | null = null;

  for (const key of keys) {
    const value = selector[key];
    let cond: NormCondition;

    if (key === "$and" && Array.isArray(value)) {
      const parts = value.filter(isObject).map(conditionFromSelector);
      cond = parts.length === 0
        ? { kind: "unsupported", construct: "empty $and" }
        : parts.reduce<NormCondition>((acc, cur, idx) =>
            idx === 0 ? cur : { kind: "logical", operator: "AND", left: acc, right: cur },
          parts[0] as NormCondition);
    } else if (key === "$or" && Array.isArray(value)) {
      const parts = value.filter(isObject).map(conditionFromSelector);
      cond = parts.length === 0
        ? { kind: "unsupported", construct: "empty $or" }
        : parts.reduce<NormCondition>((acc, cur, idx) =>
            idx === 0 ? cur : { kind: "logical", operator: "OR", left: acc, right: cur },
          parts[0] as NormCondition);
    } else if (key === "$not" && isObject(value)) {
      cond = { kind: "not", expr: conditionFromSelector(value) };
    } else if (key.startsWith("$")) {
      cond = { kind: "unsupported", construct: `mango ${key}` };
    } else if (isObject(value)) {
      cond = conditionFromOperators(normalizeField(key), value);
    } else {
      cond = {
        kind: "comparison",
        operator: "=",
        left: columnRef(normalizeField(key), null),
        right: literalFromValue(value),
      };
    }

    combined = combined === null
      ? cond
      : { kind: "logical", operator: "AND", left: combined, right: cond };
  }

  return combined ?? { kind: "unsupported", construct: "empty selector" };
}

function conditionFromOperators(field: string, ops: RawDoc): NormCondition {
  const keys = Object.keys(ops);
  let combined: NormCondition | null = null;
  for (const op of keys) {
    const raw = ops[op];
    let cond: NormCondition;
    switch (op) {
      case "$eq":
        cond = { kind: "comparison", operator: "=", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "$ne":
        cond = { kind: "comparison", operator: "!=", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "$gt":
        cond = { kind: "comparison", operator: ">", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "$gte":
        cond = { kind: "comparison", operator: ">=", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "$lt":
        cond = { kind: "comparison", operator: "<", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "$lte":
        cond = { kind: "comparison", operator: "<=", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "$in":
        cond = {
          kind: "in",
          negated: false,
          column: { name: field, table: null },
          values: Array.isArray(raw) ? raw.map(literalFromValue) : [],
        };
        break;
      case "$nin":
        cond = {
          kind: "in",
          negated: true,
          column: { name: field, table: null },
          values: Array.isArray(raw) ? raw.map(literalFromValue) : [],
        };
        break;
      case "$exists":
        cond = {
          kind: "is-null",
          negated: raw === false,
          column: { name: field, table: null },
        };
        break;
      default:
        cond = { kind: "unsupported", construct: `mango ${op}` };
    }
    combined = combined === null
      ? cond
      : { kind: "logical", operator: "AND", left: combined, right: cond };
  }
  return combined ?? { kind: "unsupported", construct: "empty operator" };
}

export function parseMango(text: string): ParseMangoOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "Unable to parse CouchDB Mango JSON." };
  }
  if (!isObject(parsed)) {
    return { ok: false, error: "CouchDB Mango query must be a JSON object." };
  }

  const selector = parsed["selector"];
  if (!isObject(selector)) {
    return { ok: false, error: "CouchDB Mango query requires a 'selector' object." };
  }

  const table: NormTableRef = { table: "documents", schema: null, alias: null };
  const select: NormalizedSelect = {
    kind: "select",
    distinct: false,
    distinctOn: null,
    items: [{ expr: { kind: "star" }, alias: null }],
    from: { base: table, joins: [] },
    where: conditionFromSelector(selector),
    groupBy: [],
    having: null,
    orderBy: [],
    limit: { limit: null, offset: null },
    unsupported: [],
  };

  const fields = parsed["fields"];
  if (Array.isArray(fields)) {
    const names = fields.filter((f): f is string => typeof f === "string");
    if (names.length > 0) {
      select.items = names.map((n) => ({ expr: columnRef(n, null), alias: null }));
    }
  }

  const limit = parsed["limit"];
  if (typeof limit === "number" && Number.isInteger(limit)) {
    select.limit.limit = limit;
  }
  const skip = parsed["skip"];
  if (typeof skip === "number" && Number.isInteger(skip)) {
    select.limit.offset = skip;
  }

  const sort = parsed["sort"];
  if (Array.isArray(sort)) {
    for (const entry of sort) {
      if (typeof entry === "string") {
        select.orderBy.push({ column: { name: entry, table: null }, direction: "ASC", nulls: null });
      } else if (isObject(entry)) {
        const keys = Object.keys(entry);
        const first = keys[0];
        if (first !== undefined) {
          const dir = entry[first] === "desc" ? "DESC" : "ASC";
          select.orderBy.push({ column: { name: first, table: null }, direction: dir, nulls: null });
        }
      }
    }
  }

  return { ok: true, select };
}