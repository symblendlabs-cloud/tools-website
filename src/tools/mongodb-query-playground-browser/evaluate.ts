// Pure-TS evaluator for the supported MongoDB query subset.
// No dependencies. Deterministic. No network, no eval.
//
// Given a parsed query (see parse.ts) and an in-memory array of documents,
// returns matched documents, a step trace, and stats.

import type { ParsedQuery } from "./parse";

export type Doc = Record<string, unknown>;

export interface StepTrace {
  stage: string;
  label: string;
  input: number;
  output: number;
  note?: string;
}

export interface EvalStats {
  scanned: number;
  matched: number;
  returned: number;
}

export interface EvalError {
  code: string;
  message: string;
}

export interface EvalResult {
  ok: boolean;
  errors: EvalError[];
  result: Doc[];
  trace: StepTrace[];
  stats: EvalStats;
}

const MAX_DOCS = 50_000;

function e(code: string, message: string): EvalError {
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

function getPath(doc: Doc, path: string): unknown {
  if (path.length === 0) return undefined;
  const parts = path.split(".");
  let cur: unknown = doc;
  for (const p of parts as string[]) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      // Implicit array traversal: collect field from each element.
      const collected: unknown[] = [];
      for (const item of cur) {
        if (isPlainObject(item) && p in item) collected.push(item[p]);
      }
      cur = collected.length > 0 ? collected : undefined;
      continue;
    }
    if (isPlainObject(cur)) {
      if (!(p in cur)) return undefined;
      cur = cur[p];
      continue;
    }
    return undefined;
  }
  return cur;
}

function setPath(target: Doc, path: string, value: unknown): void {
  const parts = path.split(".");
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i] as string;
    const next = cur[p];
    if (!isPlainObject(next)) {
      const created: Record<string, unknown> = {};
      cur[p] = created;
      cur = created;
    } else {
      cur = next;
    }
  }
  cur[parts[parts.length - 1] as string] = value;
}

function unsetPath(target: Doc, path: string): void {
  const parts = path.split(".");
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i] as string;
    const next = cur[p];
    if (!isPlainObject(next)) return;
    cur = next;
  }
  delete cur[parts[parts.length - 1] as string];
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!deepEqual(a[k], b[k])) return false;
    return true;
  }
  return false;
}

function isComparable(a: unknown, b: unknown): boolean {
  return typeof a === typeof b && (typeof a === "number" || typeof a === "string");
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a < b ? -1 : 1;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : 1;
  return String(a) < String(b) ? -1 : 1;
}

function matchesCondition(value: unknown, cond: unknown): boolean {
  if (isPlainObject(cond)) {
    for (const op of Object.keys(cond)) {
      if (!op.startsWith("$")) continue;
      if (!matchOperator(value, op, cond[op])) return false;
    }
    // Also handle nested equality conditions on subdocuments.
    const nonOp = Object.keys(cond).filter((k) => !k.startsWith("$"));
    if (nonOp.length > 0 && !isPlainObject(value)) return false;
    return true;
  }
  if (Array.isArray(value)) {
    return value.some((v) => deepEqual(v, cond));
  }
  return deepEqual(value, cond);
}

