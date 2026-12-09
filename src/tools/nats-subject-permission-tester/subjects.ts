// src/tools/nats-subject-permission-tester/subjects.ts

import {
  SOFT_LIMIT,
  HARD_LIMIT,
  TOKEN_LITERAL_RE,
} from "./schema";
import type {
  ParsedPattern,
  ParseError,
  PatternListParseResult,
  TextParseResult,
} from "./types";

/** Strip a UTF-8 BOM and normalize CRLF/CR to LF. */
export function normalizeText(raw: string): string {
  let s = raw;
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return s.replace(/\r\n?/g, "\n");
}

/**
 * Split into non-empty, non-comment lines. Comment and blank lines are
 * skipped silently. Structural errors are reserved for future use.
 */
export function splitLines(raw: string): TextParseResult {
  const text = normalizeText(raw);
  const out: string[] = [];
  const errors: ParseError[] = [];
  const rawLines = text.split("\n");
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i] ?? "";
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("#")) continue;
    out.push(trimmed);
  }
  return { lines: out, errors };
}

/**
 * Validate one NATS subject pattern.
 * Returns null on success, else a human-readable reason string.
 */
export function validatePattern(pattern: string): string | null {
  if (pattern.length === 0) return "empty pattern";
  if (/\s/.test(pattern)) return "pattern contains whitespace";
  const tokens = pattern.split(".");
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i] ?? "";
    if (tok.length === 0) return "pattern contains an empty token";
    if (tok === "*") continue;
    if (tok === ">") {
      if (i !== tokens.length - 1) return "'>' must be the final token";
      continue;
    }
    if (tok.includes("*") || tok.includes(">")) {
      return "wildcards must occupy a whole token";
    }
    if (!TOKEN_LITERAL_RE.test(tok)) {
      return "token has characters outside the NATS literal set";
    }
  }
  return null;
}

/** Parse one line-list of patterns, applying validation + dedup + caps. */
export function parsePatternList(raw: string): PatternListParseResult {
  const { lines } = splitLines(raw);
  const sourceCount = lines.length;

  if (sourceCount > HARD_LIMIT) {
    const err: ParseError = {
      line: 0,
      raw: "",
      reason: `list has ${sourceCount} entries; hard limit is ${HARD_LIMIT}`,
    };
    return { patterns: [], errors: [err], sourceCount, duplicateCount: 0 };
  }

  const seen = new Set<string>();
  const patterns: ParsedPattern[] = [];
  const errors: ParseError[] = [];
  let duplicateCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const p = lines[i] ?? "";
    const reason = validatePattern(p);
    if (reason) {
      errors.push({ line: i + 1, raw: p, reason });
      continue;
    }
    if (seen.has(p)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(p);
    patterns.push({ text: p, tokens: p.split(".") });
  }

  return { patterns, errors, sourceCount, duplicateCount };
}

/**
 * Compile a pattern's tokens into a predicate over a subject's tokens.
 * Assumes the pattern was already validated.
 */
export function matches(
  patternTokens: readonly string[],
  subjectTokens: readonly string[],
): boolean {
  const n = patternTokens.length;
  const m = subjectTokens.length;
  let i = 0;
  for (; i < n; i += 1) {
    const p = patternTokens[i] ?? "";
    if (p === ">") {
      // '>' matches one or more remaining subject tokens.
      return m - i >= 1;
    }
    if (i >= m) return false;
    if (p === "*") {
      continue;
    }
    if (subjectTokens[i] !== p) return false;
  }
  return i === m;
}

/** Split a concrete subject into tokens after validation, or null if invalid. */
export function parseSubject(subject: string): readonly string[] | null {
  if (subject.length === 0) return null;
  if (/\s/.test(subject)) return null;
  if (subject.includes("*") || subject.includes(">")) return null;
  const tokens = subject.split(".");
  for (const tok of tokens) {
    if (tok.length === 0) return null;
    if (!TOKEN_LITERAL_RE.test(tok)) return null;
  }
  return tokens;
}

/** True when the list exceeds the soft limit (informational warning). */
export function exceedsSoftLimit(count: number): boolean {
  return count > SOFT_LIMIT;
}