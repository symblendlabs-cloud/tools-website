import { describe, expect, it } from "vitest";
import { emitSqlStatement } from "../emitters/sql";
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
import type {
  NormalizedDelete,
  NormalizedInsert,
  NormalizedSelect,
  NormalizedStatement,
  NormalizedTruncate,
  NormalizedUpdate,
  NormTableRef,
} from "../types";

function table(name: string): NormTableRef {
  return { table: name, schema: null, alias: null };
}

function select(overrides: Partial<NormalizedSelect>): NormalizedSelect {
  return {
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
    ...overrides,
  };
}

function selectStatement(overrides: Partial<NormalizedSelect>): NormalizedStatement {
  return { kind: "select", select: select(overrides) };
}

describe("emitters/sql", () => {
  it("emits a SELECT for postgres", () => {
    const r = emitSqlStatement("postgres", selectStatement({
      items: [{ expr: { kind: "column", column: { name: "id", table: null } }, alias: null }],
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "status", table: null } },
        right: { kind: "string", stringValue: "active" },
      },
      limit: { limit: 10, offset: null },
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("SELECT");
    expect(r.output).toContain('"id"');
    expect(r.output).toContain("LIMIT 10");
  });

  it("emits MySQL LIMIT offset, limit", () => {
    const r = emitSqlStatement("mysql", selectStatement({ limit: { limit: 10, offset: 5 } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("LIMIT 5, 10");
  });

  it("emits INSERT", () => {
    const insert: NormalizedInsert = {
      kind: "insert",
      table: table("users"),
      columns: ["id", "name"],
      values: [
        [{ kind: "number", numberValue: 1 }, { kind: "string", stringValue: "a" }],
      ],
      onConflict: null,
      onConflictAssignments: null,
      returning: [],
    };
    const r = emitSqlStatement("postgres", { kind: "insert", insert });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("INSERT INTO");
    expect(r.output).toContain("(1, 'a')");
  });

  it("emits UPDATE with WHERE", () => {
    const update: NormalizedUpdate = {
      kind: "update",
      table: table("users"),
      assignments: [{ column: { name: "status", table: null }, value: { kind: "string", stringValue: "x" } }],
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "id", table: null } },
        right: { kind: "number", numberValue: 1 },
      },
      returning: [],
    };
    const r = emitSqlStatement("postgres", { kind: "update", update });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("UPDATE");
    expect(r.output).toContain("WHERE");
  });

  it("emits DELETE", () => {
    const del: NormalizedDelete = {
      kind: "delete",
      table: table("users"),
      where: null,
      returning: [],
    };
    const r = emitSqlStatement("sqlite", { kind: "delete", delete: del });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("DELETE FROM");
  });

  it("emits TRUNCATE", () => {
    const tr: NormalizedTruncate = {
      kind: "truncate",
      table: table("users"),
      restartIdentity: false,
      cascade: false,
    };
    const r = emitSqlStatement("postgres", { kind: "truncate", truncate: tr });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("TRUNCATE TABLE");
  });
});

