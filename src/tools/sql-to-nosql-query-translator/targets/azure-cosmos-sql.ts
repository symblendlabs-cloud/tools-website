import type {
  NormalizedDelete,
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

export interface CosmosEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface CosmosEmitError {
  ok: false;
  reasons: Reason[];
}

export type CosmosEmitOutput = CosmosEmitResult | CosmosEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => CosmosEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "COSMOS_UNSUPPORTED",
    severity: "error",
    construct,
    target: "azure-cosmos-sql",
    message,
    workaround,
  };
}

function escapeString(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}

function ident(name: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return name;
  return `["${name.replace(/"/g, '\\"')}"]`;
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

function emitSelect(select: NormalizedSelect): CosmosEmitOutput {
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
    return { ok: false, reasons: [reason("select-list", "Cosmos SQL cannot express one of the selected expressions.")] };
  }

  let sql = `SELECT ${items} FROM ${ident(select.from.base.table)}`;

  if (select.where !== null) {
    const where = conditionSql(select.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "Cosmos SQL cannot express this WHERE condition.")] };
    }
    sql += ` WHERE ${where}`;
  }

  if (select.groupBy.length > 0) {
    sql += ` GROUP BY ${select.groupBy.map((c) => ident(c.name)).join(", ")}`;
  }
  if (select.orderBy.length > 0) {
    sql += ` ORDER BY ${select.orderBy.map((o) => `${ident(o.column.name)} ${o.direction}`).join(", ")}`;
  }
  if (select.limit.limit !== null || select.limit.offset !== null) {
    const off = select.limit.offset ?? 0;
    const lim = select.limit.limit ?? 1_000_000;
    sql += ` OFFSET ${off} LIMIT ${lim}`;
  }

  return { ok: true, output: `${sql};`, notes: [] };
}

function emitInsert(insert: NormalizedInsert): CosmosEmitOutput {
  const rows = insert.values.map((row) => {
    const vals = row.map(exprSql);
    if (vals.some((v) => v === null)) return null;
    return `{ ${insert.columns.map((c, i) => `${JSON.stringify(c)}: ${vals[i]}`).join(", ")} }`;
  });
  if (rows.some((r) => r === null)) {
    return { ok: false, reasons: [reason("insert", "Cosmos SQL cannot express one of the insert values.")] };
  }
  const sql = `INSERT INTO ${ident(insert.table.table)} ${rows.join(", ")}`;
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitUpsert(upsert: NormalizedUpsert): CosmosEmitOutput {
  const vals = upsert.values.map(exprSql);
  if (vals.some((v) => v === null)) {
    return { ok: false, reasons: [reason("upsert", "Cosmos SQL cannot express one of the upsert values.")] };
  }
  const doc = `{ ${upsert.columns.map((c, i) => `${JSON.stringify(c)}: ${vals[i]}`).join(", ")} }`;
  const sql = `UPSERT INTO ${ident(upsert.table.table)} ${doc}`;
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitUpdate(update: NormalizedUpdate): CosmosEmitOutput {
  const sets = update.assignments.map((a) => {
    const v = exprSql(a.value);
    return v === null ? null : `${ident(a.column.name)} = ${v}`;
  });
  if (sets.some((s) => s === null)) {
    return { ok: false, reasons: [reason("update", "Cosmos SQL cannot express one of the assigned values.")] };
  }
  let sql = `UPDATE ${ident(update.table.table)} SET ${sets.join(", ")}`;
  if (update.where !== null) {
    const where = conditionSql(update.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "Cosmos SQL cannot express this UPDATE WHERE condition.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};`, notes: [] };
}

function emitDelete(del: NormalizedDelete): CosmosEmitOutput {
  let sql = `DELETE FROM ${ident(del.table.table)}`;
  if (del.where !== null) {
    const where = conditionSql(del.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "Cosmos SQL cannot express this DELETE WHERE condition.")] };
    }
    sql += ` WHERE ${where}`;
  }
  return { ok: true, output: `${sql};`, notes: [] };
}

export function translate(statement: NormalizedStatement): CosmosEmitOutput {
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
        reasons: [reason(statement.kind, `Cosmos DB defines ${statement.kind} via the control-plane (ARM/SDK), not the SQL API.`, "Manage containers and indexes with the Azure SDK or ARM templates.")],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `Cosmos SQL does not support ${statement.kind} statements.`)] };
  }
}