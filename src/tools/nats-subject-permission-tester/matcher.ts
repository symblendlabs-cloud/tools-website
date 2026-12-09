// src/tools/nats-subject-permission-tester/matcher.ts

import { REASON, PROBE_CAP } from "./schema";
import { matches, parseSubject } from "./subjects";
import type {
  CandidateResult,
  Decision,
  ParsedPattern,
  ProbePatternResult,
  ProbeResult,
  PermissionSet,
} from "./types";

/** True if any pattern in the list matches the subject tokens. */
function anyMatch(
  patterns: readonly ParsedPattern[],
  subjectTokens: readonly string[],
): boolean {
  for (const p of patterns) {
    if (matches(p.tokens, subjectTokens)) return true;
  }
  return false;
}

function decide(
  allowMatch: boolean,
  denyMatch: boolean,
): { decision: Decision; reasons: readonly string[] } {
  if (denyMatch && allowMatch) {
    return { decision: "deny", reasons: [REASON.DENY_LIST] };
  }
  if (denyMatch) {
    return { decision: "deny", reasons: [REASON.DENY_LIST, REASON.NO_ALLOW] };
  }
  if (allowMatch) {
    return { decision: "allow", reasons: [REASON.ALLOW_LIST, REASON.NO_DENY] };
  }
  return { decision: "none", reasons: [REASON.NOTHING] };
}

/** Compute pub + sub decisions and reasoning codes for one subject. */
export function evaluateCandidate(
  subject: string,
  subjectTokens: readonly string[],
  set: PermissionSet,
): CandidateResult {
  const pubAllow = anyMatch(set.publishAllow, subjectTokens);
  const pubDeny = anyMatch(set.publishDeny, subjectTokens);
  const subAllow = anyMatch(set.subscribeAllow, subjectTokens);
  const subDeny = anyMatch(set.subscribeDeny, subjectTokens);

  const a = decide(pubAllow, pubDeny);
  const b = decide(subAllow, subDeny);

  return {
    subject,
    pub: a.decision,
    sub: b.decision,
    pubReasons: a.reasons,
    subReasons: b.reasons,
  };
}

export interface EvaluateBatchResult {
  readonly results: readonly CandidateResult[];
  readonly errors: readonly { readonly line: number; readonly raw: string; readonly reason: string }[];
  readonly subjectCount: number;
}

/**
 * Evaluate a batch of candidates. Invalid subjects are skipped and reported
 * via `errors` (line = index+1 within the candidates text).
 */
export function evaluateBatch(
  candidates: readonly string[],
  set: PermissionSet,
): EvaluateBatchResult {
  const results: CandidateResult[] = [];
  const errors: { line: number; raw: string; reason: string }[] = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const raw = candidates[i] ?? "";
    const tokens = parseSubject(raw);
    if (!tokens) {
      errors.push({ line: i + 1, raw, reason: "not a valid concrete subject" });
      continue;
    }
    results.push(evaluateCandidate(raw, tokens, set));
  }
  return { results, errors, subjectCount: candidates.length };
}

/**
 * Expand one pattern against a concrete candidate list, capped at PROBE_CAP
 * results. Order is preserved.
 */
export function probePattern(
  pattern: ParsedPattern,
  candidateTokens: readonly { readonly raw: string; readonly tokens: readonly string[] }[],
): ProbePatternResult {
  const matched: string[] = [];
  let truncated = false;
  for (const c of candidateTokens) {
    if (!matches(pattern.tokens, c.tokens)) continue;
    if (matched.length >= PROBE_CAP) {
      truncated = true;
      break;
    }
    matched.push(c.raw);
  }
  return { pattern: pattern.text, matched, truncated };
}

/** Probe all four permission lists against the same candidates. */
export function probeSet(
  set: PermissionSet,
  candidateTokens: readonly { readonly raw: string; readonly tokens: readonly string[] }[],
): ProbeResult {
  const map = (list: readonly ParsedPattern[]): readonly ProbePatternResult[] =>
    list.map((p) => probePattern(p, candidateTokens));
  return {
    pubAllow: map(set.publishAllow),
    pubDeny: map(set.publishDeny),
    subAllow: map(set.subscribeAllow),
    subDeny: map(set.subscribeDeny),
  };
}

/** Prepare candidates as {raw, tokens}; invalid entries are dropped. */
export function prepareCandidates(
  candidates: readonly string[],
): readonly { readonly raw: string; readonly tokens: readonly string[] }[] {
  const out: { raw: string; tokens: readonly string[] }[] = [];
  for (const c of candidates) {
    const t = parseSubject(c);
    if (t) out.push({ raw: c, tokens: t });
  }
  return out;
}