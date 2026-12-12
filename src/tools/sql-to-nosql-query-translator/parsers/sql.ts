import { SQL_EMIT_SPEC, type SqlEmitSpec } from "../dialects";
import type {
  DialectId,
  NormCondition,
  NormExpr,
  NormalizedAlterTable,
  NormalizedCreateIndex,
  NormalizedCreateTable,
  NormalizedCreateView,
  NormalizedDelete,
  NormalizedDropIndex,
  NormalizedDropTable,
  NormalizedDropView,
  NormalizedInsert,
  NormalizedSelect,
  NormalizedStatement,
  NormalizedTruncate,
  NormalizedUpdate,
  NormalizedUpsert,
  Reason,
} from "../types";

export interface SqlEmitResult {
  ok: true;
  output: string;
}

export interface SqlEmitError {
  ok: false;
  reasons: Reason[];
}

export type SqlEmitOutput = SqlEmitResult | SqlEmitError;

interface EmitCtx {
  spec: SqlEmitSpec;
  dialect: DialectId;
}

function quoteIdent(ctx: EmitCtx, name: string): string {
  switch (ctx.spec.identQuote) {
    case "backtick":
      return "`" + name.replace(/`/g, "``") + "`";
    case "bracket":
      return "[" + name.replace(/]/g, "]]") + "]";
    case "double":
    default:
      return '"' + name.replace(/"/g, '""') + '"';
  }
}

function quoteQualified(ctx: EmitCtx, name: string): string {
  return name
    .split(".")
    .map((part) => quoteIdent(ctx, part))
    .join(".");
}

function escapeString(ctx: EmitCtx, value: string): string {
  if (ctx.spec.stringEscape === "backslash") {
    return "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  }
  return "'" + value.replace(/'/g, "''") + "'";
}

function emitBool(ctx: EmitCtx, value: boolean): string {
  if (ctx.spec.booleanLiteral === "numeric") return value ? "1" : "0";
  return value ? "TRUE" : "FALSE";
}

function emitColumn(ctx: EmitCtx, name: string, table: string | null): string {
  if (table !== null && table !== "") {
    return quoteIdent(ctx, table) + "." + quoteIdent(ctx, name);
  }
  return quoteIdent(ctx, name);
}

function emitExpr(ctx: EmitCtx, expr: NormExpr): string | null {
  switch (expr.kind) {
    case "column": {
      const col = expr.column;
      if (col === undefined) return null;
      return emitColumn(ctx, col.name, col.table);
    }
    case "string":
      return expr.stringValue !== undefined ? escapeString(ctx, expr.stringValue) : null;
    case "number":
      return expr.numberValue !== undefined ? String(expr.numberValue) : null;
    case "boolean":
      return expr.booleanValue !== undefined ? emitBool(ctx, expr.booleanValue) : null;
    case "null":
      return "NULL";
    case "star":
      return "*";
    case "aggregate": {
      const agg = expr.aggregate;
      if (agg === undefined) return null;
      const inner = agg.column === null ? "*" : emitColumn(ctx, agg.column.name, agg.column.table);
      const distinct = agg.distinct ? "DISTINCT " : "";
      return `${agg.func}(${distinct}${inner})`;
    }
    default:
      return null;
  }
}

function emitCondition(ctx: EmitCtx, cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = emitExpr(ctx, cond.left);
      const right = emitExpr(ctx, cond.right);
      if (left === null || right === null) return null;
      const op = cond.operator === "<>" ? "<>" : cond.operator;
      if (cond.right.kind === "null") return `${left} IS NULL`;
      if (cond.left.kind === "null") return `${right} IS NULL`;
      return `${left} ${op} ${right}`;
    }
    case "logical": {
      const left = emitCondition(ctx, cond.left);
      const right = emitCondition(ctx, cond.right);
      if (left === null || right === null) return null;
      return `(${left} ${cond.operator} ${right})`;
    }
    case "not": {
      const inner = emitCondition(ctx, cond.expr);
      if (inner === null) return null;
      return `NOT (${inner})`;
    }
    case "like": {
      const col = emitColumn(ctx, cond.column.name, cond.column.table);
      const neg = cond.negated ? "NOT " : "";
      return `${col} ${neg}LIKE ${escapeString(ctx, cond.pattern)}`;
    }
    case "in": {
      const col = emitColumn(ctx, cond.column.name, cond.column.table);
      const values = cond.values.map((v) => emitExpr(ctx, v)).filter((v): v is string => v !== null);
      if (values.length !== cond.values.length) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${col} ${neg}IN (${values.join(", ")})`;
    }
    case "between": {
      const col = emitColumn(ctx, cond.column.name, cond.column.table);
      const low = emitExpr(ctx, cond.low);
      const high = emitExpr(ctx, cond.high);
      if (low === null || high === null) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${col} ${neg}BETWEEN ${low} AND ${high}`;
    }
    case "is-null": {
      const col = emitColumn(ctx, cond.column.name, cond.column.table);
      return `${col} IS ${cond.negated ? "NOT " : ""}NULL`;
    }
    default:
      return null;
  }
}

function emitSelectItems(ctx: EmitCtx, select: NormalizedSelect): string | null {
  const parts: string[] = [];
  for (const item of select.items) {
    const expr = emitExpr(ctx, item.expr);
    if (expr === null) return null;
    parts.push(item.alias !== null ? `${expr} AS ${quoteIdent(ctx, item.alias)}` : expr);
  }
  if (parts.length === 0) return "*";
  return parts.join(", ");
}

function emitFrom(ctx: EmitCtx, select: NormalizedSelect): string | null {
  const base = select.from.base;
  const baseName =
    base.schema !== null && base.schema !== ""
      ? quoteIdent(ctx, base.schema) + "." + quoteIdent(ctx, base.table)
      : quoteIdent(ctx, base.table);
  let out = base.alias !== null ? `${baseName} AS ${quoteIdent(ctx, base.alias)}` : baseName;

  for (const join of select.from.joins) {
    const jt =
      join.table.schema !== null && join.table.schema !== ""
        ? quoteIdent(ctx, join.table.schema) + "." + quoteIdent(ctx, join.table.table)
        : quoteIdent(ctx, join.table.table);
    const jtAlias = join.table.alias !== null ? `${jt} AS ${quoteIdent(ctx, join.table.alias)}` : jt;
    const kw =
      join.kind === "inner" ? "INNER JOIN"
      : join.kind === "left" ? "LEFT JOIN"
      : join.kind === "right" ? "RIGHT JOIN"
      : join.kind === "full" ? "FULL JOIN"
      : join.kind === "cross" ? "CROSS JOIN"
      : "NATURAL JOIN";
    if (join.on !== null) {
      const on = emitCondition(ctx, join.on);
      if (on === null) return null;
      out += ` ${kw} ${jtAlias} ON ${on}`;
    } else {
      out += ` ${kw} ${jtAlias}`;
    }
  }
  return out;
}

function emitLimitOffset(ctx: EmitCtx, limit: number | null, offset: number | null): string {
  switch (ctx.spec.limitOffset) {
    case "limit-comma": {
      if (limit !== null && offset !== null) return ` LIMIT ${offset}, ${limit}`;
      if (limit !== null) return ` LIMIT ${limit}`;
      if (offset !== null) return ` LIMIT ${offset}, 18446744073709551615`;
      return "";
    }
    case "top":
      return offset !== null ? ` OFFSET ${offset} ROWS` : "";
    case "fetch-first": {
      let out = "";
      if (offset !== null) out += ` OFFSET ${offset} ROWS`;
      if (limit !== null) out += ` FETCH FIRST ${limit} ROWS ONLY`;
      return out;
    }
    case "rownum":
      return limit !== null ? ` FETCH FIRST ${limit} ROWS ONLY` : "";
    case "limit-offset":
    default: {
      let out = "";
      if (limit !== null) out += ` LIMIT ${limit}`;
      if (offset !== null) out += ` OFFSET ${offset}`;
      return out;
    }
  }
}

function emitTopPrefix(ctx: EmitCtx, select: NormalizedSelect): string {
  if (ctx.spec.limitOffset === "top" && select.limit.offset === null && select.limit.limit !== null) {
    return `TOP ${select.limit.limit} `;
  }
  return "";
}

function emitSelect(ctx: EmitCtx, select: NormalizedSelect): SqlEmitOutput {
  const items = emitSelectItems(ctx, select);
  if (items === null) {
    return {
      ok: false,
      reasons: [unsupportedReason(ctx.dialect, "SELECT list contains an expression this dialect cannot emit.")],
    };
  }
  const from = emitFrom(ctx, select);
  if (from === null) {
    return {
      ok: false,
      reasons: [unsupportedReason(ctx.dialect, "FROM clause contains a condition this dialect cannot emit.")],
    };
  }
  const distinct = select.distinct ? "DISTINCT " : "";
  let sql = `SELECT ${distinct}${emitTopPrefix(ctx, select)}${items} FROM ${from}`;

  if (select.where !== null) {
    const where = emitCondition(ctx, select.where);
    if (where === null) {
      return { ok: false, reasons: [unsupportedReason(ctx.dialect, "WHERE clause contains an unsupported condition.")] };
    }
    sql += ` WHERE ${where}`;
  }

  if (select.groupBy.length > 0) {
    sql += ` GROUP BY ${select.groupBy.map((c) => emitColumn(ctx, c.name, c.table)).join(", ")}`;
  }

  if (select.having !== null) {
    const having = emitCondition(ctx, select.having);
    if (having === null) {
      return { ok: false, reasons: [unsupportedReason(ctx.dialect, "HAVING clause contains an unsupported condition.")] };
    }
    sql += ` HAVING ${having}`;
  }

  if (select.orderBy.length > 0) {
    sql += ` ORDER BY ${select.orderBy
      .map((o) => `${emitColumn(ctx, o.column.name, o.column.table)} ${o.direction}`)
      .join(", ")}`;
  }

  sql += emitLimitOffset(ctx, select.limit.limit, select.limit.offset);
  return { ok: true, output: `${sql};` };
}

function emitInsert(ctx: EmitCtx, insert: NormalizedInsert): SqlEmitOutput {
  const table = emitTableName(ctx, insert.table);
  const cols = insert.columns.map((c) => quoteIdent(ctx, c)).join(", ");
  const rows = insert.values.map((row) => {
    const vals = row.map((v) => emitExpr(ctx, v));
    if (vals.some((v) => v === null)) return null;
    return `(${vals.join(", ")})`;
  });
  if (rows.some((r) => r === null)) {
    return { ok: false, reasons: [unsupportedReason(ctx.dialect, "INSERT values contain an unsupported expression.")] };
  }
  let sql = `INSERT INTO ${table} (${cols}) VALUES ${rows.join(", ")}`;
  if (insert.onConflict === "nothing") {
    sql += " ON CONFLICT DO NOTHING";
  } else if (insert.onConflict === "update" && insert.onConflictAssignments !== null) {
    const sets = insert.onConflictAssignments
      .map((a) => `${quoteIdent(ctx, a.column.name)} = ${emitExpr(ctx, a.value) ?? "EXCLUDED." + quoteIdent(ctx, a.column.name)}`)
      .join(", ");
    sql += ` ON CONFLICT DO UPDATE SET ${sets}`;
  }
  return { ok: true, output: `${sql};` };
}

function emitUpsert(ctx: EmitCtx, upsert: NormalizedUpsert): SqlEmitOutput {
  const table = emitTableName(ctx, upsert.table);
  const cols = upsert.columns.map((c) => quoteIdent(ctx, c)).join(", ");
  const vals = upsert.values.map((v) => emitExpr(ctx, v));
  if (vals.some((v) => v === null)) {
    return { ok: false, reasons: [unsupportedReason(ctx.dialect, "UPSERT values contain an unsupported expression.")] };
  }
  const conflict = upsert.conflictTarget.map((c) => quoteIdent(ctx, c)).join(", ");
  const sets = upsert.assignments
    .map((a) => `${quoteIdent(ctx, a.column.name)} = ${emitExpr(ctx, a.value) ?? "EXCLUDED." + quoteIdent(ctx, a.column.name)}`)
    .join(", ");
  const sql = `INSERT INTO ${table} (${cols}) VALUES (${vals.join(", ")}) ON CONFLICT (${conflict}) DO UPDATE SET ${sets}`;
  return { ok: true, output: `${sql};` };
}

function emitUpdate(ctx: EmitCtx, update: NormalizedUpdate): SqlEmitOutput {
  const table = emitTableName(ctx, update.table);
  const sets = update.assignments.map((a) => {
    const value = emitExpr(ctx, a.value);
    if (value === null) return null;
    return `${quoteIdent(ctx, a.column.name)} = ${value}`;
  });
  if (sets.some((s) => s === null)) {
    return { ok: false, reasons: [unsupportedReason(ctx.dialect, "UPDATE assignments contain an unsupported expression.")] };
  }
  let sql = `UPDATE ${table} SET ${sets.join(", ")}`;
  if (update.where !== null) {
    const where = emitCondition(ctx, update.where);
    if (where === null) {
      return { ok: false, reasons: [unsupportedReason(ctx.dialect, "UPDATE WHERE contains an unsupported condition.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};` };
}

function emitDelete(ctx: EmitCtx, del: NormalizedDelete): SqlEmitOutput {
  const table = emitTableName(ctx, del.table);
  let sql = `DELETE FROM ${table}`;
  if (del.where !== null) {
    const where = emitCondition(ctx, del.where);
    if (where === null) {
      return { ok: false, reasons: [unsupportedReason(ctx.dialect, "DELETE WHERE contains an unsupported condition.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};` };
}

function emitTruncate(ctx: EmitCtx, tr: NormalizedTruncate): SqlEmitOutput {
  const table = emitTableName(ctx, tr.table);
  let sql = `TRUNCATE TABLE ${table}`;
  if (tr.restartIdentity) sql += " RESTART IDENTITY";
  if (tr.cascade) sql += " CASCADE";
  return { ok: true, output: `${sql};` };
}

function emitCreateTable(ctx: EmitCtx, ct: NormalizedCreateTable): SqlEmitOutput {
  const table = emitTableName(ctx, ct.table);
  const defs: string[] = ct.columns.map((c) => {
    const parts: string[] = [quoteIdent(ctx, c.name)];
    if (c.type !== null) parts.push(c.type);
    if (c.nullable === false) parts.push("NOT NULL");
    if (c.defaultValue !== null) {
      const def = emitExpr(ctx, c.defaultValue);
      if (def !== null) parts.push(`DEFAULT ${def}`);
    }
    return parts.join(" ");
  });
  if (ct.primaryKey.length > 0) {
    defs.push(`PRIMARY KEY (${ct.primaryKey.map((c) => quoteIdent(ctx, c)).join(", ")})`);
  }
  const ifNotExists = ct.ifNotExists ? "IF NOT EXISTS " : "";
  const sql = `CREATE TABLE ${ifNotExists}${table} (${defs.join(", ")})`;
  return { ok: true, output: `${sql};` };
}

function emitAlterTable(ctx: EmitCtx, at: NormalizedAlterTable): SqlEmitOutput {
  const table = emitTableName(ctx, at.table);
  const clauses: string[] = [];
  for (const c of at.addColumns) {
    const parts = [quoteIdent(ctx, c.name)];
    if (c.type !== null) parts.push(c.type);
    if (c.nullable === false) parts.push("NOT NULL");
    clauses.push(`ADD COLUMN ${parts.join(" ")}`);
  }
  for (const c of at.dropColumns) {
    clauses.push(`DROP COLUMN ${quoteIdent(ctx, c)}`);
  }
  if (at.renameTo !== null) {
    clauses.push(`RENAME TO ${quoteIdent(ctx, at.renameTo)}`);
  }
  if (clauses.length === 0) {
    return { ok: false, reasons: [unsupportedReason(ctx.dialect, "ALTER TABLE has no supported clauses.")] };
  }
  return { ok: true, output: `ALTER TABLE ${table} ${clauses.join(", ")};` };
}

function emitDropTable(ctx: EmitCtx, dt: NormalizedDropTable): SqlEmitOutput {
  const table = emitTableName(ctx, dt.table);
  const ifExists = dt.ifExists ? "IF EXISTS " : "";
  const cascade = dt.cascade ? " CASCADE" : "";
  return { ok: true, output: `DROP TABLE ${ifExists}${table}${cascade};` };
}

function emitCreateIndex(ctx: EmitCtx, ci: NormalizedCreateIndex): SqlEmitOutput {
  const unique = ci.unique ? "UNIQUE " : "";
  const ifNotExists = ci.ifNotExists ? "IF NOT EXISTS " : "";
  const name = ci.name !== null ? quoteIdent(ctx, ci.name) + " " : "";
  const table = emitTableName(ctx, ci.table);
  const cols = ci.columns
    .map((c) => quoteIdent(ctx, c.column.name) + (c.direction !== null ? ` ${c.direction}` : ""))
    .join(", ");
  return { ok: true, output: `CREATE ${unique}INDEX ${ifNotExists}${name}ON ${table} (${cols});` };
}

function emitDropIndex(ctx: EmitCtx, di: NormalizedDropIndex): SqlEmitOutput {
  const ifExists = di.ifExists ? "IF EXISTS " : "";
  return { ok: true, output: `DROP INDEX ${ifExists}${quoteIdent(ctx, di.name)};` };
}

function emitCreateView(ctx: EmitCtx, cv: NormalizedCreateView): SqlEmitOutput {
  const inner = emitSelect(ctx, cv.select);
  if (!inner.ok) return inner;
  const orReplace = cv.orReplace ? "OR REPLACE " : "";
  const name =
    cv.schema !== null && cv.schema !== ""
      ? quoteIdent(ctx, cv.schema) + "." + quoteIdent(ctx, cv.name)
      : quoteIdent(ctx, cv.name);
  return { ok: true, output: `CREATE ${orReplace}VIEW ${name} AS ${inner.output}` };
}

function emitDropView(ctx: EmitCtx, dv: NormalizedDropView): SqlEmitOutput {
  const ifExists = dv.ifExists ? "IF EXISTS " : "";
  const name =
    dv.schema !== null && dv.schema !== ""
      ? quoteIdent(ctx, dv.schema) + "." + quoteIdent(ctx, dv.name)
      : quoteIdent(ctx, dv.name);
  return { ok: true, output: `DROP VIEW ${ifExists}${name};` };
}

function emitTableName(ctx: EmitCtx, ref: { table: string; schema: string | null }): string {
  return ref.schema !== null && ref.schema !== ""
    ? quoteIdent(ctx, ref.schema) + "." + quoteIdent(ctx, ref.table)
    : quoteIdent(ctx, ref.table);
}

function unsupportedReason(target: DialectId, message: string): Reason {
  return {
    code: "SQL_EMIT_UNSUPPORTED",
    severity: "error",
    construct: "sql-emit",
    target,
    message,
  };
}

export function emitSqlStatement(dialect: DialectId, statement: NormalizedStatement): SqlEmitOutput {
  const spec = SQL_EMIT_SPEC[dialect];
  const ctx: EmitCtx = { spec, dialect };
  switch (statement.kind) {
    case "select":
      return emitSelect(ctx, statement.select);
    case "insert":
      return emitInsert(ctx, statement.insert);
    case "upsert":
      return emitUpsert(ctx, statement.upsert);
    case "update":
      return emitUpdate(ctx, statement.update);
    case "delete":
      return emitDelete(ctx, statement.delete);
    case "truncate":
      return emitTruncate(ctx, statement.truncate);
    case "create-table":
      return emitCreateTable(ctx, statement.createTable);
    case "alter-table":
      return emitAlterTable(ctx, statement.alterTable);
    case "drop-table":
      return emitDropTable(ctx, statement.dropTable);
    case "create-index":
      return emitCreateIndex(ctx, statement.createIndex);
    case "drop-index":
      return emitDropIndex(ctx, statement.dropIndex);
    case "create-view":
      return emitCreateView(ctx, statement.createView);
    case "drop-view":
      return emitDropView(ctx, statement.dropView);
    default:
      return {
        ok: false,
        reasons: [unsupportedReason(dialect, "This statement kind is not supported by the SQL emitter.")],
      };
  }
}