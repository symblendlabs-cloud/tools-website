// src/tools/soc2-trust-services-audit-checklist/exporters.ts

import { CATEGORIES, getCriterion, TSC_CRITERIA } from "./tsc-catalog";
import { deriveAllStates } from "./checklist";
import { computeSummary, formatPercent } from "./summary";
import { computeGaps } from "./gaps";
import type { AssessmentData, DerivedCriterionState, TscCategoryId, TscCriterion } from "./types";
export const MIME = Object.freeze({
  csv: "text/csv",
  json: "application/json",
  pdf: "application/pdf",
}) as { csv: string; json: string; pdf: string };

/* ---------------------------------------------------------------- CSV helpers */

function escapeCsvCell(value: string | undefined | null): string {
  if (value === undefined || value === null) return "";
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvRow(cells: readonly (string | undefined | null)[]): string {
  return cells.map((c) => escapeCsvCell(c)).join(",");
}

/* ---------------------------------------------------------------- Checklist CSV */

const STATE_LABEL: Record<DerivedCriterionState, string> = {
  not_assessed: "not_assessed",
  excluded: "excluded",
  covered: "implemented",
  partial: "partially_implemented",
  planned: "planned",
  gap: "not_implemented",
};

export function buildChecklistCsv(data: AssessmentData): string {
  const states = deriveAllStates(data);
  const header = [
    "criterion_id",
    "criterion_label",
    "category",
    "applicability",
    "readiness",
    "derived_state",
    "evidence",
    "justification",
  ];
  const lines: string[] = [toCsvRow(header)];

  for (const criterion of getOrderedCriteria(data)) {
    const app = data.applicability[criterion.id];
    const readiness = data.readiness[criterion.id];
    lines.push(
      toCsvRow([
        criterion.id,
        criterion.label,
        criterion.categoryId,
        app?.state ?? "not_assessed",
        readiness?.status ?? "not_assessed",
        STATE_LABEL[states[criterion.id] ?? "not_assessed"],
        readiness?.evidenceRefs ?? "",
        app?.justification ?? "",
      ]),
    );
  }

  return lines.join("\n");
}

/* ---------------------------------------------------------------- Summary CSV */

export function buildSummaryCsv(data: AssessmentData): string {
  const summary = computeSummary(data);
  const lines: string[] = [];
  lines.push(
    toCsvRow([
      "scope",
      "total",
      "applicable",
      "not_applicable",
      "not_assessed",
      "implemented",
      "partially_implemented",
      "planned",
      "not_implemented",
      "percent",
    ]),
  );
  lines.push(
    toCsvRow([
      "overall",
      String(summary.total),
      String(summary.applicable),
      String(summary.notApplicable),
      String(summary.notAssessed),
      String(summary.implemented),
      String(summary.partiallyImplemented),
      String(summary.planned),
      String(summary.notImplemented),
      formatPercent(summary.percent),
    ]),
  );

  for (const cat of summary.byCategory) {
    lines.push(
      toCsvRow([
        cat.categoryId,
        String(cat.total),
        String(cat.applicable),
        String(cat.notApplicable),
        String(cat.notAssessed),
        String(cat.implemented),
        String(cat.partiallyImplemented),
        String(cat.planned),
        String(cat.notImplemented),
        formatPercent(cat.percent),
      ]),
    );
  }

  return lines.join("\n");
}

/* ---------------------------------------------------------------- Project JSON */

export function buildProjectJson(data: AssessmentData): string {
  const payload = {
    schemaVersion: 1,
    tool: "soc2-trust-services-audit-checklist",
    framework: "SOC 2 Trust Services Criteria",
    exportedAt: new Date().toISOString(),
    selectedCategories: data.selectedCategories,
    owner: data.owner,
    notes: data.notes,
    applicability: data.applicability,
    readiness: data.readiness,
  };
  return JSON.stringify(payload, null, 2);
}

/* ---------------------------------------------------------------- Gap listing */

export interface GapRow {
  criterionId: string;
  label: string;
  categoryId: TscCategoryId;
  categoryLabel: string;
  state: DerivedCriterionState;
  reason: string;
  evidence: string;
}

export function buildGapRows(data: AssessmentData): GapRow[] {
  const gaps = computeGaps(data);
  const categoryLabelById = new Map<TscCategoryId, string>(
    CATEGORIES.map((c) => [c.id, c.label]),
  );

  return gaps.map((g) => ({
    criterionId: g.criterionId,
    label: getCriterion(g.criterionId)?.label ?? g.criterionId,
    categoryId: g.categoryId,
    categoryLabel: categoryLabelById.get(g.categoryId) ?? g.categoryId,
    state: g.state,
    reason: g.reason,
    evidence: data.readiness[g.criterionId]?.evidenceRefs ?? "",
  }));
}

/* ---------------------------------------------------------------- Helpers */

export function getOrderedCriteria(data: AssessmentData): readonly TscCriterion[] {
  const selected = new Set<TscCategoryId>(data.selectedCategories);
  selected.add("security");
  return TSC_CRITERIA.filter((c) => selected.has(c.categoryId));
}