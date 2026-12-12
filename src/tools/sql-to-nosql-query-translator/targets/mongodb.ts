import type {
  NormalizedDelete,
  NormalizedDropIndex,
  NormalizedDropView,
  NormalizedInsert,
  NormalizedSelect,
  NormalizedStatement,
  NormalizedTruncate,
  NormalizedUpdate,
  NormalizedUpsert,
  Note,
  NormCondition,
  NormExpr,
  Reason,
} from "../types";

export interface MongoEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface MongoEmitError {
  ok: false;
  reasons: Reason[];
}

export type MongoEmitOutput = MongoEmitResult | MongoEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => MongoEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "MONGO_UNSUPPORTED",
    severity: "error",
    construct,
    target: "mongodb",
    message,
    workaround,
  };
}

function jsonValue(expr: NormExpr): unknown {
  switch (expr.kind) {
    case "string":
      return expr.stringValue ?? "";
    case "number":
      return expr.numberValue ?? 0;
    case "boolean":
      return expr.booleanValue ?? false;
    case "null":
      return null;
    case "column": {
      const col = expr.column;
      return col === undefined ? null : `$${col.name}`;
    }
    default:
      return null;
  }
}

function jsonCondition(cond: NormCondition): Record<string, unknown> | null {
  switch (cond.kind) {
    case "comparison": {
      const left = cond.left;
      const right = cond.right;
      if (left.kind !== "column" || left.column === undefined) return null;
      const field = left.column.name;
      const value = jsonValue(right);
      switch (cond.operator) {
        case "=":
          return { [field]: value };
        case "!=":
        case "<>":
          return { [field]: { $ne: value } };
        case "<":
          return { [field]: { $lt: value } };
        case "<=":
          return { [field]: { $lte: value } };
        case ">":
          return { [field]: { $gt: value } };
        case ">=":
          return { [field]: { $gte: value } };
        default:
          return null;
      }
    }
    case "logical": {
      const left = jsonCondition(cond.left);
      const right = jsonCondition(cond.right);
      if (left === null || right === null) return null;
      if (cond.operator === "AND") return { $and: [left, right] };
      return { $or: [left, right] };
    }
    case "not": {
      const inner = jsonCondition(cond.expr);
      if (inner === null) return null;
      return { $nor: [inner] };
    }
    case "like": {
      const pattern = cond.pattern.replace(/%/g, ".*").replace(/_/g, ".");
      return { [cond.column.name]: { $regex: `^${pattern}$` } };
    }
    case "in": {
      const values = cond.values.map(jsonValue);
      return cond.negated
        ? { [cond.column.name]: { $nin: values } }
        : { [cond.column.name]: { $in: values } };
    }
    case "between": {
      return {
        [cond.column.name]: {
          $gte: jsonValue(cond.low),
          $lte: jsonValue(cond.high),
        },
      };
    }
    case "is-null":
      return cond.negated
        ? { [cond.column.name]: { $ne: null } }
        : { [cond.column.name]: null };
    default:
      return null;
  }
}

