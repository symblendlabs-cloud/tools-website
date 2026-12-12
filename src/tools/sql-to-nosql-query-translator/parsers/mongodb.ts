import type {
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormTableRef,
} from "../types";

export interface ParseMongoResult {
  ok: true;
  select: NormalizedSelect;
}

export interface ParseMongoError {
  ok: false;
  error: string;
}

export type ParseMongoOutput = ParseMongoResult | ParseMongoError;

interface RawDoc {
  [key: string]: unknown;
}

function isObject(value: unknown): value is RawDoc {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unquoteIdent(token: string): string {
  const t = token.trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1);
  }
  return t;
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

function conditionFromFilter(filter: RawDoc): NormCondition {
  const keys = Object.keys(filter);
  let combined: NormCondition | null = null;

  for (const key of keys) {
    const value = filter[key];
    let cond: NormCondition;

    if (key === "$and" && Array.isArray(value)) {
      cond = combineLogical(
        value
          .filter(isObject)
          .map((v) => conditionFromFilter(v))
          .reduce<NormCondition | null>(andCombine, null),
      );
    } else if (key === "$or" && Array.isArray(value)) {
      const parts = value.filter(isObject).map((v) => conditionFromFilter(v));
      if (parts.length === 0) {
        cond = { kind: "unsupported", construct: "empty $or" };
      } else {
        cond = parts.reduce<NormCondition>((acc, cur, idx) =>
          idx === 0 ? cur : { kind: "logical", operator: "OR", left: acc, right: cur },
        parts[0] as NormCondition);
      }
    } else if (key.startsWith("$")) {
      cond = { kind: "unsupported", construct: `mongo ${key}` };
    } else if (isObject(value)) {
      cond = conditionFromOperators(key, value);
    } else {
      cond = {
        kind: "comparison",
        operator: "=",
        left: columnRef(key, null),
        right: literalFromValue(value),
      };
    }

    combined = combined === null ? cond : { kind: "logical", operator: "AND", left: combined, right: cond };
  }

  return combined ?? { kind: "unsupported", construct: "empty filter" };
}

function andCombine(
  acc: NormCondition | null,
  cur: NormCondition,
): NormCondition {
  return acc === null
    ? cur
    : { kind: "logical", operator: "AND", left: acc, right: cur };
}

function combineLogical(value: NormCondition | null): NormCondition {
  return value ?? { kind: "unsupported", construct: "empty logical" };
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
        cond = { kind: "unsupported", construct: `mongo ${op}` };
    }
    combined = andCombine(combined, cond);
  }
  return combined ?? { kind: "unsupported", construct: "empty operator" };
}

function parseTableFromCollection(collection: string): NormTableRef {
  const parts = collection.split(".");
  if (parts.length === 2) {
    return { table: parts[1] ?? collection, schema: parts[0] ?? null, alias: null };
  }
  return { table: collection, schema: null, alias: null };
}

