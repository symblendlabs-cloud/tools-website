import { describe, it, expect } from "vitest";
import { DIALECTS, DIALECT_IDS, getDialect } from "../dialects";
import type { DialectId } from "../types";

describe("DIALECTS registry", () => {
  it("exposes the full dialect id list", () => {
    const expected: DialectId[] = [
      "postgres",
      "mysql",
      "mariadb",
      "mssql",
      "oracle",
      "sqlite",
      "snowflake",
      "bigquery",
      "redshift",
      "clickhouse",
      "duckdb",
      "spark-sql",
      "hive",
    ];
    expect([...DIALECT_IDS].sort()).toEqual([...expected].sort());
  });

  it("every dialect has a non-empty label and parser database", () => {
    for (const id of DIALECT_IDS) {
      const spec = DIALECTS[id];
      expect(spec.id).toBe(id);
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.parserDatabase.length).toBeGreaterThan(0);
    }
  });

  it("every dialect declares at least one identifier quote style", () => {
    for (const id of DIALECT_IDS) {
      expect(DIALECTS[id].identQuote.length).toBeGreaterThan(0);
    }
  });

  it("getDialect returns the matching spec", () => {
    expect(getDialect("postgres").parserDatabase).toBe("Postgresql");
    expect(getDialect("mysql").limitOffset).toBe("limit-comma");
    expect(getDialect("mssql").limitOffset).toBe("top");
    expect(getDialect("oracle").limitOffset).toBe("fetch-first");
  });
});