import type {
  NormalizedSelect,
  NormalizedStatement,
  Note,
  NormCondition,
  NormExpr,
  Reason,
} from "../types";

export interface RedisEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface RedisEmitError {
  ok: false;
  reasons: Reason[];
}

export type RedisEmitOutput = RedisEmitResult | RedisEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => RedisEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "REDIS_UNSUPPORTED",
    severity: "error",
    construct,
    target: "redis",
    message,
    workaround,
  };
}

function escapeValue(value: string): string {
  return value.replace(/([\\{}|])/g, "\\$1");
}

function exprRedis(expr: NormExpr): string | null {
  switch (expr.kind) {
    case "string":
      return escapeValue(expr.stringValue ?? "");
    case "number":
      return expr.numberValue !== undefined ? String(expr.numberValue) : null;
    case "boolean":
      return expr.booleanValue !== undefined ? (expr.booleanValue ? "1" : "0") : null;
    case "null":
      return "\\null";
    case "column":
      return expr.column !== undefined ? `@${expr.column.name}:*` : null;
    default:
      return null;
  }
}

function conditionRedis(cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = cond.left;
      if (left.kind !== "column" || left.column === undefined) return null;
      const value = exprRedis(cond.right);
      if (value === null) return null;
      const field = `@${left.column.name}:`;
      switch (cond.operator) {
        case "=":
          return `(${field}${value})`;
        case "!=":
        case "<>":
          return `(-${field}${value})`;
        case "<":
          return `(${field}[-inf (${value}])`;
        case "<=":
          return `(${field}[-inf ${value}])`;
        case ">":
          return `(${field}[(${value} +inf])`;
        case ">=":
          return `(${field}[${value} +inf])`;
        default:
          return null;
      }
    }
    case "logical": {
      const left = conditionRedis(cond.left);
      const right = conditionRedis(cond.right);
      if (left === null || right === null) return null;
      return cond.operator === "AND" ? `(${left} ${right})` : `(${left} | ${right})`;
    }
    case "not": {
      const inner = conditionRedis(cond.expr);
      return inner === null ? null : `(-${inner})`;
    }
    case "like": {
      const pattern = cond.pattern.replace(/%/g, "*").replace(/_/g, "?");
      const neg = cond.negated ? "-" : "";
      return `(${neg}@${cond.column.name}:${escapeValue(pattern)})`;
    }
    case "in": {
      const values = cond.values.map(exprRedis);
      if (values.some((v) => v === null)) return null;
      const neg = cond.negated ? "-" : "";
      return `(${neg}@${cond.column.name}:(${values.join("|")}))`;
    }
    case "between": {
      const low = exprRedis(cond.low);
      const high = exprRedis(cond.high);
      if (low === null || high === null) return null;
      const neg = cond.negated ? "-" : "";
      return `(${neg}@${cond.column.name}:[${low} ${high}])`;
    }
    case "is-null": {
      return cond.negated ? `(@${cond.column.name}:*)` : `(-@${cond.column.name}:*)`;
    }
    default:
      return null;
  }
}

function emitSelect(select: NormalizedSelect): RedisEmitOutput {
  const index = select.from.base.table;
  const notes: Note[] = [];

  let query = "*";
  if (select.where !== null) {
    const q = conditionRedis(select.where);
    if (q === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed in RediSearch query syntax.")] };
    }
    query = q;
  }

  let cmd = `FT.SEARCH ${index} ${query}`;

  if (!(select.items.length === 1 && select.items[0]?.expr.kind === "star")) {
    const fields = select.items
      .filter((i) => i.expr.kind === "column" && i.expr.column !== undefined)
      .map((i) => i.expr.column?.name ?? "");
    if (fields.length === select.items.length && fields.length > 0) {
      cmd += ` RETURN ${fields.length} ${fields.join(" ")}`;
    }
  }

  if (select.orderBy.length > 0) {
    const first = select.orderBy[0];
    if (first !== undefined) {
      cmd += ` SORTBY ${first.column.name} ${first.direction}`;
    }
  }

  if (select.limit.limit !== null) {
    const offset = select.limit.offset ?? 0;
    cmd += ` LIMIT ${offset} ${select.limit.limit}`;
  }

  if (select.groupBy.length > 0 || select.items.some((i) => i.expr.kind === "aggregate")) {
    notes.push({
      code: "REDIS_NO_AGG",
      severity: "warn",
      construct: "aggregate",
      target: "redis",
      message: "RediSearch does not aggregate in FT.SEARCH; use FT.AGGREGATE separately.",
    });
  }

  return { ok: true, output: cmd, notes };
}

export function translate(statement: NormalizedStatement): RedisEmitOutput {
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
        reasons: [reason(statement.kind, "RediSearch FT.SEARCH is a search protocol; document writes use HSET/JSON.SET, not a query language.", "Use HSET or JSON.SET to write documents.")],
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
        reasons: [reason(statement.kind, "RediSearch indexes are managed via FT.CREATE / FT.DROPINDEX, not SQL DDL.", "Use FT.CREATE to define a search index.")],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `Redis RediSearch does not support ${statement.kind} statements.`)] };
  }
}