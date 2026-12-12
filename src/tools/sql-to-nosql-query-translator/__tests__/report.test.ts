import { describe, expect, it } from "vitest";
import { buildReport, constructLabel, isWriteStatement, statementKindLabel, summarizeReasons } from "../report";
import { CAPABILITY } from "../capability";
import type { Reason, SqlSpan } from "../types";

describe("buildReport", () => {
  it("returns canTranslate=true and no reasons for translated-only input", () => {
    const report = buildReport({
      source: "postgres",
      target: "mongodb",
      detected: [{ construct: "select" }],
    });
    expect(report.canTranslate).toBe(true);
    expect(report.reasons).toHaveLength(0);
    expect(report.notes).toHaveLength(0);
  });

  it("produces a refused reason for unsupported constructs", () => {
    const report = buildReport({
      source: "postgres",
      target: "dynamodb",
      detected: [{ construct: "group-by" }],
    });
    expect(report.canTranslate).toBe(false);
    expect(report.reasons).toHaveLength(1);
    expect(report.reasons[0]!.severity).toBe("error");
    expect(report.reasons[0]!.code).toBe(CAPABILITY["group-by"].dynamodb.code);
  });

  it("produces a warn note for reported constructs", () => {
    const report = buildReport({
      source: "postgres",
      target: "dynamodb",
      detected: [{ construct: "order-by" }],
    });
    expect(report.canTranslate).toBe(true);
    expect(report.reasons).toHaveLength(0);
    expect(report.notes).toHaveLength(1);
    expect(report.notes[0]!.severity).toBe("warn");
  });

  it("attaches sqlSpan to the reason when provided", () => {
    const span: SqlSpan = { start: 0, end: 5 };
    const report = buildReport({
      source: "postgres",
      target: "dynamodb",
      detected: [{ construct: "join-inner", span }],
    });
    expect(report.reasons).toHaveLength(1);
    expect(report.reasons[0]!.sqlSpan).toEqual(span);
  });

  it("omits sqlSpan when not provided", () => {
    const report = buildReport({
      source: "postgres",
      target: "dynamodb",
      detected: [{ construct: "join-inner" }],
    });
    expect(report.reasons[0]!.sqlSpan).toBeUndefined();
  });

  it("collects multiple reasons and notes separately", () => {
    const report = buildReport({
      source: "postgres",
      target: "dynamodb",
      detected: [
        { construct: "join-inner" },
        { construct: "subquery" },
        { construct: "order-by" },
      ],
    });
    expect(report.reasons).toHaveLength(2);
    expect(report.notes).toHaveLength(1);
    expect(report.canTranslate).toBe(false);
  });
});

describe("summarizeReasons", () => {
  it("returns empty string for no reasons", () => {
    expect(summarizeReasons([])).toBe("");
  });

  it("returns the single message for one reason", () => {
    const reason: Reason = {
      code: "X",
      severity: "error",
      construct: "c",
      target: "mongodb",
      message: "only one",
    };
    expect(summarizeReasons([reason])).toBe("only one");
  });

  it("appends a count suffix when multiple reasons exist", () => {
    const make = (message: string): Reason => ({
      code: "X",
      severity: "error",
      construct: "c",
      target: "mongodb",
      message,
    });
    expect(summarizeReasons([make("first"), make("second"), make("third")])).toBe(
      "first (+2 more)",
    );
  });
});

describe("constructLabel", () => {
  it("returns a human label for known constructs", () => {
    expect(constructLabel("select")).toBe("SELECT");
  });

  it("returns an uppercased label for unknown constructs", () => {
    expect(constructLabel("window")).toBe("WINDOW");
  });
});

describe("statementKindLabel / isWriteStatement", () => {
  it("labels every statement kind", () => {
    expect(statementKindLabel("select")).toBe("SELECT");
    expect(statementKindLabel("insert")).toBe("INSERT");
    expect(statementKindLabel("create-table")).toBe("CREATE TABLE");
    expect(statementKindLabel("drop-index")).toBe("DROP INDEX");
  });

  it("flags writes", () => {
    expect(isWriteStatement("insert")).toBe(true);
    expect(isWriteStatement("update")).toBe(true);
    expect(isWriteStatement("delete")).toBe(true);
    expect(isWriteStatement("truncate")).toBe(true);
    expect(isWriteStatement("create-table")).toBe(true);
    expect(isWriteStatement("select")).toBe(false);
  });
});