import type {
  FormatId,
  NormColumn,
  NormColumnDef,
  NormCondition,
  NormExpr,
  NormIndexColumn,
  NormJoin,
  NormJoinKind,
  NormOrderBy,
  NormSelectItem,
  NormTableRef,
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
  NormUnsupported,
  Reason,
} from "./types";
import { getDialect, type DialectSpec } from "./dialects";
import { isNoSqlFormat, isSqlFormat } from "./formats";
import { parseMongo } from "./parsers/mongodb";
import { parseDynamo } from "./parsers/dynamodb";
import { parseCql } from "./parsers/cassandra-cql";
import { parseN1ql } from "./parsers/couchbase-n1ql";
import { parseElasticsearchDsl } from "./parsers/elasticsearch-dsl";
import { parseFirestore } from "./parsers/firestore";
import { parseMango } from "./parsers/couchdb-mango";
import { parseCosmosSql } from "./parsers/azure-cosmos-sql";
import { parseAql } from "./parsers/arangodb-aql";
import { parseCypher } from "./parsers/neo4j-cypher";
import { parseFlux } from "./parsers/influxdb-flux";
import { parseRedis } from "./parsers/redis";

export type ParseResult =
  | { ok: true; statement: NormalizedStatement }
  | { ok: false; reasons: Reason[] };

interface AstNode {
  [key: string]: unknown;
}

interface ParserInstance {
  astify: (sql: string, options: { database: string }) => unknown;
}

interface NodeSqlParserModule {
  Parser: new () => ParserInstance;
}

async function loadParser(): Promise<ParserInstance | null> {
  try {
    const mod = (await import("node-sql-parser")) as unknown as NodeSqlParserModule;
    return new mod.Parser();
  } catch {
    return null;
  }
}

function parseError(target: FormatId, message: string): Reason {
  return {
    code: "PARSE_ERROR",
    severity: "error",
    construct: "parse",
    target,
    message,
  };
}

