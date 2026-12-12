import type {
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

export interface AqlEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface AqlEmitError {
  ok: false;
  reasons: Reason[];
}

export type AqlEmitOutput = AqlEmitResult | AqlEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => AqlEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "AQL_UNSUPPORTED",
    severity: "error",
    construct,
    target: "arangodb-aql",
    message,
    workaround,
  };
}

function escapeString(value: string): string {
  return JSON.stringify(value);
}

function exprAql(expr: NormExpr): string | null {
  switch (expr.kind) {
    case "column":
      return expr.column !== undefined ? `doc.${expr.column.name}` : null;
    case "string":
      return expr.stringValue !== undefined ? escapeString(expr.stringValue) : null;
    case "number":
      return expr.numberValue !== undefined ? String(expr.numberValue) : null;
    case "boolean":
      return expr.booleanValue !== undefined ? (expr.booleanValue ? "true" : "false") : null;
    case "null":
      return "null";
    case "star":
      return "doc";
    case "aggregate": {
      const agg = expr.aggregate;
      if (agg === undefined) return null;
      const inner = agg.column === null ? "1" : `doc.${agg.column.name}`;
      const fn =
        agg.func === "COUNT" ? "LENGTH"
        : agg.func === "SUM" ? "SUM"
        : agg.func === "AVG" ? "AVERAGE"
        : agg.func === "MIN" ? "MIN"
        : "MAX";
      return `${fn}(${inner})`;
    }
    default:
      return null;
  }
}

