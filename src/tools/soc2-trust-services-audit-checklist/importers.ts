// src/tools/soc2-trust-services-audit-checklist/importers.ts

import { LIMITS, normalizeHeader } from "./schema";
import {
  defaultApplicability,
  defaultReadiness,
  setApplicability,
  setReadiness,
} from "./checklist";
import { isKnownCriterionId, TSC_CRITERIA } from "./tsc-catalog";
import type {
  ApplicabilityDecision,
  AssessmentData,
  ImportDiagnostic,
  ParsedChecklistImport,
  ReadinessAssessment,
  ReadinessStatus,
  TscCategoryId,
} from "./types";

const READINESS_VALUES: Readonly<Record<string, ReadinessStatus>> = {
  not_assessed: "not_assessed",
  "not assessed": "not_assessed",
  implemented: "implemented",
  "partially implemented": "partially_implemented",
  partially_implemented: "partially_implemented",
  partial: "partially_implemented",
  planned: "planned",
  "not implemented": "not_implemented",
  not_implemented: "not_implemented",
};

type ApplicabilityValue = "not_assessed" | "applicable" | "not_applicable";

const APPLICABILITY_VALUES: Readonly<Record<string, ApplicabilityValue>> = {
  not_assessed: "not_assessed",
  "not assessed": "not_assessed",
  applicable: "applicable",
  in_scope: "applicable",
  "in scope": "applicable",
  not_applicable: "not_applicable",
  "not applicable": "not_applicable",
  excluded: "not_applicable",
};

function normalizeReadiness(raw: string): ReadinessStatus | null {
  const key = normalizeHeader(raw);
  const byKey = READINESS_VALUES[key];
  if (byKey !== undefined) return byKey;
  const rawLower = raw.toLowerCase();
  const byRaw = READINESS_VALUES[rawLower];
  return byRaw ?? null;
}

function normalizeApplicability(raw: string): ApplicabilityValue | null {
  const key = normalizeHeader(raw);
  const byKey = APPLICABILITY_VALUES[key];
  if (byKey !== undefined) return byKey;
  const rawLower = raw.toLowerCase();
  const byRaw = APPLICABILITY_VALUES[rawLower];
  return byRaw ?? null;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells.map((c) => c.trim());
}

function findColumn(headers: readonly string[], aliases: readonly string[]): number {
  const normalized = headers.map((h) => normalizeHeader(h));
  for (let i = 0; i < normalized.length; i += 1) {
    const cell = normalized[i];
    if (cell !== undefined && aliases.includes(cell)) return i;
  }
  return -1;
}

export function parseCsvChecklist(csv: string): ParsedChecklistImport {
  const diagnostics: ImportDiagnostic[] = [];
  const decisions: Record<string, ReadinessAssessment> = {};
  const applicability: Record<string, ApplicabilityDecision> = {};

  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    diagnostics.push({ row: 0, message: "CSV is empty.", severity: "error" });
    return { decisions, applicability, diagnostics };
  }

  const firstLine = lines[0] ?? "";
  const headers = splitCsvLine(firstLine);
  const criterionIdx = findColumn(headers, ["criterion id", "criterion", "id", "control id"]);
  const readinessIdx = findColumn(headers, ["readiness", "status", "state", "readiness status"]);
  const evidenceIdx = findColumn(headers, ["evidence", "evidence notes", "notes", "reference"]);
  const applicabilityIdx = findColumn(headers, ["applicability", "applies", "scope"]);
  const justificationIdx = findColumn(headers, ["justification", "reason", "rationale"]);

  if (criterionIdx === -1 || (readinessIdx === -1 && applicabilityIdx === -1)) {
    diagnostics.push({
      row: 0,
      message:
        "Missing required columns. Provide 'criterion_id' plus at least one of 'readiness' or 'applicability'.",
      severity: "error",
    });
    return { decisions, applicability, diagnostics };
  }

  const rows = lines.slice(1, 1 + LIMITS.maxImportRows);
  if (lines.length - 1 > LIMITS.maxImportRows) {
    diagnostics.push({
      row: LIMITS.maxImportRows + 1,
      message: `Row limit (${LIMITS.maxImportRows}) reached; additional rows were ignored.`,
      severity: "warning",
    });
  }

  rows.forEach((line, i) => {
    const rowNumber = i + 2;
    const cells = splitCsvLine(line);
    const criterionId = (cells[criterionIdx] ?? "").trim();
    if (!criterionId) {
      diagnostics.push({ row: rowNumber, message: "Empty criterion id.", severity: "warning" });
      return;
    }
    if (!isKnownCriterionId(criterionId)) {
      diagnostics.push({
        row: rowNumber,
        message: `Unknown criterion id "${criterionId}" (skipped).`,
        severity: "warning",
      });
      return;
    }

    if (readinessIdx !== -1) {
      const rawReadiness = (cells[readinessIdx] ?? "").trim();
      if (rawReadiness.length > 0) {
        const status = normalizeReadiness(rawReadiness);
        if (status === null) {
          diagnostics.push({
            row: rowNumber,
            message: `Unrecognized readiness value "${rawReadiness}" (skipped).`,
            severity: "warning",
          });
        } else {
          const evidence = evidenceIdx !== -1 ? cells[evidenceIdx] : undefined;
          const entry: ReadinessAssessment = { criterionId, status };
          const trimmed = (evidence ?? "").trim();
          if (trimmed.length > 0) entry.evidenceRefs = trimmed;
          if (status !== "not_assessed") entry.reviewed = true;
          decisions[criterionId] = entry;
        }
      }
    }

    if (applicabilityIdx !== -1) {
      const rawApp = (cells[applicabilityIdx] ?? "").trim();
      if (rawApp.length > 0) {
        const state = normalizeApplicability(rawApp);
        if (state === null) {
          diagnostics.push({
            row: rowNumber,
            message: `Unrecognized applicability value "${rawApp}" (skipped).`,
            severity: "warning",
          });
        } else {
          const justification = justificationIdx !== -1 ? cells[justificationIdx] : undefined;
          const entry: ApplicabilityDecision = { criterionId, state };
          const trimmed = (justification ?? "").trim();
          if (state === "not_applicable" && trimmed.length > 0) {
            entry.justification = trimmed;
          }
          applicability[criterionId] = entry;
        }
      }
    }
  });

  return { decisions, applicability, diagnostics };
}

