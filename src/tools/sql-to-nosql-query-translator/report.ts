import { CAPABILITY, type Construct } from "./capability";
import type { FormatId, Note, Reason, Severity, SqlSpan } from "./types";

export interface DetectedConstruct {
  construct: Construct | string;
  detail?: string;
  span?: SqlSpan;
}

export interface ReportInput {
  source: FormatId;
  target: FormatId;
  detected: ReadonlyArray<DetectedConstruct>;
}

export interface Report {
  canTranslate: boolean;
  reasons: Reason[];
  notes: Note[];
}

function isConstruct(value: string): value is Construct {
  return Object.prototype.hasOwnProperty.call(CAPABILITY, value);
}

function makeReason(
  construct: string,
  code: string,
  message: string,
  target: FormatId,
  span?: SqlSpan,
  workaround?: string,
): Reason {
  const reason: Reason = {
    code,
    severity: "error",
    construct,
    target,
    message,
  };
  if (span !== undefined) reason.sqlSpan = span;
  if (workaround !== undefined) reason.workaround = workaround;
  return reason;
}

function makeNote(
  construct: string,
  code: string,
  message: string,
  target: FormatId,
  severity: Severity,
): Note {
  return { code, severity, construct, target, message };
}

export function buildReport(input: ReportInput): Report {
  const reasons: Reason[] = [];
  const notes: Note[] = [];

  for (const detected of input.detected) {
    const construct = detected.construct;
    if (!isConstruct(construct)) {
      notes.push(
        makeNote(
          construct,
          "UNKNOWN_CONSTRUCT",
          `Unrecognized construct "${construct}" was not evaluated against the capability matrix.`,
          input.target,
          "warn",
        ),
      );
      continue;
    }
    const cell = CAPABILITY[construct][input.target];
    if (cell.status === "refused") {
      reasons.push(
        makeReason(construct, cell.code, cell.reason, input.target, detected.span, cell.workaround),
      );
    } else if (cell.status === "reported") {
      notes.push(makeNote(construct, cell.code, cell.reason, input.target, "warn"));
    }
  }

  return {
    canTranslate: reasons.length === 0,
    reasons,
    notes,
  };
}

export function summarizeReasons(reasons: ReadonlyArray<Reason>): string {
  if (reasons.length === 0) return "";
  const first = reasons[0];
  if (first === undefined) return "";
  if (reasons.length === 1) return first.message;
  return `${first.message} (+${reasons.length - 1} more)`;
}

export function statementKindLabel(statementKind: string): string {
  switch (statementKind) {
    case "select":
      return "SELECT";
    case "insert":
      return "INSERT";
    case "upsert":
      return "UPSERT";
    case "update":
      return "UPDATE";
    case "delete":
      return "DELETE";
    case "truncate":
      return "TRUNCATE";
    case "create-table":
      return "CREATE TABLE";
    case "alter-table":
      return "ALTER TABLE";
    case "drop-table":
      return "DROP TABLE";
    case "create-index":
      return "CREATE INDEX";
    case "drop-index":
      return "DROP INDEX";
    case "create-view":
      return "CREATE VIEW";
    case "drop-view":
      return "DROP VIEW";
    default:
      return statementKind.toUpperCase();
  }
}

export function constructLabel(construct: string): string {
  return statementKindLabel(construct);
}

export function isWriteStatement(statementKind: string): boolean {
  switch (statementKind) {
    case "insert":
    case "upsert":
    case "update":
    case "delete":
    case "truncate":
    case "create-table":
    case "alter-table":
    case "drop-table":
    case "create-index":
    case "drop-index":
    case "create-view":
    case "drop-view":
      return true;
    default:
      return false;
  }
}