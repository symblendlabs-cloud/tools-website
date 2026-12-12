import { describe, expect, it } from "vitest";
import { translate as mongoTranslate } from "../targets/mongodb";
import { translate as dynamoTranslate } from "../targets/dynamodb";
import { translate as cqlTranslate } from "../targets/cassandra-cql";
import { translate as n1qlTranslate } from "../targets/couchbase-n1ql";
import { translate as esTranslate } from "../targets/elasticsearch-dsl";
import { translate as firestoreTranslate } from "../targets/firestore";
import { translate as mangoTranslate } from "../targets/couchdb-mango";
import { translate as cosmosTranslate } from "../targets/azure-cosmos-sql";
import { translate as aqlTranslate } from "../targets/arangodb-aql";
import { translate as cypherTranslate } from "../targets/neo4j-cypher";
import { translate as fluxTranslate } from "../targets/influxdb-flux";
import { translate as redisTranslate } from "../targets/redis";
import type { NormalizedStatement, NormTableRef } from "../types";

function table(name: string): NormTableRef {
  return { table: name, schema: null, alias: null };
}

function selectStatement(): NormalizedStatement {
  return {
    kind: "select",
    select: {
      kind: "select",
      distinct: false,
      distinctOn: null,
      items: [{ expr: { kind: "star" }, alias: null }],
      from: { base: table("users"), joins: [] },
      where: null,
      groupBy: [],
      having: null,
      orderBy: [],
      limit: { limit: null, offset: null },
      unsupported: [],
    },
  };
}

function whereStatement(): NormalizedStatement {
  return {
    kind: "select",
    select: {
      kind: "select",
      distinct: false,
      distinctOn: null,
      items: [{ expr: { kind: "star" }, alias: null }],
      from: { base: table("users"), joins: [] },
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "status", table: null } },
        right: { kind: "string", stringValue: "active" },
      },
      groupBy: [],
      having: null,
      orderBy: [],
      limit: { limit: null, offset: null },
      unsupported: [],
    },
  };
}

describe("targets produce output for a simple SELECT", () => {
  const targets: ReadonlyArray<[string, (s: NormalizedStatement) => { ok: boolean }]> = [
    ["mongodb", mongoTranslate],
    ["dynamodb", dynamoTranslate],
    ["cassandra-cql", cqlTranslate],
    ["couchbase-n1ql", n1qlTranslate],
    ["elasticsearch-dsl", esTranslate],
    ["firestore", firestoreTranslate],
    ["couchdb-mango", mangoTranslate],
    ["azure-cosmos-sql", cosmosTranslate],
    ["arangodb-aql", aqlTranslate],
    ["neo4j-cypher", cypherTranslate],
    ["influxdb-flux", fluxTranslate],
    ["redis", redisTranslate],
  ];

  it.each(targets)("%s translates a simple SELECT", (_name, translate) => {
    const result = translate(selectStatement());
    expect(result.ok).toBe(true);
  });

  it.each(targets)("%s translates a WHERE SELECT", (_name, translate) => {
    const result = translate(whereStatement());
    expect(result.ok).toBe(true);
  });
});

describe("write refusal for read-only targets", () => {
  it("flux refuses an INSERT", () => {
    const result = fluxTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("cpu"),
        columns: ["v"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(result.ok).toBe(false);
  });

  it("redis refuses an INSERT", () => {
    const result = redisTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("idx"),
        columns: ["v"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(result.ok).toBe(false);
  });
});