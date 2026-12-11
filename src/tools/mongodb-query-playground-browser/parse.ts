// Strict parser for a small, documented MongoDB query subset.
// Pure TypeScript, no dependencies. No eval, no new Function.
//
// Accepted query shapes:
//   { "find": { ...filter }, "sort": {...}, "projection": {...}, "skip": n, "limit": n }
//   { "aggregate": [ { ...stage }, ... ] }
//
// Anything outside the supported subset is reported as a structured error
// with a stable code, so the UI can render precise messages.

export type QueryKind = "find" | "aggregate";

export interface FindQuery {
  kind: "find";
  filter: Record<string, unknown>;
  sort?: Record<string, 1 | -1>;
  projection?: Record<string, 0 | 1>;
  skip?: number;
  limit?: number;
}

export interface AggregateQuery {
  kind: "aggregate";
  pipeline: Record<string, unknown>[];
}

export type ParsedQuery = FindQuery | AggregateQuery;

export interface ParseError {
  code: string;
  message: string;
}

export interface ParseResult {
  ok: boolean;
  query?: ParsedQuery;
  errors: ParseError[];
}

const MAX_QUERY_BYTES = 200_000;

function err(code: string, message: string): ParseError {
  return { code, message };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.getPrototypeOf(v) === Object.prototype
  );
}

function byteLength(s: string): number {
  // Browser + node safe UTF-8 byte length without TextEncoder dependency.
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

function validateSort(sort: unknown, errors: ParseError[]): Record<string, 1 | -1> | undefined {
  if (sort === undefined) return undefined;
  if (!isPlainObject(sort)) {
    errors.push(err("invalid-sort", "sort must be an object mapping field names to 1 or -1."));
    return undefined;
  }
  const out: Record<string, 1 | -1> = {};
  for (const [k, v] of Object.entries(sort)) {
    if (v === 1 || v === -1) out[k] = v;
    else errors.push(err("invalid-sort-value", `sort["${k}"] must be 1 or -1.`));
  }
  return out;
}

function validateProjection(
  projection: unknown,
  errors: ParseError[],
): Record<string, 0 | 1> | undefined {
  if (projection === undefined) return undefined;
  if (!isPlainObject(projection)) {
    errors.push(err("invalid-projection", "projection must be an object mapping field names to 0 or 1."));
    return undefined;
  }
  const out: Record<string, 0 | 1> = {};
  for (const [k, v] of Object.entries(projection)) {
    if (v === 0 || v === 1) out[k] = v;
    else errors.push(err("invalid-projection-value", `projection["${k}"] must be 0 or 1.`));
  }
  return out;
}

function validateNonNegativeInt(
  value: unknown,
  field: string,
  errors: ParseError[],
): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
    errors.push(err(`invalid-${field}`, `${field} must be a non-negative integer.`));
    return undefined;
  }
  return value;
}