export interface ParseProjectResult {
  data: AssessmentData | null;
  diagnostics: ImportDiagnostic[];
}

const VALID_CATEGORY_IDS: readonly TscCategoryId[] = [
  "security",
  "availability",
  "processing-integrity",
  "confidentiality",
  "privacy",
];

function coerceCategories(raw: unknown): TscCategoryId[] {
  if (!Array.isArray(raw)) return ["security"];
  const set = new Set<TscCategoryId>();
  for (const value of raw) {
    if (typeof value === "string" && (VALID_CATEGORY_IDS as readonly string[]).includes(value)) {
      set.add(value as TscCategoryId);
    }
  }
  set.add("security");
  return VALID_CATEGORY_IDS.filter((id) => set.has(id));
}

export function parseProjectJson(json: string): ParseProjectResult {
  const diagnostics: ImportDiagnostic[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    diagnostics.push({ row: 0, message: "Invalid JSON input.", severity: "error" });
    return { data: null, diagnostics };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    diagnostics.push({ row: 0, message: "Project JSON must be an object.", severity: "error" });
    return { data: null, diagnostics };
  }

  const obj = parsed as Record<string, unknown>;
  const selectedCategories = coerceCategories(obj.selectedCategories);

  let assessment: AssessmentData = {
    selectedCategories,
    applicability: defaultApplicability(),
    readiness: defaultReadiness(),
    owner: typeof obj.owner === "string" ? obj.owner : undefined,
    notes: typeof obj.notes === "string" ? obj.notes : undefined,
  };

  if (
    obj.applicability !== null &&
    typeof obj.applicability === "object" &&
    !Array.isArray(obj.applicability)
  ) {
    for (const [criterionId, raw] of Object.entries(
      obj.applicability as Record<string, unknown>,
    )) {
      if (!isKnownCriterionId(criterionId)) continue;
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const state = r.state;
      if (state === "not_applicable" || state === "applicable" || state === "not_assessed") {
        const justification = typeof r.justification === "string" ? r.justification : undefined;
        assessment = setApplicability(assessment, criterionId, state, justification);
      }
    }
  }

  if (
    obj.readiness !== null &&
    typeof obj.readiness === "object" &&
    !Array.isArray(obj.readiness)
  ) {
    for (const [criterionId, raw] of Object.entries(
      obj.readiness as Record<string, unknown>,
    )) {
      if (!isKnownCriterionId(criterionId)) continue;
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const status = r.status;
      if (
        status === "implemented" ||
        status === "partially_implemented" ||
        status === "planned" ||
        status === "not_implemented" ||
        status === "not_assessed"
      ) {
        const evidence = typeof r.evidenceRefs === "string" ? r.evidenceRefs : undefined;
        assessment = setReadiness(assessment, criterionId, status, evidence);
      }
    }
  }

  assessment = {
    ...assessment,
    applicability: { ...defaultApplicability(), ...assessment.applicability },
    readiness: { ...defaultReadiness(), ...assessment.readiness },
  };

  return { data: assessment, diagnostics };
}

export function catalogIds(): readonly string[] {
  return TSC_CRITERIA.map((c) => c.id);
}