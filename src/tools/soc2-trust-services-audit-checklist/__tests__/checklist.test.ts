// src/tools/soc2-trust-services-audit-checklist/__tests__/checklist.test.ts

import { describe, expect, it } from "vitest";

import {
  defaultApplicability,
  defaultAssessment,
  defaultReadiness,
  deriveAllStates,
  deriveCriterionState,
  isComplete,
  normalizeSelection,
  setApplicability,
  setReadiness,
  validateAssessment,
} from "../checklist";
import { LIMITS } from "../schema";
import { TSC_CRITERIA } from "../tsc-catalog";

const FIRST = TSC_CRITERIA[0]!.id;

describe("checklist defaults", () => {
  it("defaultApplicability covers every criterion as not_assessed", () => {
    const map = defaultApplicability();
    expect(Object.keys(map)).toHaveLength(TSC_CRITERIA.length);
    for (const c of TSC_CRITERIA) {
      expect(map[c.id]).toEqual({ criterionId: c.id, state: "not_assessed" });
    }
  });

  it("defaultReadiness covers every criterion as not_assessed", () => {
    const map = defaultReadiness();
    expect(Object.keys(map)).toHaveLength(TSC_CRITERIA.length);
    for (const c of TSC_CRITERIA) {
      expect(map[c.id]).toEqual({ criterionId: c.id, status: "not_assessed" });
    }
  });

  it("normalizeSelection always includes security and de-duplicates", () => {
    expect(normalizeSelection([])).toEqual(["security"]);
    expect(normalizeSelection(["privacy", "privacy"])).toEqual([
      "security",
      "privacy",
    ]);
    const order = normalizeSelection([
      "privacy",
      "availability",
      "security",
      "confidentiality",
    ]);
    expect(order[0]).toBe("security");
  });
});

describe("checklist transitions", () => {
  it("setApplicability stores justification for not_applicable", () => {
    const base = defaultAssessment(["security"]);
    const next = setApplicability(base, FIRST, "not_applicable", "No scope.");
    expect(next.applicability[FIRST]).toEqual({
      criterionId: FIRST,
      state: "not_applicable",
      justification: "No scope.",
    });
  });

  it("setApplicability drops justification when state is applicable", () => {
    const base = defaultAssessment(["security"]);
    const next = setApplicability(base, FIRST, "applicable", "ignored");
    expect(next.applicability[FIRST]).toEqual({
      criterionId: FIRST,
      state: "applicable",
    });
  });

  it("setReadiness records evidence and marks reviewed when transitioning", () => {
    const base = defaultAssessment(["security"]);
    const next = setReadiness(base, FIRST, "implemented", "policy-123");
    expect(next.readiness[FIRST]!.status).toBe("implemented");
    expect(next.readiness[FIRST]!.evidenceRefs).toBe("policy-123");
    expect(next.readiness[FIRST]!.reviewed).toBe(true);
  });

  it("setReadiness ignores unknown criterion ids", () => {
    const base = defaultAssessment(["security"]);
    const next = setReadiness(base, "NOT-A-REAL-ID", "implemented");
    expect(next).toBe(base);
  });

  it("clips oversize evidence notes", () => {
    const base = defaultAssessment(["security"]);
    const long = "y".repeat(LIMITS.maxNotesLength + 50);
    const next = setReadiness(base, FIRST, "implemented", long);
    expect(next.readiness[FIRST]!.evidenceRefs?.length).toBe(LIMITS.maxNotesLength);
  });
});

describe("derived state", () => {
  it("returns excluded when applicability is not_applicable", () => {
    const state = deriveCriterionState(
      { criterionId: FIRST, state: "not_applicable" },
      { criterionId: FIRST, status: "implemented" },
    );
    expect(state).toBe("excluded");
  });

  it("returns not_assessed when applicability is not_assessed", () => {
    expect(deriveCriterionState(undefined, undefined)).toBe("not_assessed");
  });

  it("maps readiness to derived state", () => {
    const app = { criterionId: FIRST, state: "applicable" as const };
    expect(deriveCriterionState(app, { criterionId: FIRST, status: "implemented" })).toBe("covered");
    expect(
      deriveCriterionState(app, { criterionId: FIRST, status: "partially_implemented" }),
    ).toBe("partial");
    expect(deriveCriterionState(app, { criterionId: FIRST, status: "planned" })).toBe("planned");
    expect(
      deriveCriterionState(app, { criterionId: FIRST, status: "not_implemented" }),
    ).toBe("gap");
    expect(deriveCriterionState(app, { criterionId: FIRST, status: "not_assessed" })).toBe(
      "not_assessed",
    );
  });

  it("deriveAllStates returns every criterion", () => {
    const states = deriveAllStates(defaultAssessment(["security"]));
    expect(Object.keys(states)).toHaveLength(TSC_CRITERIA.length);
  });
});

describe("validation", () => {
  it("flags not_applicable without justification", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "not_applicable");
    const issues = validateAssessment(data);
    expect(issues.some((i) => i.criterionId === FIRST)).toBe(true);
    expect(isComplete(data)).toBe(false);
  });

  it("passes when every not_applicable has justification", () => {
    let data = defaultAssessment(["security"]);
    data = setApplicability(data, FIRST, "not_applicable", "out of scope");
    const issues = validateAssessment(data);
    expect(issues).toHaveLength(0);
    expect(isComplete(data)).toBe(true);
  });
});