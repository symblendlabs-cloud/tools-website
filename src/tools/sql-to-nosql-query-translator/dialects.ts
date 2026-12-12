import type { DialectId, FormatId, FormatKind } from "./types";

export interface SqlEmitSpec {
  identQuote: "double" | "backtick" | "bracket";
  stringEscape: "doubled" | "backslash";
  booleanLiteral: "keyword" | "numeric";
  placeholder: "question" | "dollar" | "at" | "colon";
  limitOffset: "limit-offset" | "limit-comma" | "top" | "fetch-first" | "rownum";
}

export interface DialectSpec {
  id: DialectId;
  label: string;
  parserDatabase: string;
  identQuote: ReadonlyArray<"double" | "backtick" | "bracket">;
  stringEscape: "doubled" | "backslash";
  booleanLiteral: "keyword" | "numeric";
  placeholder: "question" | "dollar" | "at" | "colon";
  limitOffset: "limit-offset" | "limit-comma" | "top" | "fetch-first" | "rownum";
}

export const DIALECTS: Readonly<Record<DialectId, DialectSpec>> = {
  postgres: {
    id: "postgres",
    label: "PostgreSQL",
    parserDatabase: "Postgresql",
    identQuote: ["double"],
    stringEscape: "doubled",
    booleanLiteral: "keyword",
    placeholder: "dollar",
    limitOffset: "limit-offset",
  },
  mysql: {
    id: "mysql",
    label: "MySQL",
    parserDatabase: "MySQL",
    identQuote: ["backtick"],
    stringEscape: "backslash",
    booleanLiteral: "numeric",
    placeholder: "question",
    limitOffset: "limit-comma",
  },
  mariadb: {
    id: "mariadb",
    label: "MariaDB",
    parserDatabase: "MariaDB",
    identQuote: ["backtick"],
    stringEscape: "backslash",
    booleanLiteral: "numeric",
    placeholder: "question",
    limitOffset: "limit-comma",
  },
  mssql: {
    id: "mssql",
    label: "Microsoft SQL Server",
    parserDatabase: "TransactSQL",
    identQuote: ["bracket", "double"],
    stringEscape: "doubled",
    booleanLiteral: "numeric",
    placeholder: "at",
    limitOffset: "top",
  },
  oracle: {
    id: "oracle",
    label: "Oracle",
    parserDatabase: "Oracle",
    identQuote: ["double"],
    stringEscape: "doubled",
    booleanLiteral: "numeric",
    placeholder: "colon",
    limitOffset: "fetch-first",
  },
  sqlite: {
    id: "sqlite",
    label: "SQLite",
    parserDatabase: "Sqlite",
    identQuote: ["double", "backtick", "bracket"],
    stringEscape: "doubled",
    booleanLiteral: "numeric",
    placeholder: "question",
    limitOffset: "limit-offset",
  },
  snowflake: {
    id: "snowflake",
    label: "Snowflake",
    parserDatabase: "Snowflake",
    identQuote: ["double"],
    stringEscape: "backslash",
    booleanLiteral: "keyword",
    placeholder: "colon",
    limitOffset: "limit-offset",
  },
  bigquery: {
    id: "bigquery",
    label: "Google BigQuery",
    parserDatabase: "BigQuery",
    identQuote: ["backtick"],
    stringEscape: "backslash",
    booleanLiteral: "keyword",
    placeholder: "question",
    limitOffset: "limit-offset",
  },
  redshift: {
    id: "redshift",
    label: "Amazon Redshift",
    parserDatabase: "Redshift",
    identQuote: ["double"],
    stringEscape: "doubled",
    booleanLiteral: "keyword",
    placeholder: "dollar",
    limitOffset: "limit-offset",
  },
  clickhouse: {
    id: "clickhouse",
    label: "ClickHouse",
    parserDatabase: "ClickHouse",
    identQuote: ["backtick", "double"],
    stringEscape: "backslash",
    booleanLiteral: "numeric",
    placeholder: "question",
    limitOffset: "limit-offset",
  },
  duckdb: {
    id: "duckdb",
    label: "DuckDB",
    parserDatabase: "DuckDB",
    identQuote: ["double"],
    stringEscape: "doubled",
    booleanLiteral: "keyword",
    placeholder: "dollar",
    limitOffset: "limit-offset",
  },
  "spark-sql": {
    id: "spark-sql",
    label: "Spark SQL",
    parserDatabase: "SparkSQL",
    identQuote: ["backtick"],
    stringEscape: "backslash",
    booleanLiteral: "keyword",
    placeholder: "question",
    limitOffset: "limit-offset",
  },
  hive: {
    id: "hive",
    label: "Apache Hive",
    parserDatabase: "Hive",
    identQuote: ["backtick"],
    stringEscape: "backslash",
    booleanLiteral: "keyword",
    placeholder: "question",
    limitOffset: "limit-offset",
  },
};

export const DIALECT_IDS: ReadonlyArray<DialectId> = Object.keys(
  DIALECTS,
) as DialectId[];

export function getDialect(id: DialectId): DialectSpec {
  return DIALECTS[id];
}

function pickIdentQuote(
  quotes: ReadonlyArray<"double" | "backtick" | "bracket">,
): "double" | "backtick" | "bracket" {
  if (quotes.includes("double")) return "double";
  const first = quotes[0];
  return first !== undefined ? first : "double";
}

