import { describe, expect, it } from "vitest";
import { CAPABILITY, allConstructs, getCapabilityEntry, type Construct } from "../capability";
import { FORMAT_IDS } from "../formats";
import type { FormatId } from "../types";

const CONSTRUCTS: ReadonlyArray<Construct> = allConstructs();

const DDL_REFUSED_TARGETS: ReadonlyArray<FormatId> = [
  "dynamodb",
  "elasticsearch-dsl",
  "firestore",
  "couchdb-mango",
  "azure-cosmos-sql",
  "neo4j-cypher",
  "influxdb-flux",
  "redis",
];

describe("capability matrix", () => {
  it("covers every construct", () => {
    expect(CONSTRUCTS.length).toBeGreaterThan(0);
  });

  it("covers every (construct x format) cell", () => {
    for (const construct of CONSTRUCTS) {
      const row = CAPABILITY[construct];
      for (const format of FORMAT_IDS) {
        const cell = row[format];
        expect(cell).toBeDefined();
        expect(cell.status).toBeDefined();
      }
    }
  });

  it("has a code and reason for every non-translated cell", () => {
    for (const construct of CONSTRUCTS) {
      const row = CAPABILITY[construct];
      for (const format of FORMAT_IDS) {
        const cell = row[format];
        if (cell.status !== "translated") {
          expect(cell.code).not.toBe("");
          expect(cell.reason).not.toBe("");
        }
      }
    }
  });

  it("returns a CapabilityEntry for every (construct, format)", () => {
    for (const construct of CONSTRUCTS) {
      for (const format of FORMAT_IDS) {
        const entry = getCapabilityEntry(construct, format);
        expect(entry.construct).toBe(construct);
        expect(entry.status).toBeDefined();
      }
    }
  });

  it("refuses DDL on targets without a query-language DDL surface", () => {
    const ddl: ReadonlyArray<Construct> = [
      "create-table",
      "alter-table",
      "drop-table",
      "create-index",
      "drop-index",
      "create-view",
      "drop-view",
    ];
    for (const construct of ddl) {
      for (const format of DDL_REFUSED_TARGETS) {
        const cell = CAPABILITY[construct][format];
        expect(cell.status).not.toBe("translated");
      }
    }
  });

  it("translates SELECT for every format", () => {
    for (const format of FORMAT_IDS) {
      const cell = CAPABILITY["select"][format];
      expect(cell.status).toBe("translated");
    }
  });
});