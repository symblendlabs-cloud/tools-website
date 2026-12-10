export type Severity = "error" | "warning" | "info";

export type RuleId =
  | "bzl/parse"
  | "bzl/load-order"
  | "bzl/load-args-sorted"
  | "bzl/duplicate-load"
  | "bzl/unused-load"
  | "bzl/trailing-comma"
  | "bzl/double-quote"
  | "bzl/glob-unsorted"
  | "bzl/rule-name-order"
  | "bzl/deprecated-name"
  | "bzl/empty-load"
  | "bzl/unbalanced-parens"
  | "bzl/tabs";

export type FileKind = "build" | "workspace" | "bzl";

export type FormatStyle = "canonical" | "compact";

export interface Diagnostic {
  line: number; // 1-based
  col: number; // 1-based
  severity: Severity;
  ruleId: RuleId;
  message: string;
  suggestion?: string;
}

export interface LoadCall {
  /** 1-based start line of the `load(` token */
  startLine: number;
  /** 1-based start column of the `load` token */
  startCol: number;
  /** the label string, e.g. "@rules_cc//cc:defs.bzl" or "//tools:defs.bzl" */
  label: string;
  /** symbols in original order */
  symbols: string[];
  /** raw text of the entire statement, including trailing newline if any */
  raw: string;
  /** 1-based line where the closing `)` sits */
  endLine: number;
}

export interface CallStatement {
  /** function name at the start of the call, e.g. "cc_library", "glob", "load" */
  name: string;
  startLine: number;
  startCol: number;
  endLine: number;
  /** raw text of the entire statement including trailing newline if any */
  raw: string;
  /** 0-based char offset in the whole document */
  offset: number;
}

export interface Token {
  kind: "string" | "comment" | "lparen" | "rparen" | "lbracket" | "rbracket" | "lbracket_brace_left" | "brace_l" | "brace_r" | "newline" | "ident" | "other";
  start: number;
  end: number;
  line: number; // 1-based
  col: number; // 1-based
}

export interface ParseResult {
  /** normalized to LF */
  source: string;
  /** true if the original document used CRLF line endings */
  hadCRLF: boolean;
  tokens: Token[];
  /** all top-level call statements */
  statements: CallStatement[];
  /** subset: load() calls */
  loads: LoadCall[];
  /** any parse error, tolerant — never throw */
  errors: Diagnostic[];
}

export interface LintOptions {
  fileKind: FileKind;
}

export interface LintResult {
  diagnostics: Diagnostic[];
  counts: { error: number; warning: number; info: number };
}

export interface FormatOptions {
  style: FormatStyle;
}

export interface FormatResult {
  output: string;
  /** true if formatting changed the source meaningfully */
  changed: boolean;
}