export const SQL_EMIT_SPEC: Readonly<Record<DialectId, SqlEmitSpec>> = {
  postgres: {
    identQuote: pickIdentQuote(DIALECTS.postgres.identQuote),
    stringEscape: DIALECTS.postgres.stringEscape,
    booleanLiteral: DIALECTS.postgres.booleanLiteral,
    placeholder: DIALECTS.postgres.placeholder,
    limitOffset: DIALECTS.postgres.limitOffset,
  },
  mysql: {
    identQuote: pickIdentQuote(DIALECTS.mysql.identQuote),
    stringEscape: DIALECTS.mysql.stringEscape,
    booleanLiteral: DIALECTS.mysql.booleanLiteral,
    placeholder: DIALECTS.mysql.placeholder,
    limitOffset: DIALECTS.mysql.limitOffset,
  },
  mariadb: {
    identQuote: pickIdentQuote(DIALECTS.mariadb.identQuote),
    stringEscape: DIALECTS.mariadb.stringEscape,
    booleanLiteral: DIALECTS.mariadb.booleanLiteral,
    placeholder: DIALECTS.mariadb.placeholder,
    limitOffset: DIALECTS.mariadb.limitOffset,
  },
  mssql: {
    identQuote: pickIdentQuote(DIALECTS.mssql.identQuote),
    stringEscape: DIALECTS.mssql.stringEscape,
    booleanLiteral: DIALECTS.mssql.booleanLiteral,
    placeholder: DIALECTS.mssql.placeholder,
    limitOffset: DIALECTS.mssql.limitOffset,
  },
  oracle: {
    identQuote: pickIdentQuote(DIALECTS.oracle.identQuote),
    stringEscape: DIALECTS.oracle.stringEscape,
    booleanLiteral: DIALECTS.oracle.booleanLiteral,
    placeholder: DIALECTS.oracle.placeholder,
    limitOffset: DIALECTS.oracle.limitOffset,
  },
  sqlite: {
    identQuote: pickIdentQuote(DIALECTS.sqlite.identQuote),
    stringEscape: DIALECTS.sqlite.stringEscape,
    booleanLiteral: DIALECTS.sqlite.booleanLiteral,
    placeholder: DIALECTS.sqlite.placeholder,
    limitOffset: DIALECTS.sqlite.limitOffset,
  },
  snowflake: {
    identQuote: pickIdentQuote(DIALECTS.snowflake.identQuote),
    stringEscape: DIALECTS.snowflake.stringEscape,
    booleanLiteral: DIALECTS.snowflake.booleanLiteral,
    placeholder: DIALECTS.snowflake.placeholder,
    limitOffset: DIALECTS.snowflake.limitOffset,
  },
  bigquery: {
    identQuote: pickIdentQuote(DIALECTS.bigquery.identQuote),
    stringEscape: DIALECTS.bigquery.stringEscape,
    booleanLiteral: DIALECTS.bigquery.booleanLiteral,
    placeholder: DIALECTS.bigquery.placeholder,
    limitOffset: DIALECTS.bigquery.limitOffset,
  },
  redshift: {
    identQuote: pickIdentQuote(DIALECTS.redshift.identQuote),
    stringEscape: DIALECTS.redshift.stringEscape,
    booleanLiteral: DIALECTS.redshift.booleanLiteral,
    placeholder: DIALECTS.redshift.placeholder,
    limitOffset: DIALECTS.redshift.limitOffset,
  },
  clickhouse: {
    identQuote: pickIdentQuote(DIALECTS.clickhouse.identQuote),
    stringEscape: DIALECTS.clickhouse.stringEscape,
    booleanLiteral: DIALECTS.clickhouse.booleanLiteral,
    placeholder: DIALECTS.clickhouse.placeholder,
    limitOffset: DIALECTS.clickhouse.limitOffset,
  },
  duckdb: {
    identQuote: pickIdentQuote(DIALECTS.duckdb.identQuote),
    stringEscape: DIALECTS.duckdb.stringEscape,
    booleanLiteral: DIALECTS.duckdb.booleanLiteral,
    placeholder: DIALECTS.duckdb.placeholder,
    limitOffset: DIALECTS.duckdb.limitOffset,
  },
  "spark-sql": {
    identQuote: pickIdentQuote(DIALECTS["spark-sql"].identQuote),
    stringEscape: DIALECTS["spark-sql"].stringEscape,
    booleanLiteral: DIALECTS["spark-sql"].booleanLiteral,
    placeholder: DIALECTS["spark-sql"].placeholder,
    limitOffset: DIALECTS["spark-sql"].limitOffset,
  },
  hive: {
    identQuote: pickIdentQuote(DIALECTS.hive.identQuote),
    stringEscape: DIALECTS.hive.stringEscape,
    booleanLiteral: DIALECTS.hive.booleanLiteral,
    placeholder: DIALECTS.hive.placeholder,
    limitOffset: DIALECTS.hive.limitOffset,
  },
};

/* Re-exported for callers that only care about the format kind. */
export const SQL_FORMAT_KIND: FormatKind = "sql";

export function isSqlFormatId(id: FormatId): id is DialectId {
  return Object.prototype.hasOwnProperty.call(DIALECTS, id);
}