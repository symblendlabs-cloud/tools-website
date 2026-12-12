import { buildReport, isWriteStatement, type DetectedConstruct } from "./report";
import { parseStatement, type ParseResult } from "./parse";
import { emitSqlStatement } from "./emitters/sql";
import { getDirection, isNoSqlFormat, isSqlFormat } from "./formats";
import type {
  FormatId,
  Note,
  NormCondition,
  NormExpr,
  NormalizedSelect,
  NormalizedStatement,
  Reason,
  TranslationResult,
} from "./types";

export interface TargetModule {
  translate: (statement: NormalizedStatement) => TargetTranslation;
}

export type TargetTranslation =
  | { ok: true; output: string; notes: Note[] }
  | { ok: false; reasons: Reason[] };

interface TargetLoader {
  (): Promise<TargetModule>;
}

const TARGET_LOADERS: Readonly<Record<FormatId, TargetLoader>> = {
  mongodb: () => import("./targets/mongodb"),
  dynamodb: () => import("./targets/dynamodb"),
  "cassandra-cql": () => import("./targets/cassandra-cql"),
  "couchbase-n1ql": () => import("./targets/couchbase-n1ql"),
  "elasticsearch-dsl": () => import("./targets/elasticsearch-dsl"),
  firestore: () => import("./targets/firestore"),
  "couchdb-mango": () => import("./targets/couchdb-mango"),
  "azure-cosmos-sql": () => import("./targets/azure-cosmos-sql"),
  "arangodb-aql": () => import("./targets/arangodb-aql"),
  "neo4j-cypher": () => import("./targets/neo4j-cypher"),
  "influxdb-flux": () => import("./targets/influxdb-flux"),
  redis: () => import("./targets/redis"),
  postgres: () => import("./emitters/sql-shim"),
  mysql: () => import("./emitters/sql-shim"),
  mariadb: () => import("./emitters/sql-shim"),
  mssql: () => import("./emitters/sql-shim"),
  oracle: () => import("./emitters/sql-shim"),
  sqlite: () => import("./emitters/sql-shim"),
  snowflake: () => import("./emitters/sql-shim"),
  bigquery: () => import("./emitters/sql-shim"),
  redshift: () => import("./emitters/sql-shim"),
  clickhouse: () => import("./emitters/sql-shim"),
  duckdb: () => import("./emitters/sql-shim"),
  "spark-sql": () => import("./emitters/sql-shim"),
  hive: () => import("./emitters/sql-shim"),
};

export const TARGET_IDS: ReadonlyArray<FormatId> = Object.keys(
  TARGET_LOADERS,
) as FormatId[];

function conditionHasLike(node: NormCondition): boolean {
  switch (node.kind) {
    case "like":
      return true;
    case "logical":
      return conditionHasLike(node.left) || conditionHasLike(node.right);
    case "not":
      return conditionHasLike(node.expr);
    default:
      return false;
  }
}

function conditionHasIn(node: NormCondition): boolean {
  switch (node.kind) {
    case "in":
      return true;
    case "logical":
      return conditionHasIn(node.left) || conditionHasIn(node.right);
    case "not":
      return conditionHasIn(node.expr);
    default:
      return false;
  }
}

function conditionHasBetween(node: NormCondition): boolean {
  switch (node.kind) {
    case "between":
      return true;
    case "logical":
      return conditionHasBetween(node.left) || conditionHasBetween(node.right);
    case "not":
      return conditionHasBetween(node.expr);
    default:
      return false;
  }
}

function conditionHasNull(node: NormCondition): boolean {
  switch (node.kind) {
    case "is-null":
      return true;
    case "logical":
      return conditionHasNull(node.left) || conditionHasNull(node.right);
    case "not":
      return conditionHasNull(node.expr);
    case "comparison":
      return node.left.kind === "null" || node.right.kind === "null";
    default:
      return false;
  }
}

function conditionHasLogical(node: NormCondition): boolean {
  switch (node.kind) {
    case "logical":
      return true;
    case "not":
      return true;
    default:
      return false;
  }
}

function conditionHasUnsupported(node: NormCondition): boolean {
  switch (node.kind) {
    case "unsupported":
      return true;
    case "logical":
      return conditionHasUnsupported(node.left) || conditionHasUnsupported(node.right);
    case "not":
      return conditionHasUnsupported(node.expr);
    default:
      return false;
  }
}

function exprHasAggregate(expr: NormExpr): boolean {
  return expr.kind === "aggregate";
}

