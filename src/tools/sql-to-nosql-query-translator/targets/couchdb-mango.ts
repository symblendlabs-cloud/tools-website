import type {
  NormalizedDelete,
  NormalizedInsert,
  NormalizedSelect,
  NormalizedStatement,
  NormalizedUpdate,
  Note,
  NormCondition,
  NormExpr,
  Reason,
} from "../types";

export interface MangoEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface MangoEmitError {
  ok: false;
  reasons: Reason[];
}

export type MangoEmitOutput = MangoEmitResult | MangoEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => MangoEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "MANGO_UNSUPPORTED",
    severity: "error",
    construct,
    target: "couchdb-mango",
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
    default:
      return null;
  }
}

function selector(cond: NormCondition): Record<string, unknown> | null {
  switch (cond.kind) {
    case "comparison": {
      const left = cond.left;
      if (left.kind !== "column" || left.column === undefined) return null;
      const field = left.column.name;
      const value = jsonValue(cond.right);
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
      const left = selector(cond.left);
      const right = selector(cond.right);
      if (left === null || right === null) return null;
      return { [cond.operator === "AND" ? "$and" : "$or"]: [left, right] };
    }
    case "not": {
      const inner = selector(cond.expr);
      return inner === null ? null : { $not: inner };
    }
    case "like": {
      const regex = "^" + cond.pattern.replace(/%/g, ".*").replace(/_/g, ".") + "$";
      return { [cond.column.name]: { $regex: regex } };
    }
    case "in": {
      const values = cond.values.map(jsonValue);
      return { [cond.column.name]: cond.negated ? { $nin: values } : { $in: values } };
    }
    case "between": {
      return {
        [cond.column.name]: { $gte: jsonValue(cond.low), $lte: jsonValue(cond.high) },
      };
    }
    case "is-null": {
      return { [cond.column.name]: cond.negated ? { $ne: null } : { $eq: null } };
    }
    default:
      return null;
  }
}

function emitSelect(select: NormalizedSelect): MangoEmitOutput {
  const body: Record<string, unknown> = {};
  const notes: Note[] = [];

  if (select.where !== null) {
    const sel = selector(select.where);
    if (sel === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed as a Mango selector.")] };
    }
    body.selector = sel;
  } else {
    body.selector = {};
  }

  if (!(select.items.length === 1 && select.items[0]?.expr.kind === "star")) {
    const fields = select.items
      .filter((i) => i.expr.kind === "column" && i.expr.column !== undefined)
      .map((i) => i.expr.column?.name ?? "");
    if (fields.length !== select.items.length) {
      return { ok: false, reasons: [reason("select-list", "Mango fields[] accepts only column projections.")] };
    }
    body.fields = fields;
  }

  if (select.orderBy.length > 0) {
    body.sort = select.orderBy.map((o) => ({ [o.column.name]: o.direction.toLowerCase() }));
  }

  if (select.limit.limit !== null) body.limit = select.limit.limit;
  if (select.limit.offset !== null) body.skip = select.limit.offset;

  if (select.groupBy.length > 0 || select.items.some((i) => i.expr.kind === "aggregate")) {
    notes.push({
      code: "MANGO_NO_AGG",
      severity: "warn",
      construct: "aggregate",
      target: "couchdb-mango",
      message: "Mango does not aggregate; use a map/reduce view or _design document.",
    });
  }

  return { ok: true, output: JSON.stringify(body, null, 2), notes };
}

function docFromRow(columns: string[], row: NormExpr[]): Record<string, unknown> {
  const doc: Record<string, unknown> = {};
  row.forEach((value, idx) => {
    const col = columns[idx];
    if (col !== undefined) doc[col] = jsonValue(value);
  });
  return doc;
}

function emitInsert(insert: NormalizedInsert): MangoEmitOutput {
  if (insert.values.length === 1) {
    const row = insert.values[0];
    if (row === undefined) {
      return { ok: false, reasons: [reason("insert", "CouchDB insert requires at least one row.")] };
    }
    const doc = docFromRow(insert.columns, row);
    return { ok: true, output: JSON.stringify({ method: "PUT", path: `/${insert.table.table}/<id>`, body: doc }, null, 2), notes: [] };
  }
  const docs = insert.values.map((row) => docFromRow(insert.columns, row));
  return {
    ok: true,
    output: JSON.stringify({ method: "POST", path: "/_bulk_docs", body: { docs } }, null, 2),
    notes: [],
  };
}

function emitUpdate(update: NormalizedUpdate): MangoEmitOutput {
  if (update.where === null) {
    return { ok: false, reasons: [reason("where", "CouchDB update requires a WHERE clause to identify the document.")] };
  }
  const sel = selector(update.where);
  if (sel === null) {
    return { ok: false, reasons: [reason("where", "This UPDATE WHERE clause cannot be expressed as a Mango selector.")] };
  }
  const patch: Record<string, unknown> = {};
  for (const a of update.assignments) patch[a.column.name] = jsonValue(a.value);
  return {
    ok: true,
    output: JSON.stringify({ method: "POST", path: `/${update.table.table}/_update`, body: { selector: sel, update: patch } }, null, 2),
    notes: [],
  };
}

function emitDelete(del: NormalizedDelete): MangoEmitOutput {
  if (del.where === null) {
    return { ok: false, reasons: [reason("where", "CouchDB delete requires a WHERE clause; use the document id and _rev.")] };
  }
  const sel = selector(del.where);
  if (sel === null) {
    return { ok: false, reasons: [reason("where", "This DELETE WHERE clause cannot be expressed as a Mango selector.")] };
  }
  return {
    ok: true,
    output: JSON.stringify({ method: "POST", path: `/${del.table.table}/_delete`, body: { selector: sel } }, null, 2),
    notes: [],
  };
}

export function translate(statement: NormalizedStatement): MangoEmitOutput {
  switch (statement.kind) {
    case "select":
      return emitSelect(statement.select);
    case "insert":
      return emitInsert(statement.insert);
    case "update":
      return emitUpdate(statement.update);
    case "delete":
      return emitDelete(statement.delete);
    case "upsert":
      return emitInsert({
        kind: "insert",
        table: statement.upsert.table,
        columns: statement.upsert.columns,
        values: [statement.upsert.values],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      });
    case "truncate":
    case "create-table":
    case "alter-table":
    case "drop-table":
    case "create-index":
    case "drop-index":
    case "create-view":
    case "drop-view":
      return {
        ok: false,
        reasons: [reason(statement.kind, `CouchDB defines ${statement.kind} via design documents and the HTTP API, not Mango.`)],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `CouchDB Mango does not support ${statement.kind} statements.`)] };
  }
}