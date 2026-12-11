import { parse as parseYaml, YAMLParseError } from "yaml";
import type {
  Diagnostic,
  Job,
  MatrixSummary,
  ParseResult,
  Step,
  TriggerKind,
  TriggerSummary,
  Workflow,
} from "./types";

const MAX_BYTES = 1_000_000;

const KNOWN_TOP_LEVEL = new Set([
  "name",
  "run-name",
  "on",
  "jobs",
  "env",
  "defaults",
  "concurrency",
  "permissions",
]);

const KNOWN_TRIGGERS: Record<string, TriggerKind> = {
  push: "push",
  pull_request: "pull_request",
  pull_request_target: "pull_request_target",
  workflow_dispatch: "workflow_dispatch",
  workflow_call: "workflow_call",
  schedule: "schedule",
  release: "release",
  repository_dispatch: "repository_dispatch",
  merge_group: "merge_group",
  issues: "issues",
  issue_comment: "issue_comment",
  workflow_run: "workflow_run",
};

function stripBom(s: string): string {
  if (s.charCodeAt(0) === 0xfeff) return s.slice(1);
  return s;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function toStringArray(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .filter((x) => typeof x === "string" || typeof x === "number" || typeof x === "boolean")
      .map((x) => String(x));
  }
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return [String(v)];
  return [];
}

function summarizeMatrix(v: unknown): MatrixSummary | undefined {
  if (!isPlainObject(v)) return undefined;
  const axes: MatrixSummary["axes"] = [];
  let total = 1;
  for (const [name, raw] of Object.entries(v)) {
    if (name === "include" || name === "exclude") continue;
    const values = toStringArray(raw);
    axes.push({ name, values, count: values.length });
    if (values.length > 0) total *= values.length;
  }
  const include = Array.isArray(v.include) ? v.include.length : 0;
  const exclude = Array.isArray(v.exclude) ? v.exclude.length : 0;
  if (axes.length === 0 && include === 0 && exclude === 0) return undefined;
  return { axes, totalCombinations: total, includeCount: include, excludeCount: exclude };
}

function summarizeTriggers(on: unknown): TriggerSummary[] {
  if (on == null) return [];
  if (typeof on === "string") {
    const kind = KNOWN_TRIGGERS[on] ?? "other";
    return [{ key: on, kind }];
  }
  if (Array.isArray(on)) {
    return on
      .filter((x): x is string => typeof x === "string")
      .map((k) => ({ key: k, kind: KNOWN_TRIGGERS[k] ?? "other" }));
  }
  if (isPlainObject(on)) {
    return Object.entries(on).map(([key, val]) => {
      const kind = KNOWN_TRIGGERS[key] ?? "other";
      let detail: string | undefined;
      if (key === "schedule" && Array.isArray(val)) {
        const crons = val
          .map((e) => (isPlainObject(e) && typeof e.cron === "string" ? e.cron : null))
          .filter((c): c is string => c !== null);
        if (crons.length) detail = crons.join(", ");
      } else if (isPlainObject(val)) {
        const branches = toStringArray(val.branches);
        const paths = toStringArray(val.paths);
        const types = toStringArray(val.types);
        const parts: string[] = [];
        if (branches.length) parts.push("branches: " + branches.join("|"));
        if (paths.length) parts.push("paths: " + paths.join("|"));
        if (types.length) parts.push("types: " + types.join("|"));
        if (parts.length) detail = parts.join("; ");
      }
      return { key, kind, detail };
    });
  }
  return [];
}

function summarizeSteps(steps: unknown): Step[] {
  if (!Array.isArray(steps)) return [];
  const out: Step[] = [];
  steps.forEach((s, i) => {
    if (!isPlainObject(s)) {
      out.push({ index: i });
      return;
    }
    const step: Step = { index: i };
    if (typeof s.name === "string") step.name = s.name;
    if (typeof s.id === "string") step.id = s.id;
    if (typeof s.uses === "string") step.uses = s.uses;
    if (typeof s.run === "string") step.run = s.run;
    if (typeof s.if === "string") step.if = s.if;
    out.push(step);
  });
  return out;
}

function summarizeJob(id: string, v: unknown): Job {
  const job: Job = { id, needs: [], steps: [] };
  if (!isPlainObject(v)) return job;
  if (typeof v.name === "string") job.name = v.name;
  if (typeof v.uses === "string") job.uses = v.uses;
  if (typeof v.if === "string") job.if = v.if;
  if (typeof v["runs-on"] === "string") job.runsOn = v["runs-on"];
  else if (Array.isArray(v["runs-on"])) {
    job.runsOn = v["runs-on"].filter((x): x is string => typeof x === "string");
  }
  job.needs = toStringArray(v.needs);
  job.steps = summarizeSteps(v.steps);
  const matrix = summarizeMatrix(v.strategy && isPlainObject(v.strategy) ? v.strategy.matrix : undefined);
  if (matrix) job.matrix = matrix;
  return job;
}

export function parseWorkflow(input: string): ParseResult & { diagnostics?: Diagnostic[] } {
  if (typeof input !== "string") {
    return { ok: false, error: { message: "Input must be a string." } };
  }
  if (input.length > MAX_BYTES) {
    return { ok: false, error: { message: `Input exceeds ${MAX_BYTES} bytes.` } };
  }
  const src = stripBom(input);
  if (src.trim().length === 0) {
    return { ok: false, error: { message: "Input is empty." } };
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(src);
  } catch (e) {
    if (e instanceof YAMLParseError) {
      const pos = e.linePos && e.linePos[0];
      const line = pos ? pos.line : undefined;
      const col = pos ? pos.col : undefined;
      return { ok: false, error: { message: e.message, line, col } };
    }
    return { ok: false, error: { message: e instanceof Error ? e.message : "YAML parse error." } };
  }

  const diagnostics: Diagnostic[] = [];

  if (!isPlainObject(parsed)) {
    diagnostics.push({
      severity: "error",
      code: "not-object",
      message: "Workflow YAML must be a mapping at the top level.",
    });
    return {
      ok: true,
      workflow: { on: [], jobs: [], raw: parsed },
      diagnostics,
    };
  }

  for (const key of Object.keys(parsed)) {
    if (!KNOWN_TOP_LEVEL.has(key)) {
      diagnostics.push({
        severity: "warning",
        code: "unknown-top-key",
        message: `Unknown top-level key: "${key}".`,
      });
    }
  }

  if (!("on" in parsed)) {
    diagnostics.push({ severity: "warning", code: "missing-on", message: 'Missing "on:" trigger block.' });
  }
  if (!("jobs" in parsed)) {
    diagnostics.push({ severity: "error", code: "missing-jobs", message: 'Missing "jobs:" block.' });
  }

  const on = summarizeTriggers(parsed.on);
  const jobsRaw = isPlainObject(parsed.jobs) ? parsed.jobs : {};
  const jobs: Job[] = [];
  for (const [id, v] of Object.entries(jobsRaw)) {
    const job = summarizeJob(id, v);
    if (!job.uses && job.steps.length === 0) {
      diagnostics.push({
        severity: "info",
        code: "empty-job",
        jobId: id,
        message: `Job "${id}" has no steps and no reusable workflow call.`,
      });
    }
    jobs.push(job);
  }

  const workflow: Workflow = {
    on,
    jobs,
    raw: parsed,
  };
  if (typeof parsed.name === "string") workflow.name = parsed.name;

  return { ok: true, workflow, diagnostics };
}