function matchOperator(value: unknown, op: string, arg: unknown): boolean {
  switch (op) {
    case "$eq":
      return Array.isArray(value) ? value.some((v) => deepEqual(v, arg)) : deepEqual(value, arg);
    case "$ne":
      return !matchOperator(value, "$eq", arg);
    case "$gt":
      return Array.isArray(value)
        ? value.some((v) => isComparable(v, arg) && compare(v, arg) > 0)
        : isComparable(value, arg) && compare(value, arg) > 0;
    case "$gte":
      return Array.isArray(value)
        ? value.some((v) => isComparable(v, arg) && compare(v, arg) >= 0)
        : isComparable(value, arg) && compare(value, arg) >= 0;
    case "$lt":
      return Array.isArray(value)
        ? value.some((v) => isComparable(v, arg) && compare(v, arg) < 0)
        : isComparable(value, arg) && compare(value, arg) < 0;
    case "$lte":
      return Array.isArray(value)
        ? value.some((v) => isComparable(v, arg) && compare(v, arg) <= 0)
        : isComparable(value, arg) && compare(value, arg) <= 0;
    case "$in": {
      if (!Array.isArray(arg)) return false;
      const candidates = Array.isArray(value) ? value : [value];
      return candidates.some((v) => arg.some((a) => deepEqual(v, a)));
    }
    case "$nin": {
      if (!Array.isArray(arg)) return false;
      const candidates = Array.isArray(value) ? value : [value];
      return !candidates.some((v) => arg.some((a) => deepEqual(v, a)));
    }
    case "$exists": {
      const want = Boolean(arg);
      const exists = value !== undefined;
      return exists === want;
    }
    case "$type": {
      const t = String(arg);
      const actual = mongoTypeOf(value);
      if (Array.isArray(value) && t !== "array") return value.some((v) => mongoTypeOf(v) === t);
      return actual === t;
    }
    case "$regex": {
      const pattern = typeof arg === "string" ? arg : isPlainObject(arg) && typeof arg.$regex === "string" ? arg.$regex : undefined;
      if (pattern === undefined) return false;
      let re: RegExp;
      try {
        re = new RegExp(pattern);
      } catch {
        return false;
      }
      const test = (v: unknown): boolean => typeof v === "string" && re.test(v);
      return Array.isArray(value) ? value.some(test) : test(value);
    }
    case "$size":
      return Array.isArray(value) && value.length === arg;
    case "$all": {
      if (!Array.isArray(arg) || !Array.isArray(value)) return false;
      return arg.every((needle) => value.some((v) => deepEqual(v, needle)));
    }
    case "$elemMatch": {
      if (!Array.isArray(value) || !isPlainObject(arg)) return false;
      return value.some((item) => {
        if (isPlainObject(item)) return matchFilter(item, arg);
        // Scalar element matched against operator-only arg.
        const opKeys = Object.keys(arg).filter((k) => k.startsWith("$"));
        if (opKeys.length === Object.keys(arg).length) {
          return opKeys.every((op) => matchOperator(item, op, arg[op]));
        }
        return false;
      });
    }
    case "$not":
      return !matchesCondition(value, arg);
    default:
      return false;
  }
}

function mongoTypeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return Number.isInteger(v) ? "int" : "double";
  if (typeof v === "string") return "string";
  if (isPlainObject(v)) return "object";
  return "undefined";
}

function matchFilter(doc: Doc, filter: Record<string, unknown>): boolean {
  for (const key of Object.keys(filter)) {
    if (key === "$and") {
      const arr = filter[key];
      if (!Array.isArray(arr)) return false;
      if (!arr.every((sub) => isPlainObject(sub) && matchFilter(doc, sub))) return false;
      continue;
    }
    if (key === "$or") {
      const arr = filter[key];
      if (!Array.isArray(arr) || arr.length === 0) return false;
      if (!arr.some((sub) => isPlainObject(sub) && matchFilter(doc, sub))) return false;
      continue;
    }
    if (key === "$nor") {
      const arr = filter[key];
      if (!Array.isArray(arr)) return false;
      if (arr.some((sub) => isPlainObject(sub) && matchFilter(doc, sub))) return false;
      continue;
    }
    if (key === "$expr") {
      // Minimal $expr: { "$eq": [ "$a", "$b" ] } style comparisons only.
      if (!evalExpr(doc, filter[key])) return false;
      continue;
    }
    if (key.startsWith("$")) {
      return false;
    }
    const value = getPath(doc, key);
    if (!matchesCondition(value, filter[key])) return false;
  }
  return true;
}

