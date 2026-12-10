// src/tools/soc2-trust-services-audit-checklist/checklist.ts

import { TSC_CRITERIA, isKnownCriterionId } from "./tsc-catalog";
import { LIMITS, clipText } from "./schema";
import type {
  ApplicabilityDecision,
  ApplicabilityState,
  AssessmentData,
  DerivedCriterionState,
  ReadinessAssessment,
  ReadinessStatus,
  TscCategoryId,
} from "./types";

// ---- Applicability --------------------------------------------------------

export function defaultApplicability(): Record<string, ApplicabilityDecision> {
  const map: Record<string, ApplicabilityDecision> = {};
  for (const c of TSC_CRITERIA) {
    map[c.id] = { criterionId: c.id, state: "not_assessed" };
  }
  return map;
}

export function defaultReadiness(): Record<string, ReadinessAssessment> {
  const map: Record<string, ReadinessAssessment> = {};
  for (const c of TSC_CRITERIA) {
    map[c.id] = { criterionId: c.id, status: "not_assessed" };
  }
  return map;
}

export function defaultAssessment(selected: readonly TscCategoryId[]): AssessmentData {
  return {
    selectedCategories: normalizeSelection(selected),
    applicability: defaultApplicability(),
    readiness: defaultReadiness(),
  };
}

/** Security is mandatory; ensures it is first and de-duplicated. */
export function normalizeSelection(selected: readonly TscCategoryId[]): TscCategoryId[] {
  const asSet = new Set<TscCategoryId>(selected);
  asSet.add("security");
  const order: TscCategoryId[] = [
    "security",
    "availability",
    "processing-integrity",
    "confidentiality",
    "privacy",
  ];
  return order.filter((id) => asSet.has(id));
}

export function setApplicability(
  data: AssessmentData,
  criterionId: string,
  state: ApplicabilityState,
  justification?: string,
): AssessmentData {
  if (!isKnownCriterionId(criterionId)) return data;
  const clip = clipText(justification, LIMITS.maxJustificationLength);
  const next: ApplicabilityDecision = { criterionId, state };
  if (state === "not_applicable" && clip.value) {
    next.justification = clip.value;
  }
  return {
    ...data,
    applicability: { ...data.applicability, [criterionId]: next },
  };
}

export function setReadiness(
  data: AssessmentData,
  criterionId: string,
  status: ReadinessStatus,
  evidenceRefs?: string,
): AssessmentData {
  if (!isKnownCriterionId(criterionId)) return data;
  const clip = clipText(evidenceRefs, LIMITS.maxNotesLength);
  const prev = data.readiness[criterionId];
  const next: ReadinessAssessment = {
    criterionId,
    status,
    reviewed: status !== "not_assessed" ? true : prev?.reviewed,
  };
  if (clip.value) next.evidenceRefs = clip.value;
  return {
    ...data,
    readiness: { ...data.readiness, [criterionId]: next },
  };
}

// ---- Derived state --------------------------------------------------------

export function deriveCriterionState(
  applicability: ApplicabilityDecision | undefined,
  readiness: ReadinessAssessment | undefined,
): DerivedCriterionState {
  const app = applicability?.state ?? "not_assessed";
  if (app === "not_applicable") return "excluded";
  if (app === "not_assessed") return "not_assessed";

  const status = readiness?.status ?? "not_assessed";
  switch (status) {
    case "implemented":
      return "covered";
    case "partially_implemented":
      return "partial";
    case "planned":
      return "planned";
    case "not_implemented":
      return "gap";
    case "not_assessed":
    default:
      return "not_assessed";
  }
}

export function deriveAllStates(
  data: AssessmentData,
): Record<string, DerivedCriterionState> {
  const out: Record<string, DerivedCriterionState> = {};
  for (const c of TSC_CRITERIA) {
    out[c.id] = deriveCriterionState(data.applicability[c.id], data.readiness[c.id]);
  }
  return out;
}

// ---- Validation -----------------------------------------------------------

export interface ValidationIssue {
  criterionId: string;
  message: string;
}

export function validateAssessment(data: AssessmentData): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const c of TSC_CRITERIA) {
    const app = data.applicability[c.id]?.state ?? "not_assessed";
    if (app === "not_applicable") {
      const j = data.applicability[c.id]?.justification;
      if (!j || j.trim().length === 0) {
        issues.push({
          criterionId: c.id,
          message: "Not-applicable criteria require a justification.",
        });
      }
    }
  }
  return issues;
}

export function isComplete(data: AssessmentData): boolean {
  return validateAssessment(data).length === 0;
}