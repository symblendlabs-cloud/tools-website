export type DialectId =
  | "postgres"
  | "mysql"
  | "mariadb"
  | "mssql"
  | "oracle"
  | "sqlite"
  | "snowflake"
  | "bigquery"
  | "redshift"
  | "clickhouse"
  | "duckdb"
  | "spark-sql"
  | "hive";

export type TargetId =
  | "mongodb"
  | "dynamodb"
  | "cassandra-cql"
  | "couchbase-n1ql"
  | "elasticsearch-dsl"
  | "firestore"
  | "couchdb-mango"
  | "azure-cosmos-sql"
  | "arangodb-aql"
  | "neo4j-cypher"
  | "influxdb-flux"
  | "redis";

export type FormatId = DialectId | TargetId;

export type FormatKind = "sql" | "nosql";

export type Direction = "sql-sql" | "sql-nosql" | "nosql-nosql" | "nosql-sql";

export interface VariantRef {
  id: string;
  slug: string;
}

export type Severity = "info" | "warn" | "error";

export interface SqlSpan {
  start: number;
  end: number;
}

export interface Reason {
  code: string;
  severity: Severity;
  construct: string;
  target: FormatId;
  message: string;
  sqlSpan?: SqlSpan;
  workaround?: string;
  docAnchor?: string;
}

export interface Note {
  code: string;
  severity: Severity;
  construct: string;
  target: FormatId;
  message: string;
  docAnchor?: string;
}

export type TranslationResult =
  | { ok: true; output: string; notes: Note[] }
  | { ok: false; error: string; reasons: Reason[] };

export type CapabilityStatus = "translated" | "reported" | "refused";

export interface CapabilityEntry {
  construct: string;
  status: CapabilityStatus;
  reasonCode?: string;
  note?: string;
}

/* ------------------------------------------------------------------ *
 * Normalized intermediate representation (IR).
 *
 * The IR is the single, parser-independent contract shared by every
 * SQL parser and every target emitter. All library-specific AST shapes
 * (e.g. node-sql-parser) are normalized here and never leak past
 * parse.ts.
 * ------------------------------------------------------------------ */

export type NormExprKind =
  | "column"
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "star"
  | "aggregate"
  | "unsupported";

export interface NormColumn {
  name: string;
  table: string | null;
}

export interface NormAggregate {
  func: "COUNT" | "SUM" | "AVG" | "MIN" | "MAX";
  column: NormColumn | null;
  distinct: boolean;
}

export interface NormExpr {
  kind: NormExprKind;
  column?: NormColumn;
  stringValue?: string;
  numberValue?: number;
  booleanValue?: boolean;
  aggregate?: NormAggregate;
  unsupportedType?: string;
}

export interface NormSelectItem {
  expr: NormExpr;
  alias: string | null;
}

export type NormComparisonOperator =
  | "="
  | "!="
  | "<>"
  | "<"
  | "<="
  | ">"
  | ">=";

export type NormLogicalOperator = "AND" | "OR";

export interface NormComparison {
  kind: "comparison";
  operator: NormComparisonOperator;
  left: NormExpr;
  right: NormExpr;
}

export interface NormLogical {
  kind: "logical";
  operator: NormLogicalOperator;
  left: NormCondition;
  right: NormCondition;
}

export interface NormNot {
  kind: "not";
  expr: NormCondition;
}

export interface NormLike {
  kind: "like";
  negated: boolean;
  column: NormColumn;
  pattern: string;
}

export interface NormIn {
  kind: "in";
  negated: boolean;
  column: NormColumn;
  values: NormExpr[];
}

export interface NormBetween {
  kind: "between";
  negated: boolean;
  column: NormColumn;
  low: NormExpr;
  high: NormExpr;
}

export interface NormIsNull {
  kind: "is-null";
  negated: boolean;
  column: NormColumn;
}

export interface NormUnsupported {
  kind: "unsupported";
  construct: string;
}

export type NormCondition =
  | NormComparison
  | NormLogical
  | NormNot
  | NormLike
  | NormIn
  | NormBetween
  | NormIsNull
  | NormUnsupported;

export type NormJoinKind =
  | "inner"
  | "left"
  | "right"
  | "full"
  | "cross"
  | "natural";

export interface NormTableRef {
  table: string;
  schema: string | null;
  alias: string | null;
}

export interface NormJoin {
  kind: NormJoinKind;
  table: NormTableRef;
  on: NormCondition | null;
}

