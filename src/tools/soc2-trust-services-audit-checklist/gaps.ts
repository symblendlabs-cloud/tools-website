// src/tools/soc2-trust-services-audit-checklist/gaps.ts

import { TSC_CRITERIA, categoryLabel } from "./tsc-catalog";
import { deriveAllStates } from "./checklist";
import type {
  AssessmentData,
  DerivedCriterionState,
  GapEntry,
  TscCategoryId,
} from "./types";

const GAP_STATES: readonly DerivedCriterionState[] = ["gap", "partial", "planned"];

const STATE_ORDER: Record<DerivedCriterionState, number> = {
  gap: 0,
  partial: 1,
  planned: 2,
  not_assessed: 3,
  covered: 4,
  excluded: 5,
};

function stateReason(state: DerivedCriterionState): string {
  switch (state) {
    case "gap":
      return "Criterion is applicable but marked not implemented.";
    case "partial":
      return "Criterion is partially implemented; completion required.";
    case "planned":
      return "Criterion is planned but not yet implemented.";
    default:
      return "Criterion requires review.";
  }
}

export function computeGaps(data: AssessmentData): GapEntry[] {
  const states = deriveAllStates(data);
  const out: GapEntry[] = [];
  const selected = new Set<TscCategoryId>(data.selectedCategories);
  selected.add("security");

  for (const c of TSC_CRITERIA) {
    if (!selected.has(c.categoryId)) continue;
    const state: DerivedCriterionState = states[c.id] ?? "not_assessed";
    if (state === "excluded" || state === "covered") continue;

    let reason: string;
    if (GAP_STATES.includes(state)) {
      reason = stateReason(state);
    } else if (state === "not_assessed") {
      const app = data.applicability[c.id]?.state ?? "not_assessed";
      reason =
        app === "applicable"
          ? "Applicable criterion has no readiness assessment yet."
          : "Criterion has not been assessed for applicability.";
    } else {
      reason = "Criterion requires review.";
    }

    out.push({
      criterionId: c.id,
      categoryId: c.categoryId,
      state,
      reason,
    });
  }

  out.sort((a, b) => {
    const sa = STATE_ORDER[a.state] - STATE_ORDER[b.state];
    if (sa !== 0) return sa;
    return a.criterionId.localeCompare(b.criterionId);
  });

  return out;
}

export function formatGapCategory(categoryId: TscCategoryId): string {
  return categoryLabel(categoryId);
}