export function parseQueryText(text: string): ParseResult {
  const errors: ParseError[] = [];
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { ok: false, errors: [err("empty-query", "Query is empty.")] };
  }
  if (byteLength(trimmed) > MAX_QUERY_BYTES) {
    return { ok: false, errors: [err("query-too-large", "Query exceeds the 200 KB limit.")] };
  }
  let root: unknown;
  try {
    root = JSON.parse(trimmed);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, errors: [err("invalid-json", `Query is not valid JSON: ${msg}`)] };
  }
  if (!isPlainObject(root)) {
    return { ok: false, errors: [err("invalid-root", "Query must be a JSON object.")] };
  }

  const hasFind = Object.prototype.hasOwnProperty.call(root, "find");
  const hasAgg = Object.prototype.hasOwnProperty.call(root, "aggregate");

  if (hasFind && hasAgg) {
    return { ok: false, errors: [err("ambiguous-query", "Use either \"find\" or \"aggregate\", not both.")] };
  }
  if (!hasFind && !hasAgg) {
    return { ok: false, errors: [err("missing-op", "Query must contain a \"find\" or \"aggregate\" key.")] };
  }

  if (hasFind) {
    const findRaw = root.find;
    if (!isPlainObject(findRaw)) {
      errors.push(err("invalid-find", "\"find\" must be an object (a filter)."));
      return { ok: false, errors };
    }
    const sort = validateSort(root.sort, errors);
    const projection = validateProjection(root.projection, errors);
    const skip = validateNonNegativeInt(root.skip, "skip", errors);
    const limit = validateNonNegativeInt(root.limit, "limit", errors);
    const filter = findRaw as Record<string, unknown>;
    validateFilterShape(filter, errors);
    if (errors.length > 0) return { ok: false, errors };
    const query: FindQuery = { kind: "find", filter };
    if (sort) query.sort = sort;
    if (projection) query.projection = projection;
    if (skip !== undefined) query.skip = skip;
    if (limit !== undefined) query.limit = limit;
    return { ok: true, query, errors: [] };
  }

  const aggRaw = root.aggregate;
  if (!Array.isArray(aggRaw)) {
    return { ok: false, errors: [err("invalid-aggregate", "\"aggregate\" must be an array of pipeline stages.")] };
  }
  if (aggRaw.length === 0) {
    return { ok: false, errors: [err("empty-pipeline", "Aggregation pipeline is empty.")] };
  }
  const pipeline: Record<string, unknown>[] = [];
  aggRaw.forEach((stage, i) => {
    if (!isPlainObject(stage)) {
      errors.push(err("invalid-stage", `Stage ${i + 1} must be an object.`));
      return;
    }
    const keys = Object.keys(stage);
    if (keys.length !== 1) {
      errors.push(err("invalid-stage", `Stage ${i + 1} must contain exactly one operator key.`));
      return;
    }
    const op = keys[0] as string;
    if (!SUPPORTED_STAGES.has(op)) {
      errors.push(err("unknown-stage", `Stage ${i + 1}: unsupported stage "${op}".`));
      return;
    }
    pipeline.push(stage);
  });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, query: { kind: "aggregate", pipeline }, errors: [] };
}

export const SUPPORTED_STAGES = new Set<string>([
  "$match",
  "$project",
  "$addFields",
  "$unset",
  "$sort",
  "$skip",
  "$limit",
  "$group",
  "$count",
  "$unwind",
  "$sortByCount",
  "$replaceRoot",
]);

export const SUPPORTED_FILTER_OPS = new Set<string>([
  "$eq",
  "$ne",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$in",
  "$nin",
  "$exists",
  "$type",
  "$regex",
  "$size",
  "$all",
  "$elemMatch",
  "$not",
]);

export const SUPPORTED_LOGICAL_OPS = new Set<string>(["$and", "$or", "$nor", "$expr"]);

function validateFilterShape(filter: Record<string, unknown>, errors: ParseError[]): void {
  for (const key of Object.keys(filter)) {
    if (key.startsWith("$")) {
      if (!SUPPORTED_LOGICAL_OPS.has(key)) {
        errors.push(err("unknown-operator", `Unsupported top-level operator "${key}".`));
        continue;
      }
      if (key === "$expr") continue;
      const v = filter[key];
      if (!Array.isArray(v)) {
        errors.push(err("invalid-operator-arg", `"${key}" must be an array of filter objects.`));
        continue;
      }
      v.forEach((sub, i) => {
        if (!isPlainObject(sub)) {
          errors.push(err("invalid-operator-arg", `"${key}[${i}]" must be a filter object.`));
          return;
        }
        validateFilterShape(sub, errors);
      });
      continue;
    }
    const cond = filter[key];
    if (isPlainObject(cond)) {
      for (const op of Object.keys(cond) as string[]) {
        if (op.startsWith("$") && !SUPPORTED_FILTER_OPS.has(op)) {
          errors.push(err("unknown-operator", `Unsupported operator "${op}" on field "${key}".`));
        }
      }
    }
  }
}