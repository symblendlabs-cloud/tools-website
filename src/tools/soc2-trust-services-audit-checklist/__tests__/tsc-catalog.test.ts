// src/tools/soc2-trust-services-audit-checklist/__tests__/tsc-catalog.test.ts

import { describe, expect, it } from "vitest";

import {
  CATEGORIES,
  CATEGORY_COUNTS,
  TSC_CRITERIA,
  TOTAL_CRITERIA,
  criteriaForCategories,
  getCategory,
  getCriterion,
  isKnownCriterionId,
} from "../tsc-catalog";

describe("tsc-catalog", () => {
  it("exposes five categories with unique ids", () => {
    expect(CATEGORIES).toHaveLength(5);
    const ids = CATEGORIES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("marks security as the only mandatory category", () => {
    const mandatory = CATEGORIES.filter((c) => c.mandatory).map((c) => c.id);
    expect(mandatory).toEqual(["security"]);
  });

  it("has unique criterion ids and non-empty labels", () => {
    const ids = TSC_CRITERIA.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of TSC_CRITERIA) {
      expect(c.label.length).toBeGreaterThan(0);
      expect(c.pointsOfFocus.length).toBeGreaterThan(0);
    }
  });

  it("groups criteria under the declared categories", () => {
    for (const c of TSC_CRITERIA) {
      const cat = getCategory(c.categoryId);
      expect(cat).toBeDefined();
    }
  });

  it("agrees between TOTAL_CRITERIA and CATEGORY_COUNTS", () => {
    const sum = (Object.values(CATEGORY_COUNTS) as number[]).reduce(
      (a, b) => a + b,
      0,
    );
    expect(sum).toBe(TOTAL_CRITERIA);
    expect(TOTAL_CRITERIA).toBeGreaterThan(0);
  });

  it("criteriaForCategories always includes security", () => {
    const result = criteriaForCategories(["availability"]);
    const categories = new Set(result.map((c) => c.categoryId));
    expect(categories.has("security")).toBe(true);
    expect(categories.has("availability")).toBe(true);
    expect(categories.has("privacy")).toBe(false);
  });

  it("isKnownCriterionId matches catalog", () => {
    const first = TSC_CRITERIA[0]!.id;
    expect(isKnownCriterionId(first)).toBe(true);
    expect(isKnownCriterionId("NOPE-1")).toBe(false);
    expect(getCriterion(first)?.id).toBe(first);
  });
});