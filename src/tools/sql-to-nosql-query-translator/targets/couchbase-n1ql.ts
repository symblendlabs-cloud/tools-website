import type {
  NormalizedCreateIndex,
  NormalizedDelete,
  NormalizedDropIndex,
  NormalizedInsert,
  NormalizedSelect,
  NormalizedStatement,
  NormalizedUpdate,
  NormalizedUpsert,
  Note,
  NormCondition,
  NormExpr,
  Reason,
} from "../types";

export interface N1qlEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface N1qlEmitError {
  ok: false;
  reasons: Reason[];
}

export type N1qlEmitOutput = N1qlEmitResult | N1qlEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => N1qlEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "N1QL_UNSUPPORTED",
    severity: "error",
    construct,
    target: "couchbase-n1ql",
    message,
    workaround,
  };
}

function escapeString(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

function ident(name: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return name;
  return "`" + name.replace(/`/g, "``") + "`";
}

function exprSql(expr: NormExpr): string | null {
  switch (expr.kind) {
    case "column":
      return expr.column !== undefined ? ident(expr.column.name) : null;
    case "string":
      return expr.stringValue !== undefined ? escapeString(expr.stringValue) : null;
    case "number":
      return expr.numberValue !== undefined ? String(expr.numberValue) : null;
    case "boolean":
      return expr.booleanValue !== undefined ? (expr.booleanValue ? "TRUE" : "FALSE") : null;
    case "null":
      return "NULL";
    case "star":
      return "*";
    case "aggregate": {
      const agg = expr.aggregate;
      if (agg === undefined) return null;
      const inner = agg.column === null ? "*" : ident(agg.column.name);
      const distinct = agg.distinct ? "DISTINCT " : "";
      return `${agg.func}(${distinct}${inner})`;
    }
    default:
      return null;
  }
}

function conditionSql(cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = exprSql(cond.left);
      const right = exprSql(cond.right);
      if (left === null || right === null) return null;
      const op = cond.operator === "<>" ? "!=" : cond.operator;
      if (cond.right.kind === "null") return `${left} IS NULL`;
      return `${left} ${op} ${right}`;
    }
    case "logical": {
      const left = conditionSql(cond.left);
      const right = conditionSql(cond.right);
      if (left === null || right === null) return null;
      return `(${left} ${cond.operator} ${right})`;
    }
    case "not": {
      const inner = conditionSql(cond.expr);
      return inner === null ? null : `NOT (${inner})`;
    }
    case "like": {
      const neg = cond.negated ? "NOT " : "";
      return `${ident(cond.column.name)} ${neg}LIKE ${escapeString(cond.pattern)}`;
    }
    case "in": {
      const values = cond.values.map(exprSql);
      if (values.some((v) => v === null)) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${ident(cond.column.name)} ${neg}IN [${values.join(", ")}]`;
    }
    case "between": {
      const low = exprSql(cond.low);
      const high = exprSql(cond.high);
      if (low === null || high === null) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${ident(cond.column.name)} ${neg}BETWEEN ${low} AND ${high}`;
    }
    case "is-null": {
      const neg = cond.negated ? "NOT " : "";
      return `${ident(cond.column.name)} IS ${neg}NULL`;
    }
    default:
      return null;
  }
}

function emitSelect(select: NormalizedSelect): N1qlEmitOutput {
  const items =
    select.items.length === 1 && select.items[0]?.expr.kind === "star"
      ? "*"
      : select.items
          .map((i) => {
            const e = exprSql(i.expr);
            if (e === null) return null;
            return i.alias !== null ? `${e} AS ${ident(i.alias)}` : e;
          })
          .join(", ");
  if (items === "" || items.includes("null")) {
    return { ok: false, reasons: [reason("select-list", "N1QL SELECT cannot express one of the selected expressions.")] };
  }

  let sql = `SELECT ${items} FROM ${ident(select.from.base.table)}`;

  if (select.where !== null) {
    const where = conditionSql(select.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "N1QL WHERE cannot express this condition.")] };
    }
    sql += ` WHERE ${where}`;
  }

  if (select.groupBy.length > 0) {
    sql += ` GROUP BY ${select.groupBy.map((c) => ident(c.name)).join(", ")}`;
  }
  if (select.having !== null) {
    const having = conditionSql(select.having);
    if (having === null) {
      return { ok: false, reasons: [reason("having", "N1QL HAVING cannot express this condition.")] };
    }
    sql += ` HAVING ${having}`;
  }
  if (select.orderBy.length > 0) {
    sql += ` ORDER BY ${select.orderBy.map((o) => `${ident(o.column.name)} ${o.direction}`).join(", ")}`;
  }
  if (select.limit.limit !== null) sql += ` LIMIT ${select.limit.limit}`;
  if (select.limit.offset !== null) sql += ` OFFSET ${select.limit.offset}`;

  return { ok: true, output: `${sql};`, notes: [] };
}

