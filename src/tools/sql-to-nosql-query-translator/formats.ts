import { DIALECTS, SQL_EMIT_SPEC, type DialectSpec, type SqlEmitSpec } from "./dialects";
import type { DialectId, FormatId, FormatKind, TargetId } from "./types";

export interface NoSqlFormatSpec {
  id: TargetId;
  label: string;
  kind: "nosql";
  canParse: boolean;
  canEmit: boolean;
}

export interface SqlFormatSpec {
  id: DialectId;
  label: string;
  kind: "sql";
  canParse: boolean;
  canEmit: boolean;
  parserDatabase: string;
  emit: SqlEmitSpec;
  spec: DialectSpec;
}

export type FormatSpec = SqlFormatSpec | NoSqlFormatSpec;

const NOSQL_FORMATS: ReadonlyArray<NoSqlFormatSpec> = [
  { id: "mongodb", label: "MongoDB", kind: "nosql", canParse: true, canEmit: true },
  { id: "dynamodb", label: "Amazon DynamoDB", kind: "nosql", canParse: true, canEmit: true },
  { id: "cassandra-cql", label: "Apache Cassandra (CQL)", kind: "nosql", canParse: true, canEmit: true },
  { id: "couchbase-n1ql", label: "Couchbase (N1QL)", kind: "nosql", canParse: true, canEmit: true },
  { id: "elasticsearch-dsl", label: "Elasticsearch DSL", kind: "nosql", canParse: true, canEmit: true },
  { id: "firestore", label: "Firestore", kind: "nosql", canParse: true, canEmit: true },
  { id: "couchdb-mango", label: "CouchDB (Mango)", kind: "nosql", canParse: true, canEmit: true },
  { id: "azure-cosmos-sql", label: "Azure Cosmos DB (SQL API)", kind: "nosql", canParse: true, canEmit: true },
  { id: "arangodb-aql", label: "ArangoDB (AQL)", kind: "nosql", canParse: true, canEmit: true },
  { id: "neo4j-cypher", label: "Neo4j (Cypher)", kind: "nosql", canParse: true, canEmit: true },
  { id: "influxdb-flux", label: "InfluxDB (Flux)", kind: "nosql", canParse: true, canEmit: true },
  { id: "redis", label: "Redis (RediSearch)", kind: "nosql", canParse: true, canEmit: true },
];

function buildSqlFormat(id: DialectId): SqlFormatSpec {
  const spec = DIALECTS[id];
  return {
    id,
    label: spec.label,
    kind: "sql",
    canParse: true,
    canEmit: true,
    parserDatabase: spec.parserDatabase,
    emit: SQL_EMIT_SPEC[id],
    spec,
  };
}

const SQL_FORMATS: ReadonlyArray<SqlFormatSpec> = (
  Object.keys(DIALECTS) as DialectId[]
).map(buildSqlFormat);

export const SQL_FORMAT_IDS: ReadonlyArray<DialectId> = SQL_FORMATS.map(
  (f) => f.id,
);

export const NOSQL_FORMAT_IDS: ReadonlyArray<TargetId> = NOSQL_FORMATS.map(
  (f) => f.id,
);

export const FORMAT_IDS: ReadonlyArray<FormatId> = [
  ...SQL_FORMAT_IDS,
  ...NOSQL_FORMAT_IDS,
];

export const FORMATS: Readonly<Record<FormatId, FormatSpec>> = (() => {
  const map: Partial<Record<FormatId, FormatSpec>> = {};
  for (const f of SQL_FORMATS) map[f.id] = f;
  for (const f of NOSQL_FORMATS) map[f.id] = f;
  return map as Record<FormatId, FormatSpec>;
})();

export function getFormat(id: FormatId): FormatSpec {
  return FORMATS[id];
}

export function formatKind(id: FormatId): FormatKind {
  return FORMATS[id].kind;
}

export function isSqlFormat(id: FormatId): id is DialectId {
  return FORMATS[id].kind === "sql";
}

export function isNoSqlFormat(id: FormatId): id is TargetId {
  return FORMATS[id].kind === "nosql";
}

export function formatsByKind(kind: FormatKind): ReadonlyArray<FormatSpec> {
  return kind === "sql" ? SQL_FORMATS : NOSQL_FORMATS;
}

export function getDirection(source: FormatId, target: FormatId): "sql-sql" | "sql-nosql" | "nosql-nosql" | "nosql-sql" {
  const s = formatKind(source);
  const t = formatKind(target);
  if (s === "sql" && t === "sql") return "sql-sql";
  if (s === "sql" && t === "nosql") return "sql-nosql";
  if (s === "nosql" && t === "nosql") return "nosql-nosql";
  return "nosql-sql";
}