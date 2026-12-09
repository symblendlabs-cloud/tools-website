// src/tools/nats-subject-permission-tester/schema.ts

import type { Decision } from "./types";

/** Soft per-list cap: inputs above this warn but are still processed. */
export const SOFT_LIMIT = 2000;

/** Hard per-list cap: inputs above this are rejected. */
export const HARD_LIMIT = 5000;

/** Maximum concrete subjects returned per probe pattern. */
export const PROBE_CAP = 10000;

/** Maximum candidate subjects evaluated in a single run. */
export const CANDIDATE_HARD_LIMIT = 5000;

/** Allowed literal token character class (NATS subset) + wildcards. */
export const TOKEN_LITERAL_RE = /^[A-Za-z0-9_\/\\-]+$/;

/** A plain subject token (no wildcard). */
export const SUBJECT_TOKEN_RE = /^[A-Za-z0-9_\/\\-]+$/;

export const DECISION_LABELS: Record<Decision, string> = {
  allow: "Allow",
  deny: "Deny",
  none: "No match",
};

export const REASON = {
  DENY_LIST: "deny-list match",
  NO_ALLOW: "no allow match",
  ALLOW_LIST: "allow-list match",
  NO_DENY: "no deny-list match",
  NOTHING: "no allow or deny match",
} as const;

export const SAMPLE_PERMISSIONS = `# NATS user permission set (one pattern per line)

# Publishes
publish:
orders.*
events.created
telemetry.>

# Subscribes
subscribe:
orders.*
events.>
control.>

# Deny overrides
publishDeny:
orders.delete
telemetry.secret.>

subscribeDeny:
control.admin.>
`;

export const SAMPLE_CANDIDATES = `orders.create
orders.delete
orders.list.audit
events.created
events.updated
telemetry.metrics
telemetry.secret.token
control.admin.shutdown
control.status
public.news
`;

export const SAMPLE_PROBE_PROMPT = "orders.*";