function evalExpr(doc: Doc, expr: unknown): boolean {
  if (!isPlainObject(expr)) return false;
  const keys = Object.keys(expr);
  if (keys.length !== 1) return false;
  const op = keys[0] as string;
  const arg = expr[op];
  if (!Array.isArray(arg) || arg.length < 2) return false;
  const [a, b] = [resolveExprOperand(doc, arg[0]), resolveExprOperand(doc, arg[1])];
  switch (op) {
    case "$eq": return deepEqual(a, b);
    case "$ne": return !deepEqual(a, b);
    case "$gt": return isComparable(a, b) && compare(a, b) > 0;
    case "$gte": return isComparable(a, b) && compare(a, b) >= 0;
    case "$lt": return isComparable(a, b) && compare(a, b) < 0;
    case "$lte": return isComparable(a, b) && compare(a, b) <= 0;
    default: return false;
  }
}

function resolveExprOperand(doc: Doc, operand: unknown): unknown {
  if (typeof operand === "string" && operand.startsWith("$")) {
    return getPath(doc, operand.slice(1));
  }
  return operand;
}

function applyProjection(doc: Doc, projection: Record<string, 0 | 1>): Doc {
  const keys = Object.keys(projection);
  const includes = keys.some((k) => projection[k] === 1);
  if (includes) {
    const out: Doc = {};
    for (const k of keys as string[]) {
      if (projection[k] !== 1) continue;;
      const v = getPath(doc, k);
      if (v !== undefined) setPath(out, k, v);
    }
    if ("_id" in doc && projection._id !== 0) out._id = doc._id;
    return out;
  }
  const out: Doc = { ...doc };
  for (const k of keys as string[]) {
    if (projection[k] === 0) unsetPath(out, k);
  }
  return out;
}

function applySort(docs: Doc[], sort: Record<string, 1 | -1>): Doc[] {
  const entries = Object.entries(sort) as [string, 1 | -1][];
  return [...docs].sort((a, b) => {
    for (const [field, dir] of entries) {
      const c = compare(getPath(a, field), getPath(b, field));
      if (c !== 0) return dir === 1 ? c : -c;
    }
    return 0;
  });
}

function isAccumulatorKey(key: string): boolean {
  return key.startsWith("$");
}

function applyGroup(docs: Doc[], spec: Record<string, unknown>): { docs: Doc[]; error?: EvalError } {
  if (!isPlainObject(spec)) return { docs: [], error: e("invalid-group", "$group must be an object.") };
  const idSpec = spec._id;
  const accumEntries = Object.entries(spec).filter(([k]) => k !== "_id");
  const groups = new Map<string, { id: unknown; items: Doc[] }>();

  for (const doc of docs) {
    const idVal = evalGroupId(doc, idSpec);
    const key = stableKey(idVal);
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = { id: idVal, items: [] };
      groups.set(key, bucket);
    }
    bucket.items.push(doc);
  }

  const out: Doc[] = [];
  for (const bucket of groups.values()) {
    const result: Doc = { _id: bucket.id };
    for (const [field, accSpec] of accumEntries) {
      if (!isPlainObject(accSpec)) {
        return { docs: [], error: e("invalid-accumulator", `Accumulator "${field}" must be an object.`) };
      }
      const accKeys = Object.keys(accSpec);
      if (accKeys.length !== 1 || !isAccumulatorKey(accKeys[0] as string)) {
        return { docs: [], error: e("invalid-accumulator", `Accumulator "${field}" must have exactly one $ operator.`) };
      }
      const accOp = accKeys[0] as string;
      const accArg = accSpec[accOp];
      const computed = computeAccumulator(accOp, accArg, bucket.items, bucket.id);
      if (computed === INVALID) {
        return { docs: [], error: e("invalid-accumulator", `Unsupported accumulator "${accOp}".`) };
      }
      result[field] = computed;
    }
    out.push(result);
  }
  return { docs: out };
}

const INVALID = Symbol("invalid");

