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

export interface CypherEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface CypherEmitError {
  ok: false;
  reasons: Reason[];
}

export type CypherEmitOutput = CypherEmitResult | CypherEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => CypherEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "CYPHER_UNSUPPORTED",
    severity: "error",
    construct,
    target: "neo4j-cypher",
    message,
    workaround,
  };
}

function escapeString(value: string): string {
  return "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
}

function exprCypher(expr: NormExpr): string | null {
  switch (expr.kind) {
    case "column":
      return expr.column !== undefined ? `n.${expr.column.name}` : null;
    case "string":
      return expr.stringValue !== undefined ? escapeString(expr.stringValue) : null;
    case "number":
      return expr.numberValue !== undefined ? String(expr.numberValue) : null;
    case "boolean":
      return expr.booleanValue !== undefined ? (expr.booleanValue ? "true" : "false") : null;
    case "null":
      return "null";
    case "star":
      return "n";
    case "aggregate": {
      const agg = expr.aggregate;
      if (agg === undefined) return null;
      const inner = agg.column === null ? "*" : `n.${agg.column.name}`;
      return `${agg.func}(${inner})`;
    }
    default:
      return null;
  }
}

function conditionCypher(cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = exprCypher(cond.left);
      const right = exprCypher(cond.right);
      if (left === null || right === null) return null;
      const op = cond.operator === "<>" ? "<>" : cond.operator;
      return `${left} ${op} ${right}`;
    }
    case "logical": {
      const left = conditionCypher(cond.left);
      const right = conditionCypher(cond.right);
      if (left === null || right === null) return null;
      return `(${left} ${cond.operator} ${right})`;
    }
    case "not": {
      const inner = conditionCypher(cond.expr);
      return inner === null ? null : `NOT (${inner})`;
    }
    case "like": {
      const pattern = cond.pattern.replace(/%/g, ".*");
      const neg = cond.negated ? "NOT " : "";
      return `${neg}n.${cond.column.name} =~ ${escapeString("^" + pattern + "$")}`;
    }
    case "in": {
      const values = cond.values.map(exprCypher);
      if (values.some((v) => v === null)) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${neg}n.${cond.column.name} IN [${values.join(", ")}]`;
    }
    case "between": {
      const low = exprCypher(cond.low);
      const high = exprCypher(cond.high);
      if (low === null || high === null) return null;
      const neg = cond.negated ? "NOT " : "";
      return `${neg}(n.${cond.column.name} >= ${low} AND n.${cond.column.name} <= ${high})`;
    }
    case "is-null": {
      const neg = cond.negated ? "NOT " : "";
      return `n.${cond.column.name} IS ${neg}NULL`;
    }
    default:
      return null;
  }
}

function labelOf(select: NormalizedSelect): string {
  return select.from.base.table;
}

function emitSelect(select: NormalizedSelect): CypherEmitOutput {
  const label = labelOf(select);
  const notes: Note[] = [];
  let query = `MATCH (n:${label})`;

  if (select.where !== null) {
    const where = conditionCypher(select.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed in Cypher.")] };
    }
    query += `\nWHERE ${where}`;
  }

  const hasAggregate = select.items.some((i) => i.expr.kind === "aggregate") || select.groupBy.length > 0;

  if (hasAggregate) {
    const groupKeys = select.groupBy.map((c) => `n.${c.name}`);
    const aggParts = select.items
      .filter((i) => i.expr.kind === "aggregate" && i.expr.aggregate !== undefined)
      .map((i) => {
        const agg = i.expr.aggregate;
        if (agg === undefined) return null;
        const alias = i.alias ?? agg.func.toLowerCase();
        const inner = agg.column === null ? "*" : `n.${agg.column.name}`;
        return `${alias}: ${agg.func}(${inner})`;
      })
      .filter((p): p is string => p !== null);
    const returnParts = [...groupKeys, ...aggParts].join(", ");
    query += `\nRETURN ${returnParts}`;
    if (select.groupBy.length > 0) {
      notes.push({
        code: "CYPHER_GROUPING",
        severity: "warn",
        construct: "group-by",
        target: "neo4j-cypher",
        message: "Cypher groups implicitly; the GROUP BY columns are added to the RETURN clause.",
      });
    }
  } else {
    const returnClause =
      select.items.length === 1 && select.items[0]?.expr.kind === "star"
        ? "n"
        : select.items
            .map((i) => {
              const e = exprCypher(i.expr);
              if (e === null) return null;
              return i.alias !== null ? `${e} AS ${i.alias}` : e;
            })
            .filter((p): p is string => p !== null)
            .join(", ");
    query += `\nRETURN ${returnClause === "" ? "n" : returnClause}`;
  }

  if (select.orderBy.length > 0) {
    query += `\nORDER BY ${select.orderBy.map((o) => `n.${o.column.name} ${o.direction}`).join(", ")}`;
  }
  if (select.limit.offset !== null) query += `\nSKIP ${select.limit.offset}`;
  if (select.limit.limit !== null) query += `\nLIMIT ${select.limit.limit}`;

  return { ok: true, output: `${query};`, notes };
}

function emitCreate(insert: NormalizedInsert): CypherEmitOutput {
  const label = insert.table.table;
  const rows = insert.values.map((row) => {
    const props = row.map((value, idx) => {
      const col = insert.columns[idx];
      const v = exprCypher(value);
      if (col === undefined || v === null) return null;
      return `${col}: ${v}`;
    });
    if (props.some((p) => p === null)) return null;
    return `CREATE (n:${label} { ${props.join(", ")} })`;
  });
  if (rows.some((r) => r === null)) {
    return { ok: false, reasons: [reason("insert", "Cypher CREATE cannot express one of the property values.")] };
  }
  return { ok: true, output: `${rows.join("\n")};`, notes: [] };
}

function emitMerge(upsert: NormalizedUpsert): CypherEmitOutput {
  const label = upsert.table.table;
  const matchProps = upsert.conflictTarget
    .map((key) => {
      const idx = upsert.columns.indexOf(key);
      const v = idx !== -1 ? exprCypher(upsert.values[idx] ?? { kind: "null" }) : "null";
      return `${key}: ${v}`;
    })
    .join(", ");
  const setProps = upsert.assignments
    .map((a) => `n.${a.column.name} = ${exprCypher(a.value) ?? "null"}`)
    .join(", ");
  const createProps = upsert.columns.map((c, i) => `${c}: ${exprCypher(upsert.values[i] ?? { kind: "null" })}`).join(", ");
  const query = `MERGE (n:${label} { ${matchProps} })\nON CREATE SET ${createProps
    .split(", ")
    .map((p) => `n.${p}`)
    .join(", ")}\nON MATCH SET ${setProps}`;
  return { ok: true, output: `${query};`, notes: [] };
}

function emitUpdate(update: NormalizedUpdate): CypherEmitOutput {
  const label = update.table.table;
  let query = `MATCH (n:${label})`;
  if (update.where !== null) {
    const where = conditionCypher(update.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "This UPDATE WHERE clause cannot be expressed in Cypher.")] };
    }
    query += `\nWHERE ${where}`;
  }
  const sets = update.assignments.map((a) => `n.${a.column.name} = ${exprCypher(a.value) ?? "null"}`).join(", ");
  query += `\nSET ${sets}`;
  return { ok: true, output: `${query};`, notes: [] };
}

function emitDelete(del: NormalizedDelete): CypherEmitOutput {
  const label = del.table.table;
  let query = `MATCH (n:${label})`;
  if (del.where !== null) {
    const where = conditionCypher(del.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "This DELETE WHERE clause cannot be expressed in Cypher.")] };
    }
    query += `\nWHERE ${where}`;
  }
  query += `\nDETACH DELETE n`;
  return { ok: true, output: `${query};`, notes: [] };
}

export function translate(statement: NormalizedStatement): CypherEmitOutput {
  switch (statement.kind) {
    case "select":
      return emitSelect(statement.select);
    case "insert":
      return emitCreate(statement.insert);
    case "upsert":
      return emitMerge(statement.upsert);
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
        reasons: [reason(statement.kind, `Neo4j ${statement.kind} is defined via Cypher schema commands (CREATE CONSTRAINT, CREATE INDEX) or the graph model, not this tool.`, "Use CREATE CONSTRAINT / CREATE INDEX directly.")],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `Neo4j Cypher does not support ${statement.kind} statements.`)] };
  }
}