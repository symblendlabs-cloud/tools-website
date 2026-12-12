import type { FormatId, TargetId } from "../types";
import type { TargetModule } from "../translate";

export interface TargetSpec {
  id: TargetId;
  label: string;
  loader: () => Promise<TargetModule>;
}

export const TARGETS: Readonly<Record<TargetId, TargetSpec>> = {
  mongodb: {
    id: "mongodb",
    label: "MongoDB",
    loader: () => import("./mongodb"),
  },
  dynamodb: {
    id: "dynamodb",
    label: "Amazon DynamoDB",
    loader: () => import("./dynamodb"),
  },
  "cassandra-cql": {
    id: "cassandra-cql",
    label: "Apache Cassandra (CQL)",
    loader: () => import("./cassandra-cql"),
  },
  "couchbase-n1ql": {
    id: "couchbase-n1ql",
    label: "Couchbase (N1QL)",
    loader: () => import("./couchbase-n1ql"),
  },
  "elasticsearch-dsl": {
    id: "elasticsearch-dsl",
    label: "Elasticsearch DSL",
    loader: () => import("./elasticsearch-dsl"),
  },
  firestore: {
    id: "firestore",
    label: "Firestore",
    loader: () => import("./firestore"),
  },
  "couchdb-mango": {
    id: "couchdb-mango",
    label: "CouchDB (Mango)",
    loader: () => import("./couchdb-mango"),
  },
  "azure-cosmos-sql": {
    id: "azure-cosmos-sql",
    label: "Azure Cosmos DB (SQL API)",
    loader: () => import("./azure-cosmos-sql"),
  },
  "arangodb-aql": {
    id: "arangodb-aql",
    label: "ArangoDB (AQL)",
    loader: () => import("./arangodb-aql"),
  },
  "neo4j-cypher": {
    id: "neo4j-cypher",
    label: "Neo4j (Cypher)",
    loader: () => import("./neo4j-cypher"),
  },
  "influxdb-flux": {
    id: "influxdb-flux",
    label: "InfluxDB (Flux)",
    loader: () => import("./influxdb-flux"),
  },
  redis: {
    id: "redis",
    label: "Redis (RediSearch)",
    loader: () => import("./redis"),
  },
};

export const TARGET_SPECS: ReadonlyArray<TargetSpec> = Object.keys(
  TARGETS,
).map((id) => TARGETS[id as TargetId]);

export function getTargetSpec(id: TargetId): TargetSpec {
  return TARGETS[id];
}

export function isTargetId(id: FormatId): id is TargetId {
  return Object.prototype.hasOwnProperty.call(TARGETS, id);
}