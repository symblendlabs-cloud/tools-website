import type {
  NormalizedSelect,
  NormalizedStatement,
  Note,
  NormCondition,
  NormExpr,
  Reason,
} from "../types";

export interface FluxEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface FluxEmitError {
  ok: false;
  reasons: Reason[];
}

export type FluxEmitOutput = FluxEmitResult | FluxEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => FluxEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "FLUX_UNSUPPORTED",
    severity: "error",
    construct,
    target: "influxdb-flux",
    message,
    workaround,
  };
}

function escapeString(value: string): string {
  return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

function exprFlux(expr: NormExpr): string | null {
  switch (expr.kind) {
    case "column":
      return expr.column !== undefined ? `r.${expr.column.name}` : null;
    case "string":
      return expr.stringValue !== undefined ? escapeString(expr.stringValue) : null;
    case "number":
      return expr.numberValue !== undefined ? String(expr.numberValue) : null;
    case "boolean":
      return expr.booleanValue !== undefined ? (expr.booleanValue ? "true" : "false") : null;
    case "null":
      return "null";
    case "star":
      return "r";
    case "aggregate": {
      const agg = expr.aggregate;
      if (agg === undefined) return null;
      const inner = agg.column === null ? "r._value" : `r.${agg.column.name}`;
      const fn =
        agg.func === "COUNT" ? "count"
        : agg.func === "SUM" ? "sum"
        : agg.func === "AVG" ? "mean"
        : agg.func === "MIN" ? "min"
        : "max";
      return `${fn}(column: ${inner})`;
    }
    default:
      return null;
  }
}

function conditionFlux(cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = exprFlux(cond.left);
      const right = exprFlux(cond.right);
      if (left === null || right === null) return null;
      const op = cond.operator === "=" ? "==" : cond.operator === "<>" ? "!=" : cond.operator;
      return `${left} ${op} ${right}`;
    }
    case "logical": {
      const left = conditionFlux(cond.left);
      const right = conditionFlux(cond.right);
      if (left === null || right === null) return null;
      const op = cond.operator === "AND" ? "and" : "or";
      return `(${left} ${op} ${right})`;
    }
    case "not": {
      const inner = conditionFlux(cond.expr);
      return inner === null ? null : `not (${inner})`;
    }
    case "like": {
      const pattern = "^" + cond.pattern.replace(/%/g, ".*").replace(/_/g, ".") + "$";
      const neg = cond.negated ? "not " : "";
      return `${neg}r.${cond.column.name} =~ /${pattern}/`;
    }
    case "in": {
      const values = cond.values.map(exprFlux);
      if (values.some((v) => v === null)) return null;
      const neg = cond.negated ? "not " : "";
      return `${neg}contains(value: r.${cond.column.name}, set: [${values.join(", ")}])`;
    }
    case "between": {
      const low = exprFlux(cond.low);
      const high = exprFlux(cond.high);
      if (low === null || high === null) return null;
      return `(r.${cond.column.name} >= ${low} and r.${cond.column.name} <= ${high})`;
    }
    case "is-null": {
      const neg = cond.negated ? "!=" : "==";
      return `r.${cond.column.name} ${neg} null`;
    }
    default:
      return null;
  }
}

function emitSelect(select: NormalizedSelect): FluxEmitOutput {
  const notes: Note[] = [];
  const bucket = select.from.base.schema ?? "bucket";
  const measurement = select.from.base.table;

  let query = `from(bucket: ${escapeString(bucket)})`;

  const rangeFrom = "start: -1d";
  query += `\n  |> range(${rangeFrom})`;
  notes.push({
    code: "FLUX_RANGE_PLACEHOLDER",
    severity: "warn",
    construct: "range",
    target: "influxdb-flux",
    message: "A placeholder range(start: -1d) was emitted; adjust to your actual time window.",
  });

  query += `\n  |> filter(fn: (r) => r._measurement == ${escapeString(measurement)}`;

  if (select.where !== null) {
    const where = conditionFlux(select.where);
    if (where === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed as a Flux filter function.")] };
    }
    query += ` and ${where}`;
  }
  query += `)`;

  if (select.limit.limit !== null) {
    query += `\n  |> limit(n: ${select.limit.limit})`;
  }

  const hasAggregate = select.items.some((i) => i.expr.kind === "aggregate");
  if (hasAggregate) {
    const agg = select.items.find((i) => i.expr.kind === "aggregate");
    if (agg !== undefined && agg.expr.kind === "aggregate" && agg.expr.aggregate !== undefined) {
      const fn =
        agg.expr.aggregate.func === "COUNT" ? "count"
        : agg.expr.aggregate.func === "SUM" ? "sum"
        : agg.expr.aggregate.func === "AVG" ? "mean"
        : agg.expr.aggregate.func === "MIN" ? "min"
        : "max";
      query += `\n  |> ${fn}()`;
    }
  }

  if (select.orderBy.length > 0) {
    query += `\n  |> sort(columns: [${select.orderBy.map((o) => escapeString(o.column.name)).join(", ")}], desc: ${select.orderBy[0]?.direction === "DESC" ? "true" : "false"})`;
  }

  return { ok: true, output: query, notes };
}

export function translate(statement: NormalizedStatement): FluxEmitOutput {
  switch (statement.kind) {
    case "select":
      return emitSelect(statement.select);
    case "insert":
    case "upsert":
    case "update":
    case "delete":
    case "truncate":
      return {
        ok: false,
        reasons: [reason(statement.kind, "Flux in this tool is read-only; writes are performed via the InfluxDB write API or line protocol.", "Use the InfluxDB write API or influx write CLI.")],
      };
    case "create-table":
    case "alter-table":
    case "drop-table":
    case "create-index":
    case "drop-index":
    case "create-view":
    case "drop-view":
      return {
        ok: false,
        reasons: [reason(statement.kind, "InfluxDB has no schema DDL in this tool; buckets and retention policies are managed via the API.", "Use influx bucket create or the API.")],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `InfluxDB Flux does not support ${statement.kind} statements.`)] };
  }
}