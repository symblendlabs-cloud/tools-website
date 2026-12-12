import type {
  NormalizedCreateIndex,
  NormalizedCreateTable,
  NormalizedDelete,
  NormalizedDropIndex,
  NormalizedInsert,
  NormalizedSelect,
  NormalizedStatement,
  NormalizedTruncate,
  NormalizedUpdate,
  Note,
  NormCondition,
  NormExpr,
  Reason,
} from "../types";

export interface CqlEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface CqlEmitError {
  ok: false;
  reasons: Reason[];
}

export type CqlEmitOutput = CqlEmitResult | CqlEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => CqlEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "CQL_UNSUPPORTED",
    severity: "error",
    construct,
    target: "cassandra-cql",
    message,
    workaround,
  };
}

function escapeString(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

function ident(name: string): string {
  if (/^[a-z][a-z0-9_]*$/.test(name)) return name;
  return '"' + name.replace(/"/g, '""') + '"';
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
      return expr.booleanValue !== undefined ? (expr.booleanValue ? "true" : "false") : null;
    case "null":
      return "null";
    case "star":
      return "*";
    case "aggregate": {
      const agg = expr.aggregate;
      if (agg === undefined) return null;
      const inner = agg.column === null ? "*" : ident(agg.column.name);
      return `${agg.func}(${inner})`;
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
      return `${left} ${op} ${right}`;
    }
    case "logical": {
      const left = conditionSql(cond.left);
      const right = conditionSql(cond.right);
      if (left === null || right === null) return null;
      return `${left} ${cond.operator} ${right}`;
    }
    case "not": {
      const inner = conditionSql(cond.expr);
      return inner === null ? null : `NOT (${inner})`;
    }
    case "like":
      return null;
    case "in": {
      const values = cond.values.map(exprSql);
      if (values.some((v) => v === null)) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${ident(cond.column.name)} ${neg}IN (${values.join(", ")})`;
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

function emitSelect(select: NormalizedSelect): CqlEmitOutput {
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
    return { ok: false, reasons: [reason("select-list", "CQL SELECT cannot express one of the selected expressions.")] };
  }

  let sql = `SELECT ${items} FROM ${ident(select.from.base.table)}`;

  if (select.where !== null) {
    const where = conditionSql(select.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "CQL WHERE has restrictions (partition key required, no LIKE). This WHERE clause is not translatable.")] };
    }
    sql += ` WHERE ${where}`;
  }

  const notes: Note[] = [];
  if (select.orderBy.length > 0) {
    sql += ` ORDER BY ${select.orderBy
      .map((o) => `${ident(o.column.name)} ${o.direction}`)
      .join(", ")}`;
  } else {
    notes.push({
      code: "CQL_NO_ORDER",
      severity: "warn",
      construct: "order-by",
      target: "cassandra-cql",
      message: "CQL requires ORDER BY on clustering columns when present; verify clustering order.",
    });
  }

  if (select.limit.limit !== null) sql += ` LIMIT ${select.limit.limit}`;
  if (select.limit.offset !== null) {
    notes.push({
      code: "CQL_NO_OFFSET",
      severity: "warn",
      construct: "offset",
      target: "cassandra-cql",
      message: "CQL does not support OFFSET. Use pagingState or paging tokens instead.",
    });
  }

  return { ok: true, output: `${sql};`, notes };
}

function emitInsert(insert: NormalizedInsert): CqlEmitOutput {
  const rows = insert.values.map((row) => {
    const vals = row.map(exprSql);
    if (vals.some((v) => v === null)) return null;
    return `(${vals.join(", ")})`;
  });
  if (rows.some((r) => r === null)) {
    return { ok: false, reasons: [reason("insert", "CQL INSERT cannot express one of the values.")] };
  }
  const cols = insert.columns.map(ident).join(", ");
  const sql = `INSERT INTO ${ident(insert.table.table)} (${cols}) VALUES ${rows.join(", ")}`;
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitUpdate(update: NormalizedUpdate): CqlEmitOutput {
  const sets = update.assignments.map((a) => {
    const v = exprSql(a.value);
    return v === null ? null : `${ident(a.column.name)} = ${v}`;
  });
  if (sets.some((s) => s === null)) {
    return { ok: false, reasons: [reason("update", "CQL UPDATE cannot express one of the assigned values.")] };
  }
  let sql = `UPDATE ${ident(update.table.table)} SET ${sets.join(", ")}`;
  if (update.where !== null) {
    const where = conditionSql(update.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "CQL UPDATE requires a WHERE clause on the full primary key.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitDelete(del: NormalizedDelete): CqlEmitOutput {
  let sql = `DELETE FROM ${ident(del.table.table)}`;
  if (del.where !== null) {
    const where = conditionSql(del.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "CQL DELETE WHERE must reference the primary key.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitTruncate(tr: NormalizedTruncate): CqlEmitOutput {
  return { ok: true, output: `TRUNCATE ${ident(tr.table.table)};`, notes: [] };
}

function emitCreateTable(ct: NormalizedCreateTable): CqlEmitOutput {
  const defs = ct.columns.map((c) => {
    const parts = [ident(c.name), c.type ?? "text"];
    if (c.primaryKey) parts.push("PRIMARY KEY");
    return parts.join(" ");
  });
  if (ct.primaryKey.length > 0 && !ct.columns.some((c) => c.primaryKey)) {
    defs.push(`PRIMARY KEY (${ct.primaryKey.map(ident).join(", ")})`);
  }
  const ifNotExists = ct.ifNotExists ? "IF NOT EXISTS " : "";
  return {
    ok: true,
    output: `CREATE TABLE ${ifNotExists}${ident(ct.table.table)} (${defs.join(", ")});`,
    notes: [],
  };
}

function emitCreateIndex(ci: NormalizedCreateIndex): CqlEmitOutput {
  const ifNotExists = ci.ifNotExists ? "IF NOT EXISTS " : "";
  const name = ci.name !== null ? ident(ci.name) : `idx_${ci.table.table}`;
  const cols = ci.columns.map((c) => ident(c.column.name)).join(", ");
  return {
    ok: true,
    output: `CREATE INDEX ${ifNotExists}${name} ON ${ident(ci.table.table)} (${cols});`,
    notes: [],
  };
}

function emitDropIndex(di: NormalizedDropIndex): CqlEmitOutput {
  const ifExists = di.ifExists ? "IF EXISTS " : "";
  const table = di.table !== null ? ` ON ${ident(di.table.table)}` : "";
  return { ok: true, output: `DROP INDEX ${ifExists}${ident(di.name)}${table};`, notes: [] };
}

export function translate(statement: NormalizedStatement): CqlEmitOutput {
  switch (statement.kind) {
    case "select":
      return emitSelect(statement.select);
    case "insert":
      return emitInsert(statement.insert);
    case "update":
      return emitUpdate(statement.update);
    case "delete":
      return emitDelete(statement.delete);
    case "truncate":
      return emitTruncate(statement.truncate);
    case "create-table":
      return emitCreateTable(statement.createTable);
    case "create-index":
      return emitCreateIndex(statement.createIndex);
    case "drop-index":
      return emitDropIndex(statement.dropIndex);
    case "alter-table":
      return {
        ok: false,
        reasons: [reason("alter-table", "CQL does not support ALTER TABLE for adding/dropping columns.", "Redesign the table and migrate data.")],
      };
    case "drop-table":
      return { ok: true, output: `DROP TABLE ${statement.dropTable.ifExists ? "IF EXISTS " : ""}${ident(statement.dropTable.table.table)};`, notes: [] };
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
    case "create-view":
      return {
        ok: false,
        reasons: [reason("create-view", "CQL materialized views have strict partitioning rules and cannot be derived from arbitrary SELECTs.")],
      };
    case "drop-view":
      return { ok: true, output: `DROP MATERIALIZED VIEW ${statement.dropView.ifExists ? "IF EXISTS " : ""}${ident(statement.dropView.name)};`, notes: [] };
    default:
      return { ok: false, reasons: [reason(statement.kind, `Cassandra CQL does not support ${statement.kind} statements.`)] };
  }
}