function projection(select: NormalizedSelect): Record<string, number> | null {
  if (select.items.length === 1 && select.items[0]?.expr.kind === "star") return null;
  const out: Record<string, number> = {};
  for (const item of select.items) {
    if (item.expr.kind === "column" && item.expr.column !== undefined) {
      out[item.expr.column.name] = 1;
    } else if (item.expr.kind === "aggregate") {
      return null;
    } else {
      return null;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function emitFind(select: NormalizedSelect): MongoEmitOutput {
  const collection = select.from.base.table;
  const filter = select.where !== null ? jsonCondition(select.where) : null;
  if (select.where !== null && filter === null) {
    return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed as a MongoDB filter.")] };
  }
  const proj = projection(select);
  const parts: string[] = [`db.${collection}.find(${JSON.stringify(filter ?? {})}`];
  if (proj !== null) parts.push(`, ${JSON.stringify(proj)}`);
  parts.push(")");
  let out = parts.join("");
  if (select.limit.limit !== null) out += `.limit(${select.limit.limit})`;
  if (select.limit.offset !== null) out += `.skip(${select.limit.offset})`;
  return { ok: true, output: `${out};`, notes: [] };
}

function emitAggregate(select: NormalizedSelect): MongoEmitOutput {
  const collection = select.from.base.table;
  const pipeline: Record<string, unknown>[] = [];
  if (select.where !== null) {
    const filter = jsonCondition(select.where);
    if (filter === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed as a MongoDB filter.")] };
    }
    pipeline.push({ $match: filter });
  }
  const group: Record<string, unknown> = {};
  const groupKeys: Record<string, unknown> = {};
  for (const col of select.groupBy) groupKeys[col.name] = `$${col.name}`;
  if (Object.keys(groupKeys).length > 0) group._id = groupKeys;
  else group._id = null;
  for (const item of select.items) {
    if (item.expr.kind === "aggregate" && item.expr.aggregate !== undefined) {
      const agg = item.expr.aggregate;
      const alias = item.alias ?? `${agg.func.toLowerCase()}`;
      if (agg.func === "COUNT") group[alias] = { $sum: 1 };
      else if (agg.func === "SUM") group[alias] = { $sum: `$${agg.column?.name ?? ""}` };
      else if (agg.func === "AVG") group[alias] = { $avg: `$${agg.column?.name ?? ""}` };
      else if (agg.func === "MIN") group[alias] = { $min: `$${agg.column?.name ?? ""}` };
      else group[alias] = { $max: `$${agg.column?.name ?? ""}` };
    }
  }
  if (Object.keys(group).length > 1 || Object.keys(groupKeys).length > 0) {
    pipeline.push({ $group: group });
  }
  if (select.limit.limit !== null) pipeline.push({ $limit: select.limit.limit });
  if (select.limit.offset !== null) pipeline.push({ $skip: select.limit.offset });
  const body = JSON.stringify(pipeline, null, 2);
  return { ok: true, output: `db.${collection}.aggregate(${body});`, notes: [] };
}

function emitInsert(insert: NormalizedInsert): MongoEmitOutput {
  const collection = insert.table.table;
  const docs = insert.values.map((row) => {
    const doc: Record<string, unknown> = {};
    row.forEach((value, idx) => {
      const col = insert.columns[idx];
      if (col !== undefined) doc[col] = jsonValue(value);
    });
    return doc;
  });
  if (docs.length === 1) {
    return { ok: true, output: `db.${collection}.insertOne(${JSON.stringify(docs[0])});`, notes: [] };
  }
  return { ok: true, output: `db.${collection}.insertMany(${JSON.stringify(docs, null, 2)});`, notes: [] };
}

function emitUpsert(upsert: NormalizedUpsert): MongoEmitOutput {
  const collection = upsert.table.table;
  const filter: Record<string, unknown> = {};
  for (const key of upsert.conflictTarget) {
    const idx = upsert.columns.indexOf(key);
    if (idx !== -1) filter[key] = jsonValue(upsert.values[idx] ?? { kind: "null" });
  }
  const doc: Record<string, unknown> = {};
  upsert.columns.forEach((col, idx) => {
    doc[col] = jsonValue(upsert.values[idx] ?? { kind: "null" });
  });
  const set: Record<string, unknown> = {};
  for (const a of upsert.assignments) set[a.column.name] = jsonValue(a.value);
  const out = `db.${collection}.updateOne(${JSON.stringify(filter)}, { $set: ${JSON.stringify(set)} }, { upsert: true });`;
  return { ok: true, output: out, notes: [] };
}

function emitUpdate(update: NormalizedUpdate): MongoEmitOutput {
  const collection = update.table.table;
  const filter = update.where !== null ? jsonCondition(update.where) : {};
  if (filter === null) {
    return { ok: false, reasons: [reason("where", "This UPDATE WHERE clause cannot be expressed as a MongoDB filter.")] };
  }
  const set: Record<string, unknown> = {};
  for (const a of update.assignments) set[a.column.name] = jsonValue(a.value);
  return {
    ok: true,
    output: `db.${collection}.updateMany(${JSON.stringify(filter)}, { $set: ${JSON.stringify(set)} });`,
    notes: [],
  };
}

function emitDelete(del: NormalizedDelete): MongoEmitOutput {
  const collection = del.table.table;
  const filter = del.where !== null ? jsonCondition(del.where) : {};
  if (filter === null) {
    return { ok: false, reasons: [reason("where", "This DELETE WHERE clause cannot be expressed as a MongoDB filter.")] };
  }
  return { ok: true, output: `db.${collection}.deleteMany(${JSON.stringify(filter)});`, notes: [] };
}

function emitTruncate(tr: NormalizedTruncate): MongoEmitOutput {
  return { ok: true, output: `db.${tr.table.table}.deleteMany({});`, notes: [] };
}

export function translate(statement: NormalizedStatement): MongoEmitOutput {
  switch (statement.kind) {
    case "select": {
      const select = statement.select;
      const hasAggregate = select.items.some((i) => i.expr.kind === "aggregate");
      if (hasAggregate || select.groupBy.length > 0) return emitAggregate(select);
      return emitFind(select);
    }
    case "insert":
      return emitInsert(statement.insert);
    case "upsert":
      return emitUpsert(statement.upsert);
    case "update":
      return emitUpdate(statement.update);
    case "delete":
      return emitDelete(statement.delete);
    case "truncate":
      return emitTruncate(statement.truncate);
    case "create-index":
      return {
        ok: true,
        output: `db.${statement.createIndex.table.table}.createIndex(${JSON.stringify(
          Object.fromEntries(statement.createIndex.columns.map((c) => [c.column.name, c.direction === "DESC" ? -1 : 1])),
        )}${statement.createIndex.name !== null ? `, { name: ${JSON.stringify(statement.createIndex.name)} }` : ""});`,
        notes: [],
      };
    case "drop-index":
      return { ok: true, output: `db.${statement.dropIndex.table?.table ?? ""}.dropIndex(${JSON.stringify(statement.dropIndex.name)});`, notes: [] };
    case "drop-view":
      return { ok: false, reasons: [reason("drop-view", "MongoDB has no view concept matching SQL DROP VIEW.", "Drop the underlying collection instead.")] };
    default:
      return { ok: false, reasons: [reason(statement.kind, `MongoDB does not support ${statement.kind} statements.`)] };
  }
}