describe("targets/mongodb", () => {
  it("emits find for simple SELECT", () => {
    const r = mongoTranslate(selectStatement({
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "status", table: null } },
        right: { kind: "string", stringValue: "active" },
      },
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("db.users.find(");
  });

  it("emits insertOne", () => {
    const r = mongoTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("users"),
        columns: ["id"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("insertOne");
  });

  it("emits deleteMany", () => {
    const r = mongoTranslate({ kind: "delete", delete: { kind: "delete", table: table("users"), where: null, returning: [] } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("deleteMany");
  });
});

describe("targets/dynamodb", () => {
  it("emits Scan request for simple SELECT", () => {
    const r = dynamoTranslate(selectStatement({
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "status", table: null } },
        right: { kind: "string", stringValue: "active" },
      },
      limit: { limit: 10, offset: null },
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const parsed = JSON.parse(r.output) as Record<string, unknown>;
    expect(parsed["TableName"]).toBe("users");
    expect(parsed["FilterExpression"]).toBeDefined();
  });

  it("emits PutItem for insert", () => {
    const r = dynamoTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("users"),
        columns: ["id"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const parsed = JSON.parse(r.output) as Record<string, unknown>;
    expect(parsed["Item"]).toBeDefined();
  });

  it("refuses truncate with a reason", () => {
    const r = dynamoTranslate({
      kind: "truncate",
      truncate: { kind: "truncate", table: table("users"), restartIdentity: false, cascade: false },
    });
    expect(r.ok).toBe(false);
  });
});

describe("targets/cassandra-cql", () => {
  it("emits SELECT for simple SELECT", () => {
    const r = cqlTranslate(selectStatement({ limit: { limit: 10, offset: null } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("SELECT");
    expect(r.output).toContain("LIMIT 10");
  });

  it("emits INSERT", () => {
    const r = cqlTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("users"),
        columns: ["id"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("INSERT INTO");
  });

  it("emits TRUNCATE", () => {
    const r = cqlTranslate({
      kind: "truncate",
      truncate: { kind: "truncate", table: table("users"), restartIdentity: false, cascade: false },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("TRUNCATE");
  });
});

describe("targets/couchbase-n1ql", () => {
  it("emits SELECT", () => {
    const r = n1qlTranslate(selectStatement({ limit: { limit: 5, offset: null } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("SELECT");
    expect(r.output).toContain("LIMIT 5");
  });

  it("emits UPSERT", () => {
    const r = n1qlTranslate({
      kind: "upsert",
      upsert: {
        kind: "upsert",
        table: table("users"),
        columns: ["id"],
        values: [{ kind: "number", numberValue: 1 }],
        conflictTarget: ["id"],
        assignments: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("UPSERT INTO");
  });

  it("refuses truncate", () => {
    const r = n1qlTranslate({
      kind: "truncate",
      truncate: { kind: "truncate", table: table("users"), restartIdentity: false, cascade: false },
    });
    expect(r.ok).toBe(false);
  });
});

describe("targets/elasticsearch-dsl", () => {
  it("emits search body for SELECT", () => {
    const r = esTranslate(selectStatement({ limit: { limit: 10, offset: null } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const parsed = JSON.parse(r.output) as { index: string; body: Record<string, unknown> };
    expect(parsed.index).toBe("users");
    expect(parsed.body["size"]).toBe(10);
  });

  it("emits bulk index for insert", () => {
    const r = esTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("users"),
        columns: ["id"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain('"index"');
  });

  it("refuses delete without WHERE", () => {
    const r = esTranslate({ kind: "delete", delete: { kind: "delete", table: table("users"), where: null, returning: [] } });
    expect(r.ok).toBe(false);
  });
});

describe("targets/firestore", () => {
  it("emits collection().where().limit() for SELECT", () => {
    const r = firestoreTranslate(selectStatement({
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "status", table: null } },
        right: { kind: "string", stringValue: "active" },
      },
      limit: { limit: 10, offset: null },
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain('collection("users")');
    expect(r.output).toContain(".limit(10)");
  });

  it("emits add() for insert", () => {
    const r = firestoreTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("users"),
        columns: ["id"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain(".add(");
  });

  it("refuses create-table", () => {
    const r = firestoreTranslate({
      kind: "create-table",
      createTable: {
        kind: "create-table",
        table: table("users"),
        ifNotExists: false,
        columns: [],
        primaryKey: [],
        unsupported: [],
      },
    });
    expect(r.ok).toBe(false);
  });
});

describe("targets/couchdb-mango", () => {
  it("emits selector JSON for SELECT", () => {
    const r = mangoTranslate(selectStatement({ limit: { limit: 10, offset: null } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const parsed = JSON.parse(r.output) as Record<string, unknown>;
    expect(parsed["selector"]).toBeDefined();
    expect(parsed["limit"]).toBe(10);
  });

  it("emits _bulk_docs for multi-row insert", () => {
    const r = mangoTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("users"),
        columns: ["id"],
        values: [[{ kind: "number", numberValue: 1 }], [{ kind: "number", numberValue: 2 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("_bulk_docs");
  });
});

describe("targets/azure-cosmos-sql", () => {
  it("emits SELECT with OFFSET/LIMIT", () => {
    const r = cosmosTranslate(selectStatement({ limit: { limit: 10, offset: 0 } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("OFFSET 0 LIMIT 10");
  });

  it("emits UPSERT", () => {
    const r = cosmosTranslate({
      kind: "upsert",
      upsert: {
        kind: "upsert",
        table: table("users"),
        columns: ["id"],
        values: [{ kind: "number", numberValue: 1 }],
        conflictTarget: ["id"],
        assignments: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("UPSERT INTO");
  });
});

describe("targets/arangodb-aql", () => {
  it("emits FOR/FILTER/RETURN for SELECT", () => {
    const r = aqlTranslate(selectStatement({
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "status", table: null } },
        right: { kind: "string", stringValue: "active" },
      },
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("FOR");
    expect(r.output).toContain("FILTER");
    expect(r.output).toContain("RETURN");
  });

  it("emits INSERT INTO", () => {
    const r = aqlTranslate({
      kind: "insert",
      insert: {
        kind: "insert",
        table: table("users"),
        columns: ["id"],
        values: [[{ kind: "number", numberValue: 1 }]],
        onConflict: null,
        onConflictAssignments: null,
        returning: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("INSERT");
  });
});

describe("targets/neo4j-cypher", () => {
  it("emits MATCH/RETURN for SELECT", () => {
    const r = cypherTranslate(selectStatement({
      where: {
        kind: "comparison",
        operator: "=",
        left: { kind: "column", column: { name: "status", table: null } },
        right: { kind: "string", stringValue: "active" },
      },
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("MATCH");
    expect(r.output).toContain("RETURN");
  });

  it("emits MERGE for upsert", () => {
    const r = cypherTranslate({
      kind: "upsert",
      upsert: {
        kind: "upsert",
        table: table("User"),
        columns: ["id"],
        values: [{ kind: "number", numberValue: 1 }],
        conflictTarget: ["id"],
        assignments: [],
      },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("MERGE");
  });

  it("refuses create-table", () => {
    const r = cypherTranslate({
      kind: "create-table",
      createTable: {
        kind: "create-table",
        table: table("User"),
        ifNotExists: false,
        columns: [],
        primaryKey: [],
        unsupported: [],
      },
    });
    expect(r.ok).toBe(false);
  });
});

describe("targets/influxdb-flux", () => {
  it("emits from/filter/limit for SELECT", () => {
    const r = fluxTranslate(selectStatement({ limit: { limit: 10, offset: null } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("from(");
    expect(r.output).toContain("filter(");
    expect(r.output).toContain("limit(n: 10)");
  });

  it("refuses insert", () => {
    const r = fluxTranslate({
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
    expect(r.ok).toBe(false);
  });
});

describe("targets/redis", () => {
  it("emits FT.SEARCH for SELECT", () => {
    const r = redisTranslate(selectStatement({ limit: { limit: 10, offset: 0 } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toContain("FT.SEARCH");
    expect(r.output).toContain("LIMIT 0 10");
  });

  it("refuses insert", () => {
    const r = redisTranslate({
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
    expect(r.ok).toBe(false);
  });
});