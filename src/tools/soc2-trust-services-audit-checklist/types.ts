// src/tools/soc2-trust-services-audit-checklist/types.ts

/**
 * Domain types for the SOC 2 Trust Services Criteria Readiness Checklist.
 *
 * Five independent dimensions are kept separate and never collapsed into a
 * single numeric score without an explicit category breakdown:
 *   - TSC category selection
 *   - Per-criterion applicability (not_assessed | applicable | not_applicable)
 *   - Per-criterion readiness state
 *   - Per-criterion evidence notes
 *   - Derived per-criterion gap state
 */

export const FRAMEWORK_ID = "SOC 2 Trust Services Criteria (2017, 2022 revised points of focus)" as const;
export const FRAMEWORK_VERSION = "2022" as const;

/** The five Trust Services Categories. Security (CC) is mandatory. */
export type TscCategoryId =
  | "security"
  | "availability"
  | "processing-integrity"
  | "confidentiality"
  | "privacy";

export interface TscCategory {
  id: TscCategoryId;
  /** Short human label, e.g. "Security". */
  label: string;
  /** Prefix used for criterion ids, e.g. "CC". */
  codePrefix: string;
  /** True for Security (Common Criteria), which is always required. */
  mandatory: boolean;
  /** One-line description of what the category covers. */
  description: string;
}

/** A single criterion (or sub-criterion) in the TSC catalog. */
export interface TscCriterion {
  /** Canonical id, e.g. "CC6.1" or "A1.2" or "P4.2". */
  id: string;
  categoryId: TscCategoryId;
  /** Short editorial label. Not an official AICPA title. */
  label: string;
  /** Curated points of focus used for the readiness checklist. */
  pointsOfFocus: readonly string[];
  /** Keywords used for deterministic gap tagging / suggestions. */
  keywords: readonly string[];
}

// ---- Applicability --------------------------------------------------------

export type ApplicabilityState = "not_assessed" | "applicable" | "not_applicable";

export interface ApplicabilityDecision {
  criterionId: string;
  state: ApplicabilityState;
  /** Required iff state === "not_applicable". */
  justification?: string;
}

// ---- Readiness ------------------------------------------------------------

export type ReadinessStatus =
  | "not_assessed"
  | "implemented"
  | "partially_implemented"
  | "planned"
  | "not_implemented";

export interface ReadinessAssessment {
  criterionId: string;
  status: ReadinessStatus;
  /** Free-text evidence notes provided by the user. */
  evidenceRefs?: string;
  /** True when the user has explicitly reviewed this criterion. */
  reviewed?: boolean;
}

// ---- Derived control state ------------------------------------------------

export type DerivedCriterionState =
  | "not_assessed"
  | "excluded"
  | "covered"
  | "partial"
  | "planned"
  | "gap";

// ---- Import / export ------------------------------------------------------

export interface ImportDiagnostic {
  row: number;
  column?: string;
  message: string;
  severity: "error" | "warning";
}

export interface ParsedChecklistImport {
  decisions: Record<string, ReadinessAssessment>;
  applicability: Record<string, ApplicabilityDecision>;
  diagnostics: ImportDiagnostic[];
}

// ---- Summary --------------------------------------------------------------

export interface CategorySummary {
  categoryId: TscCategoryId;
  total: number;
  applicable: number;
  notApplicable: number;
  notAssessed: number;
  implemented: number;
  partiallyImplemented: number;
  planned: number;
  notImplemented: number;
  /** null when applicable === 0 (display "N/A"). */
  percent: number | null;
}

export interface OverallSummary {
  total: number;
  applicable: number;
  notApplicable: number;
  notAssessed: number;
  implemented: number;
  partiallyImplemented: number;
  planned: number;
  notImplemented: number;
  /** null when applicable === 0 (display "N/A"). */
  percent: number | null;
  byCategory: CategorySummary[];
}

// ---- Gaps ------------------------------------------------------------------

export interface GapEntry {
  criterionId: string;
  categoryId: TscCategoryId;
  state: DerivedCriterionState;
  reason: string;
}

// ---- Complete assessment ---------------------------------------------------

export interface AssessmentData {
  /** Categories the user has selected. Security is always included. */
  selectedCategories: TscCategoryId[];
  applicability: Record<string, ApplicabilityDecision>;
  readiness: Record<string, ReadinessAssessment>;
  /** Optional free-text report header. */
  owner?: string;
  notes?: string;
}

// ---- Limits ----------------------------------------------------------------

export interface ChecklistLimits {
  maxNotesLength: number;
  maxJustificationLength: number;
  maxOwnerLength: number;
  maxImportRows: number;
  maxImportFileBytes: number;
}

export interface Tally {
  total: number;
  applicable: number;
  notApplicable: number;
  notAssessed: number;
  implemented: number;
  partiallyImplemented: number;
  planned: number;
  notImplemented: number;
}