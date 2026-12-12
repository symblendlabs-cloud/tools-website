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

export interface EsEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface EsEmitError {
  ok: false;
  reasons: Reason[];
}

export type EsEmitOutput = EsEmitResult | EsEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => EsEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "ES_UNSUPPORTED",
    severity: "error",
    construct,
    target: "elasticsearch-dsl",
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

function queryClause(cond: NormCondition): Record<string, unknown> | null {
  switch (cond.kind) {
    case "comparison": {
      const left = cond.left;
      if (left.kind !== "column" || left.column === undefined) return null;
      const field = left.column.name;
      const value = jsonValue(cond.right);
      switch (cond.operator) {
        case "=":
          return { term: { [field]: value } };
        case "!=":
        case "<>":
          return { bool: { must_not: [{ term: { [field]: value } }] } };
        case "<":
          return { range: { [field]: { lt: value } } };
        case "<=":
          return { range: { [field]: { lte: value } } };
        case ">":
          return { range: { [field]: { gt: value } } };
        case ">=":
          return { range: { [field]: { gte: value } } };
        default:
          return null;
      }
    }
    case "logical": {
      const left = queryClause(cond.left);
      const right = queryClause(cond.right);
      if (left === null || right === null) return null;
      if (cond.operator === "AND") return { bool: { must: [left, right] } };
      return { bool: { should: [left, right] } };
    }
    case "not": {
      const inner = queryClause(cond.expr);
      if (inner === null) return null;
      return { bool: { must_not: [inner] } };
    }
    case "like": {
      const pattern = cond.pattern.replace(/%/g, "*").replace(/_/g, "?");
      return { wildcard: { [cond.column.name]: pattern } };
    }
    case "in": {
      const values = cond.values.map(jsonValue);
      if (cond.negated) return { bool: { must_not: [{ terms: { [cond.column.name]: values } }] } };
      return { terms: { [cond.column.name]: values } };
    }
    case "between": {
      return {
        range: {
          [cond.column.name]: { gte: jsonValue(cond.low), lte: jsonValue(cond.high) },
        },
      };
    }
    case "is-null": {
      if (cond.negated) return { exists: { field: cond.column.name } };
      return { bool: { must_not: [{ exists: { field: cond.column.name } }] } };
    }
    default:
      return null;
  }
}

function emitSelect(select: NormalizedSelect): EsEmitOutput {
  const index = select.from.base.table;
  const body: Record<string, unknown> = {};
  const notes: Note[] = [];

  if (select.where !== null) {
    const q = queryClause(select.where);
    if (q === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed as an Elasticsearch query.")] };
    }
    body.query = q;
  } else {
    body.query = { match_all: {} };
  }

  if (select.items.length > 0 && !(select.items.length === 1 && select.items[0]?.expr.kind === "star")) {
    const source = select.items
      .filter((i) => i.expr.kind === "column" && i.expr.column !== undefined)
      .map((i) => i.expr.column?.name ?? "")
      .filter((n) => n !== "");
    if (source.length !== select.items.length) {
      return { ok: false, reasons: [reason("select-list", "Elasticsearch _source accepts only column projections.")] };
    }
    body._source = source;
  }

  if (select.limit.limit !== null) body.size = select.limit.limit;
  if (select.limit.offset !== null) body.from = select.limit.offset;

  if (select.orderBy.length > 0) {
    body.sort = select.orderBy.map((o) => ({ [o.column.name]: { order: o.direction.toLowerCase() } }));
  }

  if (select.groupBy.length > 0 || select.items.some((i) => i.expr.kind === "aggregate")) {
    notes.push({
      code: "ES_AGG_NOT_EMITTED",
      severity: "warn",
      construct: "aggregate",
      target: "elasticsearch-dsl",
      message: "Aggregations are not emitted by this tool. Add an `aggs` block manually.",
    });
  }

  return {
    ok: true,
    output: JSON.stringify({ index, body }, null, 2),
    notes,
  };
}

function emitInsert(insert: NormalizedInsert): EsEmitOutput {
  const index = insert.table.table;
  const lines: string[] = [];
  for (const row of insert.values) {
    lines.push(JSON.stringify({ index: { _index: index } }));
    const doc: Record<string, unknown> = {};
    row.forEach((value, idx) => {
      const col = insert.columns[idx];
      if (col !== undefined) doc[col] = jsonValue(value);
    });
    lines.push(JSON.stringify(doc));
  }
  return { ok: true, output: lines.join("\n"), notes: [] };
}

function emitUpdate(update: NormalizedUpdate): EsEmitOutput {
  const index = update.table.table;
  if (update.where === null) {
    return { ok: false, reasons: [reason("where", "update_by_query requires a WHERE clause to avoid updating every document.")] };
  }
  const q = queryClause(update.where);
  if (q === null) {
    return { ok: false, reasons: [reason("where", "This UPDATE WHERE clause cannot be expressed as an Elasticsearch query.")] };
  }
  const scriptParts = update.assignments.map((a) => {
    return `ctx._source.${a.column.name} = ${JSON.stringify(jsonValue(a.value))}`;
  });
  const body = { query: q, script: { source: scriptParts.join("; ") } };
  return { ok: true, output: JSON.stringify({ index, body }, null, 2), notes: [] };
}

function emitDelete(del: NormalizedDelete): EsEmitOutput {
  const index = del.table.table;
  if (del.where === null) {
    return { ok: false, reasons: [reason("where", "delete_by_query requires a WHERE clause to avoid deleting every document.")] };
  }
  const q = queryClause(del.where);
  if (q === null) {
    return { ok: false, reasons: [reason("where", "This DELETE WHERE clause cannot be expressed as an Elasticsearch query.")] };
  }
  return { ok: true, output: JSON.stringify({ index, body: { query: q } }, null, 2), notes: [] };
}

export function translate(statement: NormalizedStatement): EsEmitOutput {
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
        reasons: [reason(statement.kind, `Elasticsearch defines ${statement.kind} through index mappings and the cluster API, not the query DSL.`)],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `Elasticsearch DSL does not support ${statement.kind} statements.`)] };
  }
}