function evalGroupId(doc: Doc, idSpec: unknown): unknown {
  if (idSpec === null || idSpec === undefined) return null;
  if (typeof idSpec === "string" && idSpec.startsWith("$")) return getPath(doc, idSpec.slice(1));
  if (isPlainObject(idSpec)) {
    const out: Doc = {};
    for (const [k, v] of Object.entries(idSpec)) out[k] = evalGroupId(doc, v);
    return out;
  }
  return idSpec;
}

function stableKey(v: unknown): string {
  return JSON.stringify(v, (_key: string, val: unknown) => (val === undefined ? null : val));
}

function computeAccumulator(op: string, arg: unknown, items: Doc[], groupId: unknown): unknown | typeof INVALID {
  const resolve = (doc: Doc): unknown => {
    if (typeof arg === "string" && arg.startsWith("$")) return getPath(doc, arg.slice(1));
    if (typeof arg === "number") return arg;
    return undefined;
  };
  switch (op) {
    case "$sum": {
      let total = 0;
      for (const d of items) {
        const v = resolve(d);
        if (typeof v === "number" && Number.isFinite(v)) total += v;
      }
      return total;
    }
    case "$avg": {
      let total = 0;
      let count = 0;
      for (const d of items) {
        const v = resolve(d);
        if (typeof v === "number" && Number.isFinite(v)) {
          total += v;
          count++;
        }
      }
      return count === 0 ? null : total / count;
    }
    case "$min": {
      let best: unknown = undefined;
      for (const d of items) {
        const v = resolve(d);
        if (v === undefined) continue;
        if (best === undefined || compare(v, best) < 0) best = v;
      }
      return best === undefined ? null : best;
    }
    case "$max": {
      let best: unknown = undefined;
      for (const d of items) {
        const v = resolve(d);
        if (v === undefined) continue;
        if (best === undefined || compare(v, best) > 0) best = v;
      }
      return best === undefined ? null : best;
    }
    case "$first":
      return items.length === 0 ? null : (resolve(items[0] as Doc) ?? null);
    case "$last":
      return items.length === 0 ? null : (resolve(items[items.length - 1] as Doc) ?? null);
    case "$push":
      return items.map((d) => resolve(d) ?? null);
    case "$addToSet": {
      const seen: unknown[] = [];
      for (const d of items) {
        const v = resolve(d) ?? null;
        if (!seen.some((s) => deepEqual(s, v))) seen.push(v);
      }
      return seen;
    }
    case "$count":
      return items.length;
    default:
      void groupId;
      return INVALID;
  }
}

function applyUnwind(docs: Doc[], spec: unknown): { docs: Doc[]; error?: EvalError } {
  let path: string;
  let preserveNull = false;
  if (typeof spec === "string") {
    path = spec.startsWith("$") ? spec.slice(1) : spec;
  } else if (isPlainObject(spec)) {
    const p = spec.path;
    if (typeof p !== "string") return { docs: [], error: e("invalid-unwind", "$unwind requires a \"path\" string.") };
    path = p.startsWith("$") ? p.slice(1) : p;
    preserveNull = spec.preserveNullAndEmptyArrays === true;
  } else {
    return { docs: [], error: e("invalid-unwind", "$unwind requires a string or object.") };
  }
  const out: Doc[] = [];
  for (const doc of docs) {
    const v = getPath(doc, path);
    if (Array.isArray(v)) {
      if (v.length === 0 && preserveNull) {
        const clone = JSON.parse(JSON.stringify(doc)) as Doc;
        unsetPath(clone, path);
        out.push(clone);
        continue;
      }
      for (const item of v) {
        const clone = JSON.parse(JSON.stringify(doc)) as Doc;
        setPath(clone, path, item);
        out.push(clone);
      }
    } else if (preserveNull || v !== undefined) {
      out.push(doc);
    }
  }
  return { docs: out };
}

