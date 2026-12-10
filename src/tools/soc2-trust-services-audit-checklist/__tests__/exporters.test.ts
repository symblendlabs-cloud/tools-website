// src/tools/soc2-trust-services-audit-checklist/__tests__/exporters.test.ts

import { describe, expect, it } from "vitest";

import { defaultAssessment, setApplicability, setReadiness } from "../checklist";
import {
  buildChecklistCsv,
  buildSummaryCsv,
  buildProjectJson,
  MIME,
} from "../exporters";
import { TSC_CRITERIA } from "../tsc-catalog";

const FIRST = TSC_CRITERIA.find((c) => c.categoryId === "security")!.id;
const SECOND = TSC_CRITERIA.filter((c) => c.categoryId === "security")[1]!.id;

function sample() {
  let data = defaultAssessment(["security", "privacy"]);
  data = setApplicability(data, FIRST, "applicable");
  data = setReadiness(data, FIRST, "implemented", "policy-1");
  data = setApplicability(data, SECOND, "not_applicable", "out of scope");
  return data;
}

describe("export MIME types", () => {
  it("exposes expected MIME constants", () => {
    expect(MIME.csv).toBe("text/csv");
    expect(MIME.json).toBe("application/json");
    expect(MIME.pdf).toBe("application/pdf");
  });
});

describe("buildChecklistCsv", () => {
  it("includes a header row and one row per criterion", () => {
    const csv = buildChecklistCsv(sample());
    const lines = csv.split("\n");
    expect(lines[0]!.toLowerCase()).toContain("criterion");
    expect(lines.length).toBeGreaterThan(1);
  });

  it("escapes commas and quotes in evidence text", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "applicable");
    data = setReadiness(data, FIRST, "implemented", 'note, with "quotes"');
    const csv = buildChecklistCsv(data);
    expect(csv).toContain('"note, with ""quotes"""');
  });
});

describe("buildSummaryCsv", () => {
  it("includes overall and per-category rows", () => {
    const csv = buildSummaryCsv(sample());
    expect(csv.toLowerCase()).toContain("overall");
    expect(csv.toLowerCase()).toContain("security");
  });
});

describe("buildProjectJson", () => {
  it("round-trips through JSON.stringify and back", () => {
    const data = sample();
    const text = buildProjectJson(data);
    const parsed = JSON.parse(text);
    expect(parsed.readiness[FIRST].status).toBe("implemented");
    expect(parsed.readiness[FIRST].evidenceRefs).toBe("policy-1");
    expect(parsed.applicability[SECOND].state).toBe("not_applicable");
    expect(parsed.applicability[SECOND].justification).toBe("out of scope");
  });
});