function emptySelect(table: NormTableRef): NormalizedSelect {
  return {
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
}

function parseFindCall(text: string): ParseMongoOutput | null {
  const m = text.match(/^db\.([A-Za-z0-9_.$]+)\.find\(\s*([\s\S]*?)\s*\)\s*(?:\.limit\(\s*(\d+)\s*\))?\s*;?\s*$/);
  if (m === null) return null;
  const collection = m[1];
  const args = m[2] ?? "";
  const limitStr = m[3];
  if (collection === undefined) return { ok: false, error: "Missing collection name in find()" };

  const table = parseTableFromCollection(collection);
  const select = emptySelect(table);

  const parts = splitTopLevelArgs(args);
  const filterPart = parts[0];
  const projectionPart = parts[1];

  if (filterPart !== undefined && filterPart.trim() !== "" && filterPart.trim() !== "{}") {
    let filter: unknown;
    try {
      filter = JSON.parse(filterPart);
    } catch {
      return { ok: false, error: "Unable to parse MongoDB filter object." };
    }
    if (!isObject(filter)) {
      return { ok: false, error: "MongoDB filter must be an object." };
    }
    select.where = conditionFromFilter(filter);
  }

  if (projectionPart !== undefined && projectionPart.trim() !== "" && projectionPart.trim() !== "{}") {
    let projection: unknown;
    try {
      projection = JSON.parse(projectionPart);
    } catch {
      return { ok: false, error: "Unable to parse MongoDB projection object." };
    }
    if (isObject(projection)) {
      const items = Object.keys(projection)
        .filter((k) => projection[k] === 1 || projection[k] === true)
        .map((k) => ({
          expr: columnRef(k, null),
          alias: null,
        }));
      if (items.length > 0) select.items = items;
    }
  }

  if (limitStr !== undefined) {
    const n = Number.parseInt(limitStr, 10);
    if (!Number.isNaN(n)) select.limit.limit = n;
  }

  return { ok: true, select };
}

function splitTopLevelArgs(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inString: string | null = null;
  let buf = "";
  for (let i = 0; i < args.length; i += 1) {
    const ch = args[i];
    if (inString !== null) {
      buf += ch;
      if (ch === inString && args[i - 1] !== "\\") inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      buf += ch;
      continue;
    }
    if (ch === "{" || ch === "[" || ch === "(") depth += 1;
    if (ch === "}" || ch === "]" || ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      out.push(buf);
      buf = "";
      continue;
    }
    buf += ch;
  }
  if (buf.trim() !== "") out.push(buf);
  return out;
}

function parseAggregateCall(text: string): ParseMongoOutput | null {
  const m = text.match(/^db\.([A-Za-z0-9_.$]+)\.aggregate\(\s*([\s\S]*?)\s*\)\s*;?\s*$/);
  if (m === null) return null;
  const collection = m[1];
  const pipelineStr = m[2];
  if (collection === undefined || pipelineStr === undefined) {
    return { ok: false, error: "Malformed aggregate() call." };
  }
  let pipeline: unknown;
  try {
    pipeline = JSON.parse(pipelineStr);
  } catch {
    return { ok: false, error: "Unable to parse aggregation pipeline JSON." };
  }
  if (!Array.isArray(pipeline)) {
    return { ok: false, error: "Aggregation pipeline must be an array." };
  }

  const table = parseTableFromCollection(collection);
  const select = emptySelect(table);
  const unsupported: NormalizedSelect["unsupported"] = [];

  for (const stage of pipeline) {
    if (!isObject(stage)) {
      unsupported.push({ kind: "unsupported", construct: "non-object stage" });
      continue;
    }
    if ("$match" in stage && isObject(stage["$match"])) {
      select.where = conditionFromFilter(stage["$match"]);
    } else if ("$project" in stage && isObject(stage["$project"])) {
      const proj = stage["$project"];
      const items = Object.keys(proj)
        .filter((k) => k !== "_id")
        .map((k) => ({ expr: columnRef(k, null), alias: null }));
      if (items.length > 0) select.items = items;
    } else if ("$limit" in stage && typeof stage["$limit"] === "number") {
      select.limit.limit = stage["$limit"];
    } else if ("$skip" in stage && typeof stage["$skip"] === "number") {
      select.limit.offset = stage["$skip"];
    } else {
      const key = Object.keys(stage)[0] ?? "$unknown";
      unsupported.push({ kind: "unsupported", construct: `mongo stage ${key}` });
    }
  }

  select.unsupported = unsupported;
  return { ok: true, select };
}

export function parseMongo(text: string): ParseMongoOutput {
  const trimmed = text.trim();
  const find = parseFindCall(trimmed);
  if (find !== null) return find;
  const agg = parseAggregateCall(trimmed);
  if (agg !== null) return agg;
  return {
    ok: false,
    error:
      "Unrecognized MongoDB query. Expected db.<collection>.find({...}) or db.<collection>.aggregate([...]).",
  };
}