function applyProjectStage(docs: Doc[], spec: unknown): { docs: Doc[]; error?: EvalError } {
  if (!isPlainObject(spec)) return { docs: [], error: e("invalid-project", "$project must be an object.") };
  const out: Doc[] = [];
  for (const doc of docs) {
    const result: Doc = {};
    for (const [field, rule] of Object.entries(spec)) {
      if (rule === 1) {
        const v = getPath(doc, field);
        if (v !== undefined) setPath(result, field, v);
      } else if (rule === 0) {
        // skip
      } else if (typeof rule === "string" && rule.startsWith("$")) {
        const v = getPath(doc, rule.slice(1));
        if (v !== undefined) setPath(result, field, v);
      } else if (isPlainObject(rule)) {
        setPath(result, field, rule);
      }
    }
    if (spec._id !== 0 && "_id" in doc) result._id = doc._id;
    out.push(result);
  }
  return { docs: out };
}

function applyAddFields(docs: Doc[], spec: unknown): { docs: Doc[]; error?: EvalError } {
  if (!isPlainObject(spec)) return { docs: [], error: e("invalid-addfields", "$addFields must be an object.") };
  return {
    docs: docs.map((doc) => {
      const clone = JSON.parse(JSON.stringify(doc)) as Doc;
      for (const [field, rule] of Object.entries(spec)) {
        if (typeof rule === "string" && rule.startsWith("$")) {
          const v = getPath(doc, rule.slice(1));
          if (v !== undefined) setPath(clone, field, v);
        } else {
          setPath(clone, field, rule);
        }
      }
      return clone;
    }),
  };
}

function applyUnsetStage(docs: Doc[], spec: unknown): { docs: Doc[]; error?: EvalError } {
  const fields: string[] = Array.isArray(spec)
    ? spec.filter((s): s is string => typeof s === "string")
    : typeof spec === "string"
      ? [spec]
      : [];
  if (fields.length === 0) return { docs: [], error: e("invalid-unset", "$unset requires a field name or array of names.") };
  return {
    docs: docs.map((doc) => {
      const clone = JSON.parse(JSON.stringify(doc)) as Doc;
      for (const f of fields) unsetPath(clone, f);
      return clone;
    }),
  };
}

