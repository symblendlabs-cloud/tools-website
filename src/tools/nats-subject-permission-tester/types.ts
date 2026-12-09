// src/tools/nats-subject-permission-tester/types.ts

export type Decision = "allow" | "deny" | "none";

export interface ParsedPattern {
  /** Trimmed original pattern text. */
  readonly text: string;
  /** Pre-split tokens for matching. */
  readonly tokens: readonly string[];
}

export interface ParseError {
  /** 1-based line number in the source text. */
  readonly line: number;
  /** Untrimmed source line. */
  readonly raw: string;
  /** Human-readable reason. */
  readonly reason: string;
}

export interface PatternListParseResult {
  readonly patterns: readonly ParsedPattern[];
  readonly errors: readonly ParseError[];
  /** Count of non-empty, non-comment source lines (pre-dedup). */
  readonly sourceCount: number;
  /** Count removed by dedup. */
  readonly duplicateCount: number;
}

export interface PermissionSet {
  readonly publishAllow: readonly ParsedPattern[];
  readonly publishDeny: readonly ParsedPattern[];
  readonly subscribeAllow: readonly ParsedPattern[];
  readonly subscribeDeny: readonly ParsedPattern[];
}

export interface CandidateResult {
  /** Original candidate subject text (trimmed). */
  readonly subject: string;
  readonly pub: Decision;
  readonly sub: Decision;
  /** Reasoning codes for the pub decision, sorted by precedence of interest. */
  readonly pubReasons: readonly string[];
  readonly subReasons: readonly string[];
}

export interface ProbePatternResult {
  /** Original pattern text. */
  readonly pattern: string;
  /** Concrete subjects matched from the candidate set (never exceeds cap). */
  readonly matched: readonly string[];
  /** True when the pattern's expansion hit the cap. */
  readonly truncated: boolean;
}

export interface ProbeResult {
  readonly pubAllow: readonly ProbePatternResult[];
  readonly pubDeny: readonly ProbePatternResult[];
  readonly subAllow: readonly ProbePatternResult[];
  readonly subDeny: readonly ProbePatternResult[];
}

export interface TextParseResult {
  readonly lines: readonly string[];
  readonly errors: readonly ParseError[];
}