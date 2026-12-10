// src/tools/soc2-trust-services-audit-checklist/__tests__/summary.test.ts

import { describe, expect, it } from "vitest";

import {
  defaultAssessment,
  setApplicability,
  setReadiness,
} from "../checklist";
import { computeSummary, formatPercent } from "../summary";
import { TSC_CRITERIA } from "../tsc-catalog";

const SECURITY_CRITERIA = TSC_CRITERIA.filter((c) => c.categoryId === "security");
const FIRST = SECURITY_CRITERIA[0]!.id;
const SECOND = SECURITY_CRITERIA[1]!.id;

describe("computeSummary", () => {
  it("returns N/A percent when nothing applicable is assessed (security only)", () => {
    const data = defaultAssessment(["security"]);
    const summary = computeSummary(data);
    expect(summary.total).toBe(SECURITY_CRITERIA.length);
    expect(summary.applicable).toBe(0);
    expect(summary.notAssessed).toBe(SECURITY_CRITERIA.length);
    expect(summary.percent).toBeNull();
  });

  it("counts implemented as fully covered", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "applicable");
    data = setReadiness(data, FIRST, "implemented");
    const summary = computeSummary(data);
    expect(summary.implemented).toBe(1);
    expect(summary.applicable).toBe(1);
    expect(summary.percent).toBe(100);
  });

  it("weights partially implemented at 50%", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "applicable");
    data = setReadiness(data, FIRST, "partially_implemented");
    data = setApplicability(data, SECOND, "applicable");
    data = setReadiness(data, SECOND, "not_implemented");
    const summary = computeSummary(data);
    expect(summary.applicable).toBe(2);
    expect(summary.partiallyImplemented).toBe(1);
    expect(summary.notImplemented).toBe(1);
    expect(summary.percent).toBe(25);
  });

  it("excludes not_applicable criteria from applicable and percent", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "not_applicable", "n/a");
    data = setApplicability(data, SECOND, "applicable");
    data = setReadiness(data, SECOND, "implemented");
    const summary = computeSummary(data);
    expect(summary.notApplicable).toBe(1);
    expect(summary.applicable).toBe(1);
    expect(summary.percent).toBe(100);
  });

  it("only counts criteria in selected categories (security always in)", () => {
    const data = defaultAssessment(["security"]);
    const summary = computeSummary(data);
    const privacy = summary.byCategory.find((c) => c.categoryId === "privacy");
    expect(privacy).toBeUndefined();
  });

  it("includes privacy rows when privacy is selected", () => {
    const data = defaultAssessment(["security", "privacy"]);
    const summary = computeSummary(data);
    const privacy = summary.byCategory.find((c) => c.categoryId === "privacy");
    expect(privacy).toBeDefined();
    expect(privacy!.total).toBeGreaterThan(0);
  });
});

describe("formatPercent", () => {
  it("renders N/A for null", () => {
    expect(formatPercent(null)).toBe("N/A");
  });
  it("renders whole numbers without decimals", () => {
    expect(formatPercent(100)).toBe("100%");
  });
  it("renders one decimal for fractional values", () => {
    expect(formatPercent(87.5)).toBe("87.5%");
  });
});