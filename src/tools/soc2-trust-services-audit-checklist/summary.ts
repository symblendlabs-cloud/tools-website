// src/tools/soc2-trust-services-audit-checklist/summary.ts

import { CATEGORIES } from "./tsc-catalog";
import { deriveAllStates } from "./checklist";
import type {
  AssessmentData,
  CategorySummary,
  DerivedCriterionState,
  OverallSummary,
  Tally,
} from "./types";

const PARTIAL_WEIGHT = 0.5;

function emptyTally(): Tally {
  return {
    total: 0,
    applicable: 0,
    notApplicable: 0,
    notAssessed: 0,
    implemented: 0,
    partiallyImplemented: 0,
    planned: 0,
    notImplemented: 0,
  };
}

function percentFor(t: Tally): number | null {
  if (t.applicable === 0) return null;
  if (t.implemented === t.applicable) return 100;
  const weighted = t.implemented + t.partiallyImplemented * PARTIAL_WEIGHT;
  const raw = (weighted / t.applicable) * 100;
  return Math.round(raw * 10) / 10;
}

function tallyCriterion(t: Tally, state: DerivedCriterionState): void {
  t.total += 1;
  switch (state) {
    case "excluded":
      t.notApplicable += 1;
      return;
    case "not_assessed":
      t.notAssessed += 1;
      return;
    case "covered":
      t.applicable += 1;
      t.implemented += 1;
      return;
    case "partial":
      t.applicable += 1;
      t.partiallyImplemented += 1;
      return;
    case "planned":
      t.applicable += 1;
      t.planned += 1;
      return;
    case "gap":
      t.applicable += 1;
      t.notImplemented += 1;
      return;
  }
}

function categoryIdFromCriterion(criterionId: string): string {
  if (criterionId.startsWith("CC")) return "security";
  if (criterionId.startsWith("PI")) return "processing-integrity";
  if (criterionId.startsWith("A")) return "availability";
  if (criterionId.startsWith("C")) return "confidentiality";
  return "privacy";
}

export function computeSummary(data: AssessmentData): OverallSummary {
  const states = deriveAllStates(data);
  const selected = new Set<string>(data.selectedCategories);
  selected.add("security");

  const perCategoryTally: Record<string, Tally> = {};
  for (const cat of CATEGORIES) perCategoryTally[cat.id] = emptyTally();

  const overall: Tally = emptyTally();

  for (const [criterionId, state] of Object.entries(states)) {
    const catId = categoryIdFromCriterion(criterionId);
    if (!selected.has(catId)) continue;
    const tally = perCategoryTally[catId];
    if (tally === undefined) continue;
    tallyCriterion(tally, state);
    tallyCriterion(overall, state);
  }

  const byCategory: CategorySummary[] = CATEGORIES.filter((c) =>
    selected.has(c.id),
  ).map((c) => {
    const t = perCategoryTally[c.id] ?? emptyTally();
    return {
      categoryId: c.id,
      total: t.total,
      applicable: t.applicable,
      notApplicable: t.notApplicable,
      notAssessed: t.notAssessed,
      implemented: t.implemented,
      partiallyImplemented: t.partiallyImplemented,
      planned: t.planned,
      notImplemented: t.notImplemented,
      percent: percentFor(t),
    };
  });

  return {
    total: overall.total,
    applicable: overall.applicable,
    notApplicable: overall.notApplicable,
    notAssessed: overall.notAssessed,
    implemented: overall.implemented,
    partiallyImplemented: overall.partiallyImplemented,
    planned: overall.planned,
    notImplemented: overall.notImplemented,
    percent: percentFor(overall),
    byCategory,
  };
}

export function formatPercent(percent: number | null): string {
  if (percent === null) return "N/A";
  return `${percent.toFixed(percent % 1 === 0 ? 0 : 1)}%`;
}