function asNode(value: unknown): AstNode | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as AstNode)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function stripQuotes(name: string): string {
  const trimmed = name.trim();
  if (
    (trimmed.startsWith("`") && trimmed.endsWith("`")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function columnFromExpr(value: unknown): NormColumn | null {
  const node = asNode(value);
  if (node === null) return null;
  const type = asString(node.type);
  if (type !== "column_ref" && type !== "column") return null;
  const column = node.column;
  const table = node.table;
  const name = typeof column === "string" ? column : asString(asNode(column)?.expr) ?? null;
  if (name === null) return null;
  if (name === "*") return null;
  const tableName = typeof table === "string" ? table : null;
  return { name: stripQuotes(name), table: tableName !== null ? stripQuotes(tableName) : null };
}

function exprFromValue(value: unknown): NormExpr {
  const node = asNode(value);
  if (node === null) return { kind: "unsupported", unsupportedType: "unknown" };

  const type = asString(node.type);
  const raw = node.value;

  if (type === "column_ref" && typeof node.column === "string" && node.column === "*") {
    return { kind: "star" };
  }
  if (type === "star") {
    return { kind: "star" };
  }

  const col = columnFromExpr(value);
  if (col !== null) return { kind: "column", column: col };

  if (type === "number") {
    const n = asNumber(raw);
    if (n !== null) return { kind: "number", numberValue: n };
    if (typeof raw === "string") {
      const parsed = Number.parseFloat(raw);
      if (!Number.isNaN(parsed)) return { kind: "number", numberValue: parsed };
    }
    return { kind: "unsupported", unsupportedType: "number" };
  }
  if (type === "string" || type === "single_quote_string" || type === "double_quote_string") {
    const s = asString(raw);
    return s !== null ? { kind: "string", stringValue: s } : { kind: "unsupported", unsupportedType: "string" };
  }
  if (type === "bool" || type === "boolean") {
    return { kind: "boolean", booleanValue: raw === true || raw === "true" || raw === 1 };
  }
  if (type === "null") return { kind: "null" };
  if (type === "aggr_func") {
    const name = asString(node.name);
    const distinct = node.distinct === "DISTINCT" || node.distinct === true;
    const args = node.args;
    const argNode = asNode(args);
    let column: NormColumn | null = null;
    if (argNode !== null) {
      const expr = argNode.expr;
      if (expr !== undefined) column = columnFromExpr(expr);
    } else if (Array.isArray(args) && args.length > 0) {
      column = columnFromExpr(args[0]);
    }
    const func = name !== null ? name.toUpperCase() : "";
    if (func === "COUNT" || func === "SUM" || func === "AVG" || func === "MIN" || func === "MAX") {
      return { kind: "aggregate", aggregate: { func, column, distinct } };
    }
    return { kind: "unsupported", unsupportedType: `aggr:${func}` };
  }

  return { kind: "unsupported", unsupportedType: type ?? "unknown" };
}

function itemsFromColumns(value: unknown): NormSelectItem[] {
  return asArray(value).map((entry) => {
    const node = asNode(entry);
    if (node === null) return { expr: { kind: "unsupported", unsupportedType: "select-item" }, alias: null };
    const expr = node.expr;
    const alias = asString(node.as);
    return { expr: exprFromValue(expr), alias };
  });
}

function tableRefFromNode(value: unknown): NormTableRef | null {
  const node = asNode(value);
  if (node === null) return null;
  const table = asString(node.table);
  if (table === null) return null;
  const schema = asString(node.db);
  const alias = asString(node.as);
  return {
    table: stripQuotes(table),
    schema: schema !== null ? stripQuotes(schema) : null,
    alias: alias !== null ? stripQuotes(alias) : null,
  };
}

function conditionFromNode(value: unknown): NormCondition | null {
  const node = asNode(value);
  if (node === null) return null;
  const type = asString(node.type);

  if (type === "binary_expr") {
    const operator = asString(node.operator);
    const left = node.left;
    const right = node.right;
    if (operator === null) return null;
    if (operator === "AND" || operator === "OR") {
      const l = conditionFromNode(left);
      const r = conditionFromNode(right);
      if (l === null || r === null) return null;
      return { kind: "logical", operator, left: l, right: r };
    }
    if (operator === "LIKE") {
      const col = columnFromExpr(left);
      const pattern = exprFromValue(right);
      if (col === null) return { kind: "unsupported", construct: "LIKE on non-column" };
      if (pattern.kind !== "string" || pattern.stringValue === undefined) {
        return { kind: "unsupported", construct: "LIKE on non-literal" };
      }
      return { kind: "like", negated: false, column: col, pattern: pattern.stringValue };
    }
    if (operator === "IN") {
      const col = columnFromExpr(left);
      if (col === null) return { kind: "unsupported", construct: "IN on non-column" };
      const rightNode = asNode(right);
      const list = rightNode !== null ? rightNode.value : right;
      const values = asArray(list).map((v) => exprFromValue(v));
      return { kind: "in", negated: false, column: col, values };
    }
    if (operator === "BETWEEN") {
      const col = columnFromExpr(left);
      if (col === null) return { kind: "unsupported", construct: "BETWEEN on non-column" };
      const range = asNode(right);
      if (range === null) return { kind: "unsupported", construct: "BETWEEN without range" };
      return {
        kind: "between",
        negated: false,
        column: col,
        low: exprFromValue(range.left),
        high: exprFromValue(range.right),
      };
    }
    if (operator === "IS") {
      const col = columnFromExpr(left);
      if (col === null) return { kind: "unsupported", construct: "IS on non-column" };
      return { kind: "is-null", negated: false, column: col };
    }
    if (operator === "IS NOT") {
      const col = columnFromExpr(left);
      if (col === null) return { kind: "unsupported", construct: "IS NOT on non-column" };
      return { kind: "is-null", negated: true, column: col };
    }
    if (
      operator === "=" ||
      operator === "!=" ||
      operator === "<>" ||
      operator === "<" ||
      operator === "<=" ||
      operator === ">" ||
      operator === ">="
    ) {
      return {
        kind: "comparison",
        operator,
        left: exprFromValue(left),
        right: exprFromValue(right),
      };
    }
    return { kind: "unsupported", construct: `operator ${operator}` };
  }

  if (type === "unary_expr" && asString(node.operator) === "NOT") {
    const inner = conditionFromNode(node.expr);
    if (inner === null) return null;
    return { kind: "not", expr: inner };
  }

  return { kind: "unsupported", construct: type ?? "condition" };
}

function joinKindFromNode(node: AstNode): NormJoinKind {
  const raw = asString(node.join) ?? asString(node.type) ?? "INNER";
  const upper = raw.toUpperCase();
  if (upper.includes("LEFT")) return "left";
  if (upper.includes("RIGHT")) return "right";
  if (upper.includes("FULL")) return "full";
  if (upper.includes("CROSS")) return "cross";
  if (upper.includes("NATURAL")) return "natural";
  return "inner";
}

function joinsFromFrom(value: unknown): { base: NormTableRef; joins: NormJoin[] } | null {
  if (Array.isArray(value)) {
    const first = value[0];
    const base = tableRefFromNode(first);
    if (base === null) return null;
    return { base, joins: [] };
  }
  const node = asNode(value);
  if (node === null) return null;
  if (asString(node.type) === "join") {
    const leftNode = asNode(node.left);
    if (leftNode === null) return null;
    if (asString(leftNode.type) === "join") {
      const nested = joinsFromFrom(leftNode);
      if (nested === null) return null;
      const table = tableRefFromNode(node.right);
      if (table === null) return null;
      nested.joins.push({
        kind: joinKindFromNode(node),
        table,
        on: node.on !== undefined ? conditionFromNode(node.on) : null,
      });
      return nested;
    }
    const base = tableRefFromNode(node.left);
    const table = tableRefFromNode(node.right);
    if (base === null || table === null) return null;
    return {
      base,
      joins: [
        {
          kind: joinKindFromNode(node),
          table,
          on: node.on !== undefined ? conditionFromNode(node.on) : null,
        },
      ],
    };
  }
  const base = tableRefFromNode(value);
  if (base === null) return null;
  return { base, joins: [] };
}

function orderByFromNode(value: unknown): NormOrderBy[] {
  return asArray(value).map((entry) => {
    const node = asNode(entry);
    const col = node !== null ? columnFromExpr(node.expr) : null;
    const directionRaw = node !== null ? asString(node.type) : null;
    const direction = directionRaw !== null && directionRaw.toUpperCase() === "DESC" ? "DESC" : "ASC";
    return {
      column: col ?? { name: "*", table: null },
      direction,
      nulls: null,
    };
  });
}

function groupByFromNode(value: unknown): NormColumn[] {
  return asArray(value)
    .map((entry) => columnFromExpr(entry))
    .filter((c): c is NormColumn => c !== null);
}

function limitFromNode(limit: unknown, offset: unknown): { limit: number | null; offset: number | null } {
  const limitNode = asNode(limit);
  const offsetNode = asNode(offset);
  let lim: number | null = null;
  let off: number | null = null;
  if (limitNode !== null) {
    const v = limitNode.value;
    if (Array.isArray(v) && v.length > 0) {
      const first = asNode(v[0]);
      if (first !== null) {
        lim = asNumber(first.value);
        if (lim === null && typeof first.value === "string") lim = Number.parseInt(first.value, 10);
      }
    } else {
      lim = asNumber(v);
      if (lim === null && typeof v === "string") lim = Number.parseInt(v, 10);
    }
    if (lim !== null && Number.isNaN(lim)) lim = null;
  } else if (typeof limit === "number") {
    lim = limit;
  }
  if (offsetNode !== null) {
    const v = offsetNode.value;
    if (Array.isArray(v) && v.length > 0) {
      const first = asNode(v[0]);
      if (first !== null) {
        off = asNumber(first.value);
        if (off === null && typeof first.value === "string") off = Number.parseInt(first.value, 10);
      }
    } else {
      off = asNumber(v);
      if (off === null && typeof v === "string") off = Number.parseInt(v, 10);
    }
    if (off !== null && Number.isNaN(off)) off = null;
  } else if (typeof offset === "number") {
    off = offset;
  }
  return { limit: lim, offset: off };
}

function selectFromAst(node: AstNode): NormalizedSelect {
  const fromNode = node.from;
  const from = joinsFromFrom(fromNode) ?? {
    base: { table: "unknown", schema: null, alias: null },
    joins: [],
  };
  const distinctRaw = node.distinct;
  const distinct =
    distinctRaw !== null &&
    distinctRaw !== undefined &&
    (typeof distinctRaw === "object" ? asString((distinctRaw as AstNode).type) !== null : distinctRaw !== "ALL");
  const unsupported: NormUnsupported[] = [];
  if (node.with !== undefined && node.with !== null) {
    unsupported.push({ kind: "unsupported", construct: "with (CTE)" });
  }
  if (asArray(node.window).length > 0) {
    unsupported.push({ kind: "unsupported", construct: "window function" });
  }
  return {
    kind: "select",
    distinct,
    distinctOn: null,
    items: itemsFromColumns(node.columns),
    from,
    where: node.where !== undefined && node.where !== null ? conditionFromNode(node.where) : null,
    groupBy: groupByFromNode(node.groupby),
    having: node.having !== undefined && node.having !== null ? conditionFromNode(node.having) : null,
    orderBy: orderByFromNode(node.orderby),
    limit: limitFromNode(node.limit, node.offset),
    unsupported,
  };
}

function columnDefFromNode(value: unknown): NormColumnDef | null {
  const node = asNode(value);
  if (node === null) return null;
  const name = asString(node.column);
  if (name === null) return null;
  const type = asString(asNode(node.definition)?.dataType) ?? asString(node.dataType);
  const nullable = node.nullable === false ? false : node.nullable === true ? true : null;
  return {
    name: stripQuotes(name),
    type: type !== null ? type.toUpperCase() : null,
    nullable,
    primaryKey: node.primary_key === true || node.primary === true,
    defaultValue: node.default_val !== undefined ? exprFromValue(node.default_val) : null,
  };
}

function assignmentsFromNode(value: unknown): { column: NormColumn; value: NormExpr }[] {
  const node = asNode(value);
  if (node === null) return [];
  const raw = asArray(node.value !== undefined ? node.value : value);
  return raw
    .map((entry) => {
      const item = asNode(entry);
      if (item === null) return null;
      const col = columnFromExpr(item.column);
      if (col === null) return null;
      return { column: col, value: exprFromValue(item.value) };
    })
    .filter((a): a is { column: NormColumn; value: NormExpr } => a !== null);
}

function indexColumnsFromNode(value: unknown): NormIndexColumn[] {
  const out: NormIndexColumn[] = [];
  for (const entry of asArray(value)) {
    const col = columnFromExpr(entry);
    if (col !== null) out.push({ column: col, direction: null });
  }
  return out;
}

function statementFromAst(node: AstNode): NormalizedStatement {
  const type = asString(node.type);
  switch (type) {
    case "select":
      return { kind: "select", select: selectFromAst(node) };
    case "insert": {
      const table = tableRefFromNode(node.table) ?? { table: "unknown", schema: null, alias: null };
      const columns = asArray(node.columns).map((c) => {
        const n = asNode(c);
        const raw = n !== null ? asString(n.expr) ?? asString(n.value) : null;
        return raw !== null ? stripQuotes(raw) : "";
      });
      const valuesRaw = asArray(node.values);
      const values: NormExpr[][] = [];
      for (const rowEntry of valuesRaw) {
        const rowNode = asNode(rowEntry);
        const row = rowNode !== null ? asArray(rowNode.value !== undefined ? rowNode.value : rowEntry) : asArray(rowEntry);
        values.push(row.map((v) => exprFromValue(v)));
      }
      const insert: NormalizedInsert = {
        kind: "insert",
        table,
        columns,
        values,
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      };
      return { kind: "insert", insert };
    }
    case "update": {
      const table = tableRefFromNode(node.table) ?? { table: "unknown", schema: null, alias: null };
      const update: NormalizedUpdate = {
        kind: "update",
        table,
        assignments: assignmentsFromNode(node.set),
        where: node.where !== undefined && node.where !== null ? conditionFromNode(node.where) : null,
        returning: [],
      };
      return { kind: "update", update };
    }
    case "delete": {
      const fromValue = node.from;
      const table =
        tableRefFromNode(Array.isArray(fromValue) ? fromValue[0] : fromValue) ??
        { table: "unknown", schema: null, alias: null };
      const del: NormalizedDelete = {
        kind: "delete",
        table,
        where: node.where !== undefined && node.where !== null ? conditionFromNode(node.where) : null,
        returning: [],
      };
      return { kind: "delete", delete: del };
    }
    case "create": {
      const keyword = asString(node.keyword);
      if (keyword === "table") {
        const table = tableRefFromNode(node.table) ?? { table: "unknown", schema: null, alias: null };
        const columns = asArray(node.create_definitions)
          .map((c) => columnDefFromNode(c))
          .filter((c): c is NormColumnDef => c !== null);
        const createTable: NormalizedCreateTable = {
          kind: "create-table",
          table,
          ifNotExists: node.if_not_exists === true,
          columns,
          primaryKey: columns.filter((c) => c.primaryKey).map((c) => c.name),
          unsupported: [],
        };
        return { kind: "create-table", createTable };
      }
      if (keyword === "index") {
        const table = tableRefFromNode(node.table) ?? { table: "unknown", schema: null, alias: null };
        const createIndex: NormalizedCreateIndex = {
          kind: "create-index",
          name: asString(node.index),
          table,
          unique: node.unique === true,
          ifNotExists: node.if_not_exists === true,
          columns: indexColumnsFromNode(node.index_columns),
        };
        return { kind: "create-index", createIndex };
      }
      if (keyword === "view") {
        const name = asString(node.view);
        if (name === null) return { kind: "unsupported", construct: "create view without name" };
        const selectNode = asNode(node.select);
        const select = selectNode !== null ? selectFromAst(selectNode) : selectFromAst(node);
        const createView: NormalizedCreateView = {
          kind: "create-view",
          name: stripQuotes(name),
          schema: null,
          orReplace: node.replace === true,
          select,
        };
        return { kind: "create-view", createView };
      }
      return { kind: "unsupported", construct: `create ${keyword ?? "unknown"}` };
    }
    case "alter": {
      const table = tableRefFromNode(node.table) ?? { table: "unknown", schema: null, alias: null };
      const alterTable: NormalizedAlterTable = {
        kind: "alter-table",
        table,
        addColumns: [],
        dropColumns: [],
        renameTo: null,
        unsupported: [],
      };
      return { kind: "alter-table", alterTable };
    }
    case "drop": {
      const keyword = asString(node.keyword);
      if (keyword === "table") {
        const table = tableRefFromNode(node.table) ?? { table: "unknown", schema: null, alias: null };
        const dropTable: NormalizedDropTable = {
          kind: "drop-table",
          table,
          ifExists: node.if_exists === true,
          cascade: node.cascade === true,
        };
        return { kind: "drop-table", dropTable };
      }
      if (keyword === "index") {
        const dropIndex: NormalizedDropIndex = {
          kind: "drop-index",
          name: asString(node.index) ?? "unknown",
          table: null,
          ifExists: node.if_exists === true,
        };
        return { kind: "drop-index", dropIndex };
      }
      if (keyword === "view") {
        const dropView: NormalizedDropView = {
          kind: "drop-view",
          name: asString(node.view) ?? "unknown",
          schema: null,
          ifExists: node.if_exists === true,
        };
        return { kind: "drop-view", dropView };
      }
      return { kind: "unsupported", construct: `drop ${keyword ?? "unknown"}` };
    }
    case "truncate": {
      const table = tableRefFromNode(node.table) ?? { table: "unknown", schema: null, alias: null };
      const truncate: NormalizedTruncate = {
        kind: "truncate",
        table,
        restartIdentity: false,
        cascade: node.cascade === true,
      };
      return { kind: "truncate", truncate };
    }
    default:
      return { kind: "unsupported", construct: type ?? "unknown" };
  }
}

function stripSemicolon(sql: string): string {
  const trimmed = sql.trim();
  return trimmed.endsWith(";") ? trimmed.slice(0, -1).trim() : trimmed;
}

async function parseSqlFormat(dialectId: FormatId, sql: string): Promise<ParseResult> {
  if (!isSqlFormat(dialectId)) {
    return { ok: false, reasons: [parseError(dialectId, "Not a SQL dialect.")] };
  }
  const dialect: DialectSpec = getDialect(dialectId);
  const parser = await loadParser();
  if (parser === null) {
    return { ok: false, reasons: [parseError(dialectId, "SQL parser failed to load.")] };
  }
  let ast: unknown;
  try {
    ast = parser.astify(stripSemicolon(sql), { database: dialect.parserDatabase });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unable to parse SQL.";
    return { ok: false, reasons: [parseError(dialectId, message)] };
  }
  const node = asNode(Array.isArray(ast) ? ast[0] : ast);
  if (node === null) {
    return { ok: false, reasons: [parseError(dialectId, "Parser returned no statement.")] };
  }
  return { ok: true, statement: statementFromAst(node) };
}

function parseNoSqlFormat(formatId: FormatId, text: string): ParseResult {
  switch (formatId) {
    case "mongodb": {
      const r = parseMongo(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "dynamodb": {
      const r = parseDynamo(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "cassandra-cql": {
      const r = parseCql(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "couchbase-n1ql": {
      const r = parseN1ql(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "elasticsearch-dsl": {
      const r = parseElasticsearchDsl(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "firestore": {
      const r = parseFirestore(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "couchdb-mango": {
      const r = parseMango(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "azure-cosmos-sql": {
      const r = parseCosmosSql(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "arangodb-aql": {
      const r = parseAql(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "neo4j-cypher": {
      const r = parseCypher(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "influxdb-flux": {
      const r = parseFlux(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    case "redis": {
      const r = parseRedis(text);
      return r.ok ? { ok: true, statement: { kind: "select", select: r.select } } : { ok: false, reasons: [parseError(formatId, r.error)] };
    }
    default:
      return { ok: false, reasons: [parseError(formatId, "Unknown NoSQL format.")] };
  }
}

export async function parseStatement(source: FormatId, text: string): Promise<ParseResult> {
  if (isSqlFormat(source)) return parseSqlFormat(source, text);
  if (isNoSqlFormat(source)) return parseNoSqlFormat(source, text);
  return { ok: false, reasons: [parseError(source, "Unknown source format.")] };
}

export const parseSql = parseStatement;