function emitInsert(insert: NormalizedInsert): N1qlEmitOutput {
  const rows = insert.values.map((row) => {
    const vals = row.map(exprSql);
    if (vals.some((v) => v === null)) return null;
    return `{ ${insert.columns.map((c, i) => `${JSON.stringify(c)}: ${vals[i]}`).join(", ")} }`;
  });
  if (rows.some((r) => r === null)) {
    return { ok: false, reasons: [reason("insert", "N1QL INSERT cannot express one of the values.")] };
  }
  const sql = `INSERT INTO ${ident(insert.table.table)} (KEY, VALUE) VALUES ${rows
    .map((r, i) => `("${i + 1}", ${r})`)
    .join(", ")}`;
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitUpsert(upsert: NormalizedUpsert): N1qlEmitOutput {
  const vals = upsert.values.map(exprSql);
  if (vals.some((v) => v === null)) {
    return { ok: false, reasons: [reason("upsert", "N1QL UPSERT cannot express one of the values.")] };
  }
  const doc = `{ ${upsert.columns.map((c, i) => `${JSON.stringify(c)}: ${vals[i]}`).join(", ")} }`;
  const sql = `UPSERT INTO ${ident(upsert.table.table)} (KEY, VALUE) VALUES ("1", ${doc})`;
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitUpdate(update: NormalizedUpdate): N1qlEmitOutput {
  const sets = update.assignments.map((a) => {
    const v = exprSql(a.value);
    return v === null ? null : `${ident(a.column.name)} = ${v}`;
  });
  if (sets.some((s) => s === null)) {
    return { ok: false, reasons: [reason("update", "N1QL UPDATE cannot express one of the assigned values.")] };
  }
  let sql = `UPDATE ${ident(update.table.table)} SET ${sets.join(", ")}`;
  if (update.where !== null) {
    const where = conditionSql(update.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "N1QL UPDATE WHERE cannot express this condition.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitDelete(del: NormalizedDelete): N1qlEmitOutput {
  let sql = `DELETE FROM ${ident(del.table.table)}`;
  if (del.where !== null) {
    const where = conditionSql(del.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "N1QL DELETE WHERE cannot express this condition.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitCreateIndex(ci: NormalizedCreateIndex): N1qlEmitOutput {
  const ifNotExists = ci.ifNotExists ? "IF NOT EXISTS " : "";
  const name = ci.name !== null ? ident(ci.name) : `idx_${ci.table.table}`;
  const cols = ci.columns.map((c) => ident(c.column.name)).join(", ");
  return {
    ok: true,
    output: `CREATE INDEX ${ifNotExists}${name} ON ${ident(ci.table.table)} (${cols});`,
    notes: [],
  };
}

function emitDropIndex(di: NormalizedDropIndex): N1qlEmitOutput {
  const ifExists = di.ifExists ? "IF EXISTS " : "";
  const table = di.table !== null ? ` ON ${ident(di.table.table)}` : "";
  return { ok: true, output: `DROP INDEX ${ifExists}${ident(di.name)}${table};`, notes: [] };
}

export function translate(statement: NormalizedStatement): N1qlEmitOutput {
  switch (statement.kind) {
    case "select":
      return emitSelect(statement.select);
    case "insert":
      return emitInsert(statement.insert);
    case "upsert":
      return emitUpsert(statement.upsert);
    case "update":
      return emitUpdate(statement.update);
    case "delete":
      return emitDelete(statement.delete);
    case "create-index":
      return emitCreateIndex(statement.createIndex);
    case "drop-index":
      return emitDropIndex(statement.dropIndex);
    case "truncate":
      return {
        ok: false,
        reasons: [reason("truncate", "N1QL has no TRUNCATE. Delete documents via DELETE or drop the bucket.", "Use DELETE FROM bucket or remove the bucket.")],
      };
    case "create-table":
    case "alter-table":
    case "drop-table":
    case "create-view":
    case "drop-view":
      return {
        ok: false,
        reasons: [reason(statement.kind, `Couchbase manages ${statement.kind} via the bucket/collection API, not N1QL DDL.`)],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `Couchbase N1QL does not support ${statement.kind} statements.`)] };
  }
}