export function detectSelectConstructs(select: NormalizedSelect): DetectedConstruct[] {
  const detected: DetectedConstruct[] = [];
  detected.push({ construct: "select" });

  for (const item of select.items) {
    if (exprHasAggregate(item.expr)) detected.push({ construct: "aggregate" });
    if (item.expr.kind === "unsupported") detected.push({ construct: "subquery" });
  }

  if (select.distinct) detected.push({ construct: "distinct" });

  for (const join of select.from.joins) {
    if (join.kind === "left") detected.push({ construct: "join-left" });
    else if (join.kind === "right") detected.push({ construct: "join-right" });
    else if (join.kind === "full") detected.push({ construct: "join-full" });
    else if (join.kind === "cross") detected.push({ construct: "join-cross" });
    else if (join.kind === "natural") detected.push({ construct: "join-natural" });
    else detected.push({ construct: "join-inner" });
  }

  if (select.where !== null) {
    detected.push({ construct: "where-comparison" });
    if (conditionHasLike(select.where)) detected.push({ construct: "where-like" });
    if (conditionHasIn(select.where)) detected.push({ construct: "where-in" });
    if (conditionHasBetween(select.where)) detected.push({ construct: "where-between" });
    if (conditionHasNull(select.where)) detected.push({ construct: "where-null" });
    if (conditionHasLogical(select.where)) detected.push({ construct: "where-logical" });
    if (conditionHasUnsupported(select.where)) detected.push({ construct: "subquery" });
  }

  if (select.groupBy.length > 0) detected.push({ construct: "group-by" });
  if (select.having !== null) detected.push({ construct: "having" });
  if (select.orderBy.length > 0) detected.push({ construct: "order-by" });
  if (select.limit.limit !== null) detected.push({ construct: "limit" });
  if (select.limit.offset !== null) detected.push({ construct: "offset" });

  for (const unsupported of select.unsupported) {
    if (unsupported.construct.toLowerCase().includes("subquery")) {
      detected.push({ construct: "subquery" });
    }
  }

  return dedupeConstructs(detected);
}

function dedupeConstructs(items: DetectedConstruct[]): DetectedConstruct[] {
  const seen = new Set<string>();
  const out: DetectedConstruct[] = [];
  for (const item of items) {
    if (seen.has(item.construct)) continue;
    seen.add(item.construct);
    out.push(item);
  }
  return out;
}

function statementConstructs(statement: NormalizedStatement): DetectedConstruct[] {
  switch (statement.kind) {
    case "select":
      return detectSelectConstructs(statement.select);
    case "insert":
      return [{ construct: "insert" }];
    case "upsert":
      return [{ construct: "upsert" }];
    case "update":
      return [{ construct: "update" }];
    case "delete":
      return [{ construct: "delete" }];
    case "truncate":
      return [{ construct: "truncate" }];
    case "create-table":
      return [{ construct: "create-table" }];
    case "alter-table":
      return [{ construct: "alter-table" }];
    case "drop-table":
      return [{ construct: "drop-table" }];
    case "create-index":
      return [{ construct: "create-index" }];
    case "drop-index":
      return [{ construct: "drop-index" }];
    case "create-view":
      return [{ construct: "create-view" }];
    case "drop-view":
      return [{ construct: "drop-view" }];
    default:
      return [];
  }
}

function errorResult(message: string, reasons: Reason[]): TranslationResult {
  return { ok: false, error: message, reasons };
}

export async function translate(
  source: FormatId,
  target: FormatId,
  input: string,
): Promise<TranslationResult> {
  const direction = getDirection(source, target);

  if (direction === "nosql-sql" || (isNoSqlFormat(source) && isSqlFormat(target))) {
    return errorResult(
      "NoSQL to SQL translation is not supported yet. Choose a NoSQL target, or pick a SQL source.",
      [
        {
          code: "DIRECTION_UNSUPPORTED",
          severity: "error",
          construct: "direction",
          target,
          message: "NoSQL to SQL translation is not supported yet.",
          workaround: "Use a SQL source dialect or a NoSQL target format.",
        },
      ],
    );
  }

  const parsed: ParseResult = await parseStatement(source, input);
  if (!parsed.ok) {
    const first = parsed.reasons[0];
    return errorResult(
      first !== undefined ? first.message : "Unable to parse the input query.",
      parsed.reasons,
    );
  }

  const statement = parsed.statement;
  if (statement.kind === "unsupported") {
    return errorResult(
      `${statement.construct} statements are not supported by this tool.`,
      [
        {
          code: "STATEMENT_UNSUPPORTED",
          severity: "error",
          construct: statement.construct,
          target,
          message: `${statement.construct} statements are not supported by this tool.`,
          workaround: "This tool supports SELECT, DML, and common DDL statements.",
        },
      ],
    );
  }

  const detected = statementConstructs(statement);
  const report = buildReport({ source, target, detected });
  if (!report.canTranslate) {
    const first = report.reasons[0];
    return errorResult(
      first !== undefined ? first.message : "Query cannot be translated.",
      report.reasons,
    );
  }

  if (isSqlFormat(target)) {
    const result = emitSqlStatement(target, statement);
    if (!result.ok) {
      const first = result.reasons[0];
      return errorResult(
        first !== undefined ? first.message : "Query cannot be translated.",
        result.reasons,
      );
    }
    return { ok: true, output: result.output, notes: report.notes };
  }

  let mod: TargetModule;
  try {
    mod = await TARGET_LOADERS[target]();
  } catch {
    return errorResult("The target translator failed to load. Reload the page and try again.", [
      {
        code: "TARGET_LOAD_FAILED",
        severity: "error",
        construct: "Target translator",
        target,
        message: "The target translator failed to load.",
      },
    ]);
  }

  const result = mod.translate(statement);
  if (!result.ok) {
    const first = result.reasons[0];
    return errorResult(
      first !== undefined ? first.message : "Query cannot be translated.",
      result.reasons,
    );
  }

  return {
    ok: true,
    output: result.output,
    notes: [...report.notes, ...result.notes],
  };
}

export { isWriteStatement };