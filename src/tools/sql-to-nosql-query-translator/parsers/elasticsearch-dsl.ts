import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseEsResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseEsError {
  ok: false;
  error: string;
}

export type ParseEsOutput = ParseEsResult | ParseEsError;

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

function termFromObject(obj: RawDoc): NormCondition | null {
  const keys = Object.keys(obj);
  if (keys.length !== 1) return null;
  const field = keys[0];
  if (field === undefined) return null;
  const body = obj[field];
  return conditionFromClause(field, body);
}

function conditionFromClause(field: string, body: unknown): NormCondition {
  if (!isObject(body)) {
    return { kind: "comparison", operator: "=", left: columnRef(field, null), right: literalFromValue(body) };
  }
  const ops = Object.keys(body);
  if (ops.length === 0) {
    return { kind: "comparison", operator: "=", left: columnRef(field, null), right: literalFromValue(body) };
  }
  let combined: NormCondition | null = null;
  for (const op of ops) {
    const raw = body[op];
    let cond: NormCondition;
    switch (op) {
      case "gte":
        cond = { kind: "comparison", operator: ">=", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "gt":
        cond = { kind: "comparison", operator: ">", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "lte":
        cond = { kind: "comparison", operator: "<=", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "lt":
        cond = { kind: "comparison", operator: "<", left: columnRef(field, null), right: literalFromValue(raw) };
        break;
      case "format":
        continue;
      default:
        cond = { kind: "unsupported", construct: `es range ${op}` };
    }
    combined = combined === null
      ? cond
      : { kind: "logical", operator: "AND", left: combined, right: cond };
  }
  return combined ?? { kind: "comparison", operator: "=", left: columnRef(field, null), right: literalFromValue(body) };
}

function clauseFromQuery(query: RawDoc): NormCondition {
  const keys = Object.keys(query);
  if (keys.length === 0) return { kind: "unsupported", construct: "empty query" };
  const first = keys[0];
  if (first === undefined) return { kind: "unsupported", construct: "empty query" };
  const body = query[first];
  switch (first) {
    case "term":
    case "match": {
      if (isObject(body)) {
        const t = termFromObject(body);
        if (t !== null) return t;
      }
      return { kind: "unsupported", construct: `es ${first}` };
    }
    case "range": {
      if (isObject(body)) {
        const t = termFromObject(body);
        if (t !== null) return t;
      }
      return { kind: "unsupported", construct: "es range" };
    }
    case "match_all":
      return { kind: "unsupported", construct: "es match_all" };
    case "bool": {
      if (!isObject(body)) return { kind: "unsupported", construct: "es bool" };
      const must = body["must"];
      const should = body["should"];
      const parts: NormCondition[] = [];
      if (Array.isArray(must)) {
        for (const m of must) {
          if (isObject(m)) parts.push(clauseFromQuery(m));
        }
      } else if (isObject(must)) {
        parts.push(clauseFromQuery(must));
      }
      if (Array.isArray(should)) {
        const shouldParts: NormCondition[] = [];
        for (const s of should) {
          if (isObject(s)) shouldParts.push(clauseFromQuery(s));
        }
        if (shouldParts.length > 0) {
          parts.push(
            shouldParts.reduce<NormCondition>((acc, cur, idx) =>
              idx === 0 ? cur : { kind: "logical", operator: "OR", left: acc, right: cur },
            shouldParts[0] as NormCondition),
          );
        }
      }
      if (parts.length === 0) return { kind: "unsupported", construct: "empty bool" };
      return parts.reduce<NormCondition>((acc, cur, idx) =>
        idx === 0 ? cur : { kind: "logical", operator: "AND", left: acc, right: cur },
      parts[0] as NormCondition);
    }
    default:
      return { kind: "unsupported", construct: `es ${first}` };
  }
}

function extractIndexName(source: unknown): string {
  if (typeof source === "string") return source;
  if (isObject(source)) {
    const idx = source["index"];
    if (typeof idx === "string") return idx;
    if (Array.isArray(idx) && typeof idx[0] === "string") return idx[0];
  }
  return "documents";
}

export function parseElasticsearchDsl(text: string): ParseEsOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "Unable to parse Elasticsearch DSL JSON." };
  }
  if (!isObject(parsed)) {
    return { ok: false, error: "Elasticsearch DSL must be a JSON object." };
  }

  const indexName = extractIndexName(parsed["_index"]);
  const table: NormTableRef = { table: indexName, schema: null, alias: null };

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

  const source = parsed["_source"];
  if (Array.isArray(source)) {
    select.items = source
      .filter((s): s is string => typeof s === "string")
      .map((s) => ({ expr: columnRef(s, null), alias: null }));
  }

  const query = parsed["query"];
  if (isObject(query)) {
    select.where = clauseFromQuery(query);
  }

  const size = parsed["size"];
  if (typeof size === "number" && Number.isInteger(size)) {
    select.limit.limit = size;
  }
  const from = parsed["from"];
  if (typeof from === "number" && Number.isInteger(from)) {
    select.limit.offset = from;
  }

  return { ok: true, select };
}