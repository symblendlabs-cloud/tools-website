// src/tools/soc2-trust-services-audit-checklist/index.tsx

import {
  useCallback,
  useId,
  useMemo,
  useState,
  type ReactElement,
} from "react";

import {
  CATEGORIES,
  FRAMEWORK_META,
  TSC_CRITERIA,
  TOTAL_CRITERIA,
  categoryLabel,
  criteriaForCategories,
  getCriterion,
} from "./tsc-catalog";
import {
  defaultAssessment,
  normalizeSelection,
  setApplicability,
  setReadiness,
  validateAssessment,
} from "./checklist";
import { computeSummary, formatPercent } from "./summary";
import { computeGaps } from "./gaps";
import {
  MIME,
  buildChecklistCsv,
  buildProjectJson,
  buildSummaryCsv,
} from "./exporters";
import { LIMITS, clipText } from "./schema";
import type {
  ApplicabilityState,
  AssessmentData,
  ReadinessStatus,
  TscCategoryId,
  TscCriterion,
} from "./types";

/* ------------------------------------------------------------------ helpers */

function downloadBlob(filename: string, mime: string, content: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

const READINESS_OPTIONS: readonly { value: ReadinessStatus; label: string }[] = [
  { value: "not_assessed", label: "Not assessed" },
  { value: "planned", label: "Planned" },
  { value: "partially_implemented", label: "Partially implemented" },
  { value: "implemented", label: "Implemented" },
  { value: "not_implemented", label: "Not implemented" },
];

const APPLICABILITY_OPTIONS: readonly { value: ApplicabilityState; label: string }[] = [
  { value: "not_assessed", label: "Not assessed" },
  { value: "applicable", label: "Applicable" },
  { value: "not_applicable", label: "Not applicable" },
];

/* ------------------------------------------------------------------ component */

export default function Soc2TrustServicesAuditChecklist(): ReactElement {
  const baseId = useId();
  const [assessment, setAssessment] = useState<AssessmentData>(() =>
    defaultAssessment(["security"]),
  );

  const selectedSet = useMemo(
    () => new Set<TscCategoryId>(assessment.selectedCategories),
    [assessment.selectedCategories],
  );

  const visibleCriteria = useMemo(
    () => criteriaForCategories(assessment.selectedCategories),
    [assessment.selectedCategories],
  );

  const summary = useMemo(() => computeSummary(assessment), [assessment]);
  const gaps = useMemo(() => computeGaps(assessment), [assessment]);
  const issues = useMemo(() => validateAssessment(assessment), [assessment]);

  const toggleCategory = useCallback((categoryId: TscCategoryId, on: boolean) => {
    setAssessment((prev) => {
      if (categoryId === "security") return prev;
      const next = new Set(prev.selectedCategories);
      if (on) next.add(categoryId);
      else next.delete(categoryId);
      return {
        ...prev,
        selectedCategories: normalizeSelection(Array.from(next)),
      };
    });
  }, []);

  const changeApplicability = useCallback(
    (criterionId: string, state: ApplicabilityState) => {
      setAssessment((prev) => setApplicability(prev, criterionId, state));
    },
    [],
  );

  const changeJustification = useCallback((criterionId: string, text: string) => {
    setAssessment((prev) =>
      setApplicability(prev, criterionId, "not_applicable", text),
    );
  }, []);

  const changeReadiness = useCallback((criterionId: string, status: ReadinessStatus) => {
    setAssessment((prev) => setReadiness(prev, criterionId, status));
  }, []);

  const changeEvidence = useCallback((criterionId: string, text: string) => {
    setAssessment((prev) => {
      const status = prev.readiness[criterionId]?.status ?? "not_assessed";
      return setReadiness(prev, criterionId, status, text);
    });
  }, []);

  const changeOwner = useCallback((text: string) => {
    const clip = clipText(text, LIMITS.maxOwnerLength);
    setAssessment((prev) => ({ ...prev, owner: clip.value }));
  }, []);

  const changeNotes = useCallback((text: string) => {
    const clip = clipText(text, LIMITS.maxNotesLength);
    setAssessment((prev) => ({ ...prev, notes: clip.value }));
  }, []);

  const onDownloadChecklistCsv = useCallback(() => {
    downloadBlob(
      "soc2-trust-services-audit-checklist.csv",
      MIME.csv,
      buildChecklistCsv(assessment),
    );
  }, [assessment]);

  const onDownloadSummaryCsv = useCallback(() => {
    downloadBlob(
      "soc2-trust-services-audit-summary.csv",
      MIME.csv,
      buildSummaryCsv(assessment),
    );
  }, [assessment]);

  const onDownloadProjectJson = useCallback(() => {
    downloadBlob(
      "soc2-trust-services-audit-project.json",
      MIME.json,
      buildProjectJson(assessment),
    );
  }, [assessment]);

  const criterionLabelFor = (criterionId: string): string =>
    getCriterion(criterionId)?.label ?? criterionId;

  return (
    <section className="space-y-6" aria-labelledby={`${baseId}-title`}>
      <header className="space-y-2">
        <h1
          id={`${baseId}-title`}
          className="text-2xl font-semibold tracking-tight"
        >
          SOC 2 Trust Services Criteria Readiness Checklist
        </h1>
        <p className="text-sm text-muted-foreground">
          {FRAMEWORK_META.id} · version {FRAMEWORK_META.version} · {TOTAL_CRITERIA} criteria
          in the catalog. All input stays in your browser; no network calls.
        </p>
      </header>

      {/* Categories */}
      <div className="rounded-lg border p-4">
        <h2 className="text-lg font-semibold">1. Select trust services categories</h2>
        <p className="text-xs text-muted-foreground">
          Security (Common Criteria) is mandatory and always included.
        </p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2" role="list">
          {CATEGORIES.map((cat) => {
            const inputId = `${baseId}-cat-${cat.id}`;
            const checked = selectedSet.has(cat.id);
            return (
              <li key={cat.id} className="flex items-start gap-2">
                <input
                  id={inputId}
                  type="checkbox"
                  className="mt-1"
                  checked={checked}
                  disabled={cat.mandatory}
                  aria-describedby={`${inputId}-desc`}
                  onChange={(e) => toggleCategory(cat.id, e.currentTarget.checked)}
                />
                <label htmlFor={inputId} className="text-sm">
                  <span className="font-medium">{cat.label}</span>
                  <span id={`${inputId}-desc`} className="block text-xs text-muted-foreground">
                    {cat.description}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Report header */}
      <div className="rounded-lg border p-4">
        <h2 className="text-lg font-semibold">2. Report header (optional)</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${baseId}-owner`} className="text-sm font-medium">
              Report owner
            </label>
            <input
              id={`${baseId}-owner`}
              type="text"
              className="rounded border px-2 py-1 text-sm"
              maxLength={LIMITS.maxOwnerLength}
              value={assessment.owner ?? ""}
              onChange={(e) => changeOwner(e.currentTarget.value)}
            />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label htmlFor={`${baseId}-notes`} className="text-sm font-medium">
              Overall notes
            </label>
            <textarea
              id={`${baseId}-notes`}
              className="min-h-16 rounded border px-2 py-1 text-sm"
              maxLength={LIMITS.maxNotesLength}
              value={assessment.notes ?? ""}
              onChange={(e) => changeNotes(e.currentTarget.value)}
            />
          </div>
        </div>
      </div>

      {/* Summary */}
      <div className="rounded-lg border p-4" data-testid="overall-summary">
        <h2 className="text-lg font-semibold">3. Readiness summary</h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <SummaryDatum label="Overall" value={formatPercent(summary.percent)} />
          <SummaryDatum label="Applicable" value={String(summary.applicable)} />
          <SummaryDatum label="Not applicable" value={String(summary.notApplicable)} />
          <SummaryDatum label="Not assessed" value={String(summary.notAssessed)} />
          <SummaryDatum label="Implemented" value={String(summary.implemented)} />
          <SummaryDatum label="Partially implemented" value={String(summary.partiallyImplemented)} />
          <SummaryDatum label="Planned" value={String(summary.planned)} />
          <SummaryDatum label="Not implemented" value={String(summary.notImplemented)} />
        </dl>
        <table className="mt-4 w-full border-collapse text-sm">
          <caption className="sr-only">Per-category readiness</caption>
          <thead>
            <tr className="text-left">
              <th scope="col" className="border-b py-1">Category</th>
              <th scope="col" className="border-b py-1">Applicable</th>
              <th scope="col" className="border-b py-1">Implemented</th>
              <th scope="col" className="border-b py-1">Readiness</th>
            </tr>
          </thead>
          <tbody>
            {summary.byCategory.map((row) => (
              <tr key={row.categoryId}>
                <th scope="row" className="py-1 text-left font-medium">
                  {categoryLabel(row.categoryId)}
                </th>
                <td className="py-1">{row.applicable}</td>
                <td className="py-1">{row.implemented}</td>
                <td className="py-1">{formatPercent(row.percent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Checklist */}
      <div className="rounded-lg border p-4">
        <h2 className="text-lg font-semibold">4. Criteria checklist</h2>
        <p className="text-xs text-muted-foreground">
          {visibleCriteria.length} criteria shown based on selected categories.
        </p>
        <ul className="mt-3 space-y-4" role="list">
          {visibleCriteria.map((criterion) => (
            <CriterionRow
              key={criterion.id}
              baseId={baseId}
              criterion={criterion}
              assessment={assessment}
              onChangeApplicability={changeApplicability}
              onChangeJustification={changeJustification}
              onChangeReadiness={changeReadiness}
              onChangeEvidence={changeEvidence}
            />
          ))}
        </ul>
      </div>

      {/* Gaps */}
      <div className="rounded-lg border p-4" data-testid="gap-list">
        <h2 className="text-lg font-semibold">5. Gaps to resolve</h2>
        {gaps.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No gaps detected in the current selection.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm" role="list">
            {gaps.map((gap) => (
              <li key={gap.criterionId} className="flex flex-col">
                <span className="font-medium">
                  {gap.criterionId} — {criterionLabelFor(gap.criterionId)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {categoryLabel(gap.categoryId)} · {gap.state} · {gap.reason}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Validation */}
      {issues.length > 0 && (
        <div
          className="rounded-lg border border-amber-500/50 bg-amber-50 p-4 text-sm text-amber-900"
          role="status"
        >
          <h2 className="text-base font-semibold">
            {issues.length} validation {issues.length === 1 ? "issue" : "issues"}
          </h2>
          <ul className="mt-2 list-disc pl-5" role="list">
            {issues.slice(0, 10).map((issue) => (
              <li key={issue.criterionId}>
                {issue.criterionId}: {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Exports */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded border px-3 py-1.5 text-sm"
          onClick={onDownloadChecklistCsv}
        >
          Download checklist CSV
        </button>
        <button
          type="button"
          className="rounded border px-3 py-1.5 text-sm"
          onClick={onDownloadSummaryCsv}
        >
          Download summary CSV
        </button>
        <button
          type="button"
          className="rounded border px-3 py-1.5 text-sm"
          onClick={onDownloadProjectJson}
        >
          Download project JSON
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ pieces */

function SummaryDatum({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold">{value}</dd>
    </div>
  );
}

interface CriterionRowProps {
  baseId: string;
  criterion: TscCriterion;
  assessment: AssessmentData;
  onChangeApplicability: (criterionId: string, state: ApplicabilityState) => void;
  onChangeJustification: (criterionId: string, text: string) => void;
  onChangeReadiness: (criterionId: string, status: ReadinessStatus) => void;
  onChangeEvidence: (criterionId: string, text: string) => void;
}

function CriterionRow({
  baseId,
  criterion,
  assessment,
  onChangeApplicability,
  onChangeJustification,
  onChangeReadiness,
  onChangeEvidence,
}: CriterionRowProps): ReactElement {
  const appState = assessment.applicability[criterion.id]?.state ?? "not_assessed";
  const readiness = assessment.readiness[criterion.id]?.status ?? "not_assessed";
  const appId = `${baseId}-${criterion.id}-app`;
  const readinessId = `${baseId}-${criterion.id}-readiness`;
  const evidenceId = `${baseId}-${criterion.id}-evidence`;
  const justificationId = `${baseId}-${criterion.id}-justification`;

  return (
    <li className="border-t pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:gap-4">
        <div className="lg:w-2/5">
          <p className="text-sm font-medium">
            {criterion.id} — {criterion.label}
          </p>
          <p className="text-xs text-muted-foreground">{categoryLabel(criterion.categoryId)}</p>
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Points of focus ({criterion.pointsOfFocus.length})
            </summary>
            <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground" role="list">
              {criterion.pointsOfFocus.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </details>
        </div>

        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={appId} className="text-xs font-medium">
              Applicability
            </label>
            <select
              id={appId}
              className="rounded border px-2 py-1 text-sm"
              value={appState}
              onChange={(e) =>
                onChangeApplicability(criterion.id, e.currentTarget.value as ApplicabilityState)
              }
            >
              {APPLICABILITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {appState === "not_applicable" && (
            <div className="flex flex-col gap-1">
              <label htmlFor={justificationId} className="text-xs font-medium">
                Justification (required)
              </label>
              <input
                id={justificationId}
                type="text"
                className="rounded border px-2 py-1 text-sm"
                maxLength={LIMITS.maxJustificationLength}
                value={assessment.applicability[criterion.id]?.justification ?? ""}
                onChange={(e) => onChangeJustification(criterion.id, e.currentTarget.value)}
              />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label htmlFor={readinessId} className="text-xs font-medium">
              Readiness
            </label>
            <select
              id={readinessId}
              className="rounded border px-2 py-1 text-sm"
              value={readiness}
              disabled={appState === "not_applicable"}
              onChange={(e) =>
                onChangeReadiness(criterion.id, e.currentTarget.value as ReadinessStatus)
              }
            >
              {READINESS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1 sm:col-span-2">
            <label htmlFor={evidenceId} className="text-xs font-medium">
              Evidence notes
            </label>
            <textarea
              id={evidenceId}
              className="min-h-12 rounded border px-2 py-1 text-sm"
              maxLength={LIMITS.maxNotesLength}
              value={assessment.readiness[criterion.id]?.evidenceRefs ?? ""}
              onChange={(e) => onChangeEvidence(criterion.id, e.currentTarget.value)}
            />
          </div>
        </div>
      </div>
    </li>
  );
}