export interface NormFrom {
  base: NormTableRef;
  joins: NormJoin[];
}

export interface NormOrderBy {
  column: NormColumn;
  direction: "ASC" | "DESC";
  nulls: "FIRST" | "LAST" | null;
}

export interface NormLimit {
  limit: number | null;
  offset: number | null;
}

export interface NormalizedSelect {
  kind: "select";
  distinct: boolean;
  distinctOn: NormColumn[] | null;
  items: NormSelectItem[];
  from: NormFrom;
  where: NormCondition | null;
  groupBy: NormColumn[];
  having: NormCondition | null;
  orderBy: NormOrderBy[];
  limit: NormLimit;
  unsupported: NormUnsupported[];
}

/* ------------------------------------------------------------------ *
 * DML / DDL IR.
 *
 * These mirror the SELECT shape above: everything is parser-independent
 * and target-agnostic. Emitters decide whether each node is
 * translatable, reportable, or refused.
 * ------------------------------------------------------------------ */

export interface NormAssignment {
  column: NormColumn;
  value: NormExpr;
}

export interface NormColumnDef {
  name: string;
  type: string | null;
  nullable: boolean | null;
  primaryKey: boolean;
  defaultValue: NormExpr | null;
}

export interface NormIndexColumn {
  column: NormColumn;
  direction: "ASC" | "DESC" | null;
}

export interface NormalizedInsert {
  kind: "insert";
  table: NormTableRef;
  columns: string[];
  values: NormExpr[][];
  onConflict: "update" | "nothing" | null;
  onConflictAssignments: NormAssignment[] | null;
  returning: string[];
}

export interface NormalizedUpsert {
  kind: "upsert";
  table: NormTableRef;
  columns: string[];
  values: NormExpr[];
  conflictTarget: string[];
  assignments: NormAssignment[];
}

export interface NormalizedUpdate {
  kind: "update";
  table: NormTableRef;
  assignments: NormAssignment[];
  where: NormCondition | null;
  returning: string[];
}

export interface NormalizedDelete {
  kind: "delete";
  table: NormTableRef;
  where: NormCondition | null;
  returning: string[];
}

export interface NormalizedTruncate {
  kind: "truncate";
  table: NormTableRef;
  restartIdentity: boolean;
  cascade: boolean;
}

export interface NormalizedCreateTable {
  kind: "create-table";
  table: NormTableRef;
  ifNotExists: boolean;
  columns: NormColumnDef[];
  primaryKey: string[];
  unsupported: NormUnsupported[];
}

export interface NormalizedAlterTable {
  kind: "alter-table";
  table: NormTableRef;
  addColumns: NormColumnDef[];
  dropColumns: string[];
  renameTo: string | null;
  unsupported: NormUnsupported[];
}

export interface NormalizedDropTable {
  kind: "drop-table";
  table: NormTableRef;
  ifExists: boolean;
  cascade: boolean;
}

export interface NormalizedCreateIndex {
  kind: "create-index";
  name: string | null;
  table: NormTableRef;
  unique: boolean;
  ifNotExists: boolean;
  columns: NormIndexColumn[];
}

export interface NormalizedDropIndex {
  kind: "drop-index";
  name: string;
  table: NormTableRef | null;
  ifExists: boolean;
}

export interface NormalizedCreateView {
  kind: "create-view";
  name: string;
  schema: string | null;
  orReplace: boolean;
  select: NormalizedSelect;
}

export interface NormalizedDropView {
  kind: "drop-view";
  name: string;
  schema: string | null;
  ifExists: boolean;
}

export type NormalizedStatement =
  | { kind: "select"; select: NormalizedSelect }
  | { kind: "insert"; insert: NormalizedInsert }
  | { kind: "upsert"; upsert: NormalizedUpsert }
  | { kind: "update"; update: NormalizedUpdate }
  | { kind: "delete"; delete: NormalizedDelete }
  | { kind: "truncate"; truncate: NormalizedTruncate }
  | { kind: "create-table"; createTable: NormalizedCreateTable }
  | { kind: "alter-table"; alterTable: NormalizedAlterTable }
  | { kind: "drop-table"; dropTable: NormalizedDropTable }
  | { kind: "create-index"; createIndex: NormalizedCreateIndex }
  | { kind: "drop-index"; dropIndex: NormalizedDropIndex }
  | { kind: "create-view"; createView: NormalizedCreateView }
  | { kind: "drop-view"; dropView: NormalizedDropView }
  | { kind: "unsupported"; construct: string };