export function evaluateQuery(query: ParsedQuery, docs: Doc[]): EvalResult {
  const trace: StepTrace[] = [];
  const errors: EvalError[] = [];
  const scanned = docs.length;

  if (docs.length > MAX_DOCS) {
    return {
      ok: false,
      errors: [e("collection-too-large", `Collection exceeds the ${MAX_DOCS} document limit.`)],
      result: [],
      trace,
      stats: { scanned, matched: 0, returned: 0 },
    };
  }

  if (query.kind === "find") {
    let current = docs.filter((d) => matchFilter(d, query.filter));
    trace.push({
      stage: "$match",
      label: "filter",
      input: docs.length,
      output: current.length,
    });
    if (query.sort) {
      current = applySort(current, query.sort);
      trace.push({ stage: "$sort", label: "sort", input: current.length, output: current.length });
    }
    if (query.skip !== undefined && query.skip > 0) {
      const before = current.length;
      current = current.slice(query.skip);
      trace.push({ stage: "$skip", label: `skip ${query.skip}`, input: before, output: current.length });
    }
    if (query.limit !== undefined) {
      const before = current.length;
      current = current.slice(0, query.limit);
      trace.push({ stage: "$limit", label: `limit ${query.limit}`, input: before, output: current.length });
    }
    if (query.projection) {
      current = current.map((d) => applyProjection(d, query.projection as Record<string, 0 | 1>));
      trace.push({ stage: "$project", label: "projection", input: current.length, output: current.length });
    }
    return {
      ok: true,
      errors,
      result: current,
      trace,
      stats: { scanned, matched: current.length, returned: current.length },
    };
  }

  let current = docs;
  for (let i = 0; i < query.pipeline.length; i++) {
    const stage = query.pipeline[i] as Record<string, unknown>;
    const op = Object.keys(stage)[0] as string;
    const arg = stage[op];
    const input = current.length;
    let next: Doc[] = current;
    switch (op) {
      case "$match":
        if (!isPlainObject(arg)) {
          errors.push(e("invalid-match", "$match requires an object."));
          return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        }
        next = current.filter((d) => matchFilter(d, arg));
        break;
      case "$project": {
        const r = applyProjectStage(current, arg);
        if (r.error) return { ok: false, errors: [r.error], result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        next = r.docs;
        break;
      }
      case "$addFields": {
        const r = applyAddFields(current, arg);
        if (r.error) return { ok: false, errors: [r.error], result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        next = r.docs;
        break;
      }
      case "$unset": {
        const r = applyUnsetStage(current, arg);
        if (r.error) return { ok: false, errors: [r.error], result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        next = r.docs;
        break;
      }
      case "$sort":
        if (!isPlainObject(arg)) {
          errors.push(e("invalid-sort", "$sort requires an object."));
          return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        }
        next = applySort(current, arg as Record<string, 1 | -1>);
        break;
      case "$skip": {
        if (typeof arg !== "number" || !Number.isInteger(arg) || arg < 0) {
          errors.push(e("invalid-skip", "$skip requires a non-negative integer."));
          return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        }
        next = current.slice(arg);
        break;
      }
      case "$limit": {
        if (typeof arg !== "number" || !Number.isInteger(arg) || arg < 0) {
          errors.push(e("invalid-limit", "$limit requires a non-negative integer."));
          return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        }
        next = current.slice(0, arg);
        break;
      }
      case "$group": {
        const r = applyGroup(current, arg as Record<string, unknown>);
        if (r.error) return { ok: false, errors: [r.error], result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        next = r.docs;
        break;
      }
      case "$count": {
        if (typeof arg !== "string" || arg.length === 0) {
          errors.push(e("invalid-count", "$count requires a non-empty field name string."));
          return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        }
        next = [{ [arg]: current.length }];
        break;
      }
      case "$unwind": {
        const r = applyUnwind(current, arg);
        if (r.error) return { ok: false, errors: [r.error], result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        next = r.docs;
        break;
      }
      case "$sortByCount": {
        const r = applyGroup(current, {
          _id: typeof arg === "string" && arg.startsWith("$") ? arg : arg,
          count: { $sum: 1 },
        });
        if (r.error) return { ok: false, errors: [r.error], result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        next = applySort(r.docs, { count: -1 });
        break;
      }
      case "$replaceRoot": {
        if (!isPlainObject(arg) || typeof arg.newRoot !== "string" || !arg.newRoot.startsWith("$")) {
          errors.push(e("invalid-replaceroot", "$replaceRoot requires { newRoot: \"$path\" }."));
          return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
        }
        const path = arg.newRoot.slice(1);
        const replaced: Doc[] = [];
        for (const doc of current) {
          const v = getPath(doc, path);
          if (isPlainObject(v)) replaced.push(v as Doc);
          else {
            errors.push(e("invalid-replaceroot", `$replaceRoot: value at "${path}" is not an object.`));
            return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
          }
        }
        next = replaced;
        break;
      }
      default:
        errors.push(e("unknown-stage", `Unsupported stage "${op}".`));
        return { ok: false, errors, result: [], trace, stats: { scanned, matched: 0, returned: 0 } };
    }
    trace.push({ stage: op, label: `${op} #${i + 1}`, input, output: next.length });
    current = next;
  }

  return {
    ok: true,
    errors,
    result: current,
    trace,
    stats: { scanned, matched: current.length, returned: current.length },
  };
}

// Exposed for unit tests and for the UI.
export { matchFilter as __matchFilter, deepEqual as __deepEqual, getPath as __getPath };