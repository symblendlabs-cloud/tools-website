import { describe, expect, it } from "vitest";
import { parseMongo } from "../parsers/mongodb";
import { parseDynamo } from "../parsers/dynamodb";
import { parseCql } from "../parsers/cassandra-cql";
import { parseN1ql } from "../parsers/couchbase-n1ql";
import { parseElasticsearchDsl } from "../parsers/elasticsearch-dsl";
import { parseFirestore } from "../parsers/firestore";
import { parseMango } from "../parsers/couchdb-mango";
import { parseCosmosSql } from "../parsers/azure-cosmos-sql";
import { parseAql } from "../parsers/arangodb-aql";
import { parseCypher } from "../parsers/neo4j-cypher";
import { parseFlux } from "../parsers/influxdb-flux";
import { parseRedis } from "../parsers/redis";

describe("parsers/mongodb", () => {
  it("parses find with filter, projection, limit", () => {
    const r = parseMongo('db.users.find({"status":"active"}, {"name":1}).limit(10)');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("users");
    expect(r.select.limit.limit).toBe(10);
    expect(r.select.items).toHaveLength(1);
    expect(r.select.items[0]?.expr.column?.name).toBe("name");
  });

  it("parses aggregate pipeline with $match", () => {
    const r = parseMongo('db.users.aggregate([{"$match":{"status":"active"}},{"$limit":5}])');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.where).not.toBeNull();
    expect(r.select.limit.limit).toBe(5);
  });

  it("rejects unrecognized input", () => {
    const r = parseMongo("not a mongo query");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/dynamodb", () => {
  it("parses FilterExpression with names and values", () => {
    const json = JSON.stringify({
      TableName: "users",
      ProjectionExpression: "#n0",
      FilterExpression: "#n1 = :v0 AND #n2 >= :v1",
      ExpressionAttributeNames: { "#n0": "id", "#n1": "status", "#n2": "age" },
      ExpressionAttributeValues: { ":v0": { S: "active" }, ":v1": { N: "18" } },
      Limit: 25,
    });
    const r = parseDynamo(json);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("users");
    expect(r.select.limit.limit).toBe(25);
    expect(r.select.where).not.toBeNull();
  });

  it("requires TableName", () => {
    const r = parseDynamo("{}");
    expect(r.ok).toBe(false);
  });

  it("rejects invalid JSON", () => {
    const r = parseDynamo("{not json");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/cassandra-cql", () => {
  it("parses SELECT with WHERE and LIMIT", () => {
    const r = parseCql("SELECT id, name FROM users WHERE status = 'active' LIMIT 50;");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("users");
    expect(r.select.limit.limit).toBe(50);
    expect(r.select.items).toHaveLength(2);
  });

  it("rejects non-SELECT", () => {
    const r = parseCql("INSERT INTO users (id) VALUES (1)");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/couchbase-n1ql", () => {
  it("parses SELECT with WHERE", () => {
    const r = parseCql.length >= 0 ? parseN1ql("SELECT id, name FROM users WHERE status = 'active' LIMIT 5;") : { ok: false as const, error: "unreachable" };
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("users");
    expect(r.select.limit.limit).toBe(5);
  });

  it("rejects non-SELECT", () => {
    const r = parseN1ql("UPSERT INTO users (KEY, VALUE) VALUES ('1', {})");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/elasticsearch-dsl", () => {
  it("parses term + range in bool must", () => {
    const json = JSON.stringify({
      _index: "users",
      _source: ["id", "name"],
      query: {
        bool: {
          must: [
            { term: { status: "active" } },
            { range: { age: { gte: 18, lte: 65 } } },
          ],
        },
      },
      size: 10,
    });
    const r = parseElasticsearchDsl(json);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("users");
    expect(r.select.limit.limit).toBe(10);
    expect(r.select.items).toHaveLength(2);
  });

  it("rejects invalid JSON", () => {
    const r = parseElasticsearchDsl("{not json");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/firestore", () => {
  it("parses where-chain", () => {
    const r = parseFirestore("collection('users').where('status', '==', 'active').limit(10)");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("users");
    expect(r.select.limit.limit).toBe(10);
    expect(r.select.where).not.toBeNull();
  });

  it("rejects unrecognized input", () => {
    const r = parseFirestore("not a firestore query");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/couchdb-mango", () => {
  it("parses selector with operators", () => {
    const json = JSON.stringify({
      selector: { status: "active", age: { $gte: 18 } },
      fields: ["id", "name"],
      limit: 20,
    });
    const r = parseMango(json);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.limit.limit).toBe(20);
    expect(r.select.items).toHaveLength(2);
  });

  it("requires selector", () => {
    const r = parseMango("{}");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/azure-cosmos-sql", () => {
  it("parses SELECT with WHERE and OFFSET/LIMIT", () => {
    const r = parseCosmosSql("SELECT c.id FROM c WHERE c.status = 'active' OFFSET 0 LIMIT 10");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.limit.limit).toBe(10);
    expect(r.select.limit.offset).toBe(0);
  });

  it("rejects non-SELECT", () => {
    const r = parseCosmosSql("DELETE FROM c");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/arangodb-aql", () => {
  it("parses FOR/FILTER/RETURN", () => {
    const r = parseAql("FOR u IN users FILTER u.status == 'active' RETURN u");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("users");
    expect(r.select.where).not.toBeNull();
  });

  it("rejects non-FOR input", () => {
    const r = parseAql("SELECT * FROM users");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/neo4j-cypher", () => {
  it("parses MATCH/WHERE/RETURN", () => {
    const r = parseCypher("MATCH (u:User) WHERE u.status = 'active' RETURN u.name");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("User");
    expect(r.select.where).not.toBeNull();
  });

  it("rejects non-MATCH input", () => {
    const r = parseCypher("SELECT * FROM users");
    expect(r.ok).toBe(false);
  });
});

describe("parsers/influxdb-flux", () => {
  it("parses from + filter", () => {
    const text = 'from(bucket: "metrics")\n  |> range(start: -1h)\n  |> filter(fn: (r) => r._measurement == "cpu" and r.host == "a")';
    const r = parseFlux(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.schema).toBe("metrics");
    expect(r.select.where).not.toBeNull();
  });

  it("does not throw on empty input", () => {
    const r = parseFlux("");
    expect(r.ok).toBe(true);
  });
});

describe("parsers/redis", () => {
  it("parses FT.SEARCH with field filter", () => {
    const r = parseRedis("FT.SEARCH idx @status:active LIMIT 0 10");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.from.base.table).toBe("idx");
    expect(r.select.limit.limit).toBe(10);
  });

  it("parses text-only query", () => {
    const r = parseRedis("FT.SEARCH idx hello");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.select.where).not.toBeNull();
  });
});