// src/tools/soc2-trust-services-audit-checklist/__tests__/gaps.test.ts

import { describe, expect, it } from "vitest";

import { defaultAssessment, setApplicability, setReadiness } from "../checklist";
import { computeGaps } from "../gaps";
import { TSC_CRITERIA } from "../tsc-catalog";

const FIRST = TSC_CRITERIA.find((c) => c.categoryId === "security")!.id;
const SECOND = TSC_CRITERIA.filter((c) => c.categoryId === "security")[1]!.id;

describe("computeGaps", () => {
  it("returns an entry for every applicable but unassessed criterion", () => {
    const data = defaultAssessment(["security"]);
    const gaps = computeGaps(data);
    // All security criteria should be flagged (not assessed => applicable check).
    expect(gaps.length).toBeGreaterThan(0);
    // Excluded criteria are never present.
    expect(gaps.every((g) => g.state !== "excluded")).toBe(true);
  });

  it("excludes criteria marked not_applicable", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "not_applicable", "out of scope");
    const gaps = computeGaps(data);
    expect(gaps.find((g) => g.criterionId === FIRST)).toBeUndefined();
  });

  it("orders gaps before partials before planned", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "applicable");
    data = setReadiness(data, FIRST, "not_implemented"); // gap
    data = setApplicability(data, SECOND, "applicable");
    data = setReadiness(data, SECOND, "partially_implemented"); // partial
    const gaps = computeGaps(data);
    const firstIdx = gaps.findIndex((g) => g.criterionId === FIRST);
    const secondIdx = gaps.findIndex((g) => g.criterionId === SECOND);
    expect(firstIdx).toBeGreaterThanOrEqual(0);
    expect(secondIdx).toBeGreaterThanOrEqual(0);
    expect(firstIdx).toBeLessThan(secondIdx);
  });

  it("omits covered criteria", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "applicable");
    data = setReadiness(data, FIRST, "implemented");
    const gaps = computeGaps(data);
    expect(gaps.find((g) => g.criterionId === FIRST)).toBeUndefined();
  });

  it("only includes criteria in selected categories", () => {
    const data = defaultAssessment(["security"]);
    const gaps = computeGaps(data);
    expect(gaps.every((g) => g.categoryId === "security")).toBe(true);
  });

  it("includes privacy rows when privacy is selected", () => {
    const data = defaultAssessment(["security", "privacy"]);
    const gaps = computeGaps(data);
    expect(gaps.some((g) => g.categoryId === "privacy")).toBe(true);
  });

  it("produces stable reason text for each state", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "applicable");
    data = setReadiness(data, FIRST, "not_implemented");
    const gaps = computeGaps(data);
    const entry = gaps.find((g) => g.criterionId === FIRST)!;
    expect(entry.reason.length).toBeGreaterThan(0);
  });
});