function conditionAql(cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = exprAql(cond.left);
      const right = exprAql(cond.right);
      if (left === null || right === null) return null;
      const op = cond.operator === "<>" ? "!=" : cond.operator;
      return `${left} ${op} ${right}`;
    }
    case "logical": {
      const left = conditionAql(cond.left);
      const right = conditionAql(cond.right);
      if (left === null || right === null) return null;
      return `(${left} ${cond.operator} ${right})`;
    }
    case "not": {
      const inner = conditionAql(cond.expr);
      return inner === null ? null : `NOT (${inner})`;
    }
    case "like": {
      const pattern = cond.pattern.replace(/%/g, "%").replace(/_/g, "?");
      return `LIKE(doc.${cond.column.name}, ${escapeString(pattern)})`;
    }
    case "in": {
      const values = cond.values.map(exprAql);
      if (values.some((v) => v === null)) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${neg}doc.${cond.column.name} IN [${values.join(", ")}]`;
    }
    case "between": {
      const low = exprAql(cond.low);
      const high = exprAql(cond.high);
      if (low === null || high === null) return null;
      return `doc.${cond.column.name} >= ${low} AND doc.${cond.column.name} <= ${high}`;
    }
    case "is-null": {
      const neg = cond.negated ? "!=" : "==";
      return `doc.${cond.column.name} ${neg} null`;
    }
    default:
      return null;
  }
}

function emitSelect(select: NormalizedSelect): AqlEmitOutput {
  const collection = select.from.base.table;
  const variable = select.from.base.alias ?? "doc";
  const notes: Note[] = [];

  let query = `FOR ${variable} IN ${collection}`;

  if (select.where !== null) {
    const where = conditionAql(select.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed in AQL.")] };
    }
    query += `\n  FILTER ${where}`;
  }

  if (select.orderBy.length > 0) {
    query += `\n  SORT ${select.orderBy.map((o) => `${variable}.${o.column.name} ${o.direction}`).join(", ")}`;
  }

  if (select.limit.limit !== null) {
    const offset = select.limit.offset ?? 0;
    query += `\n  LIMIT ${offset}, ${select.limit.limit}`;
  } else if (select.limit.offset !== null) {
    query += `\n  LIMIT ${select.limit.offset}, 2147483647`;
  }

  const hasAggregate = select.items.some((i) => i.expr.kind === "aggregate");
  if (hasAggregate) {
    const groupKeys: Record<string, string> = {};
    for (const col of select.groupBy) groupKeys[col.name] = `${variable}.${col.name}`;
    const aggFields: Record<string, string> = {};
    for (const item of select.items) {
      if (item.expr.kind === "aggregate" && item.expr.aggregate !== undefined) {
        const alias = item.alias ?? item.expr.aggregate.func.toLowerCase();
        aggFields[alias] = exprAql(item.expr) ?? "0";
      }
    }
    const collectBody = [
      ...Object.entries(groupKeys).map(([k, v]) => `${k}: ${v}`),
      ...Object.entries(aggFields).map(([k, v]) => `${k}: ${v}`),
    ].join(", ");
    query += `\n  COLLECT ${Object.entries(groupKeys).map(([k, v]) => `${k} = ${v}`).join(", ")}`;
    query += `\n  RETURN { ${collectBody} }`;
  } else {
    const returnClause =
      select.items.length === 1 && select.items[0]?.expr.kind === "star"
        ? variable
        : `{ ${select.items
            .map((i) => {
              const e = exprAql(i.expr);
              if (e === null) return null;
              const alias = i.alias ?? (i.expr.column?.name ?? "value");
              return `${alias}: ${e}`;
            })
            .filter((p): p is string => p !== null)
            .join(", ")} }`;
    query += `\n  RETURN ${returnClause}`;
  }

  return { ok: true, output: `${query}`, notes };
}

function emitInsert(insert: NormalizedInsert): AqlEmitOutput {
  const rows = insert.values.map((row) => {
    const doc = row.map((value, idx) => {
      const col = insert.columns[idx];
      const v = exprAql(value);
      if (col === undefined || v === null) return null;
      return `${JSON.stringify(col)}: ${v}`;
    });
    if (doc.some((d) => d === null)) return null;
    return `{ ${doc.join(", ")} }`;
  });
  if (rows.some((r) => r === null)) {
    return { ok: false, reasons: [reason("insert", "AQL INSERT cannot express one of the values.")] };
  }
  const query = `FOR doc IN [${rows.join(", ")}]\n  INSERT doc INTO ${insert.table.table}`;
  return { ok: true, output: query, notes: [] };
}

function emitUpsert(upsert: NormalizedUpsert): AqlEmitOutput {
  const vals = upsert.values.map(exprAql);
  if (vals.some((v) => v === null)) {
    return { ok: false, reasons: [reason("upsert", "AQL UPSERT cannot express one of the values.")] };
  }
  const search = upsert.conflictTarget
    .map((key) => {
      const idx = upsert.columns.indexOf(key);
      const v = idx !== -1 ? exprAql(upsert.values[idx] ?? { kind: "null" }) : "null";
      return `${JSON.stringify(key)}: ${v}`;
    })
    .join(", ");
  const insertDoc = `{ ${upsert.columns.map((c, i) => `${JSON.stringify(c)}: ${vals[i]}`).join(", ")} }`;
  const updateDoc = `{ ${upsert.assignments.map((a) => `${JSON.stringify(a.column.name)}: ${exprAql(a.value) ?? "null"}`).join(", ")} }`;
  const query = `UPSERT { ${search} }\n  INSERT ${insertDoc}\n  UPDATE ${updateDoc}\n  IN ${upsert.table.table}`;
  return { ok: true, output: query, notes: [] };
}

function emitUpdate(update: NormalizedUpdate): AqlEmitOutput {
  const collection = update.table.table;
  const patch = `{ ${update.assignments.map((a) => `${JSON.stringify(a.column.name)}: ${exprAql(a.value) ?? "null"}`).join(", ")} }`;
  let query = `FOR doc IN ${collection}`;
  if (update.where !== null) {
    const where = conditionAql(update.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "This UPDATE WHERE clause cannot be expressed in AQL.")] };
    }
    query += `\n  FILTER ${where}`;
  }
  query += `\n  UPDATE doc WITH ${patch} IN ${collection}`;
  return { ok: true, output: query, notes: [] };
}

function emitDelete(del: NormalizedDelete): AqlEmitOutput {
  const collection = del.table.table;
  let query = `FOR doc IN ${collection}`;
  if (del.where !== null) {
    const where = conditionAql(del.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "This DELETE WHERE clause cannot be expressed in AQL.")] };
    }
    query += `\n  FILTER ${where}`;
  }
  query += `\n  REMOVE doc IN ${collection}`;
  return { ok: true, output: query, notes: [] };
}

function emitEnsureIndex(ci: import("../types").NormalizedCreateIndex): AqlEmitOutput {
  const fields = ci.columns.map((c) => `"${c.column.name}"`).join(", ");
  const opts = ci.unique ? `, { unique: true${ci.name !== null ? `, name: ${JSON.stringify(ci.name)}` : ""} }` : ci.name !== null ? `, { name: ${JSON.stringify(ci.name)} }` : "";
  const query = `db.${ci.table.table}.ensureIndex({ type: "persistent", fields: [${fields}]${opts} })`;
  return { ok: true, output: query, notes: [] };
}

function emitDropIndex(di: NormalizedDropIndex): AqlEmitOutput {
  const table = di.table !== null ? di.table.table : "<collection>";
  return { ok: true, output: `db.${table}.dropIndex(${JSON.stringify(di.name)})`, notes: [] };
}

export function translate(statement: NormalizedStatement): AqlEmitOutput {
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
      return emitEnsureIndex(statement.createIndex);
    case "drop-index":
      return emitDropIndex(statement.dropIndex);
    case "truncate":
      return {
        ok: false,
        reasons: [reason("truncate", "AQL has no TRUNCATE. Use a full-collection REMOVE loop or truncate the collection via the API.", "Use collection.truncate() from arangosh.")],
      };
    case "create-table":
      return {
        ok: true,
        output: `db._create(${JSON.stringify(statement.createTable.table.table)})`,
        notes: [
          {
            code: "AQL_COLLECTION_ONLY",
            severity: "warn",
            construct: "create-table",
            target: "arangodb-aql",
            message: "ArangoDB collections are schema-less; column definitions are ignored.",
          },
        ],
      };
    case "alter-table":
    case "drop-table":
      return {
        ok: false,
        reasons: [reason(statement.kind, `ArangoDB manages ${statement.kind} via the collection API, not AQL.`)],
      };
    case "create-view":
    case "drop-view":
      return {
        ok: false,
        reasons: [reason(statement.kind, "ArangoDB views are defined via the arangosearch API, not AQL.")],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `ArangoDB AQL does not support ${statement.kind} statements.`)] };
  }
}