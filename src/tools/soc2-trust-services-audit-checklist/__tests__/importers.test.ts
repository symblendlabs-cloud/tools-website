// src/tools/soc2-trust-services-audit-checklist/__tests__/importers.test.ts

import { describe, expect, it } from "vitest";

import { LIMITS } from "../schema";
import { parseCsvChecklist, parseProjectJson } from "../importers";
import { defaultAssessment, setApplicability, setReadiness } from "../checklist";
import { TSC_CRITERIA } from "../tsc-catalog";

const FIRST = TSC_CRITERIA.find((c) => c.categoryId === "security")!.id;

describe("parseCsvChecklist", () => {
  it("imports readiness rows keyed by criterion id", () => {
    const csv = [
      "criterion_id,readiness,evidence",
      `${FIRST},implemented,policy-42`,
    ].join("\n");
    const result = parseCsvChecklist(csv);
    expect(result.diagnostics.find((d) => d.severity === "error")).toBeUndefined();
    expect(result.decisions[FIRST]!.status).toBe("implemented");
    expect(result.decisions[FIRST]!.evidenceRefs).toBe("policy-42");
  });

  it("imports applicability rows", () => {
    const csv = [
      "criterion_id,applicability,justification",
      `${FIRST},not_applicable,Out of current scope`,
    ].join("\n");
    const result = parseCsvChecklist(csv);
    expect(result.applicability[FIRST]!.state).toBe("not_applicable");
    expect(result.applicability[FIRST]!.justification).toBe("Out of current scope");
  });

  it("errors on missing header row", () => {
    const result = parseCsvChecklist(`not,a,valid,header\n${FIRST},implemented,x`);
    expect(result.diagnostics.some((d) => d.severity === "error")).toBe(true);
  });

  it("warns and skips unknown criterion ids", () => {
    const csv = ["criterion_id,readiness,evidence", `NO-SUCH-ID,implemented,x`].join("\n");
    const result = parseCsvChecklist(csv);
    expect(result.decisions["NO-SUCH-ID"]).toBeUndefined();
    expect(result.diagnostics.some((d) => d.severity === "warning")).toBe(true);
  });

  it("warns on unrecognized readiness values", () => {
    const csv = ["criterion_id,readiness,evidence", `${FIRST},looks_good,x`].join("\n");
    const result = parseCsvChecklist(csv);
    expect(result.diagnostics.some((d) => d.severity === "warning")).toBe(true);
  });

  it("enforces maxImportRows", () => {
    const rows: string[] = ["criterion_id,readiness,evidence"];
    for (let i = 0; i < LIMITS.maxImportRows + 5; i += 1) {
      rows.push(`${FIRST},implemented,row-${i}`);
    }
    const result = parseCsvChecklist(rows.join("\n"));
    expect(result.diagnostics.some((d) => d.message.includes("limit"))).toBe(true);
  });
});

describe("parseProjectJson", () => {
  it("round-trips an exported assessment produced by the same tool", () => {
    let data = defaultAssessment(["security", "privacy"]);
    data = setApplicability(data, FIRST, "applicable");
    data = setReadiness(data, FIRST, "implemented", "policy-1");
    const json = JSON.stringify(data);
    const parsed = parseProjectJson(json).data;
    expect(parsed).not.toBeNull();
    expect(parsed!.readiness[FIRST]!.status).toBe("implemented");
    expect(parsed!.readiness[FIRST]!.evidenceRefs).toBe("policy-1");
    expect(parsed!.selectedCategories).toContain("privacy");
  });

  it("errors on malformed JSON", () => {
    const result = parseProjectJson("{ not json");
    expect(result.data).toBeNull();
    expect(result.diagnostics.some((d) => d.severity === "error")).toBe(true);
  });

  it("back-fills missing criteria with defaults", () => {
    const minimal = JSON.stringify({
      selectedCategories: ["security"],
      applicability: {},
      readiness: {},
    });
    const parsed = parseProjectJson(minimal).data;
    expect(parsed).not.toBeNull();
    expect(parsed!.readiness[TSC_CRITERIA[0]!.id]!.status).toBe("not_assessed");
  });
});