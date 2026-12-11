export type TriggerKind =
  | "push"
  | "pull_request"
  | "pull_request_target"
  | "workflow_dispatch"
  | "workflow_call"
  | "schedule"
  | "release"
  | "repository_dispatch"
  | "merge_group"
  | "issues"
  | "issue_comment"
  | "workflow_run"
  | "other";

export interface TriggerSummary {
  key: string;
  kind: TriggerKind;
  detail?: string;
}

export interface Step {
  index: number;
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
}

export interface MatrixSummary {
  axes: { name: string; values: string[]; count: number }[];
  totalCombinations: number;
  includeCount: number;
  excludeCount: number;
}

export interface Job {
  id: string;
  name?: string;
  runsOn?: string | string[];
  if?: string;
  uses?: string;
  needs: string[];
  steps: Step[];
  matrix?: MatrixSummary;
}

export interface Workflow {
  name?: string;
  on: TriggerSummary[];
  jobs: Job[];
  raw: unknown;
}

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  jobId?: string;
}

export interface GraphNode {
  id: string;
  label: string;
  layer: number;
  x: number;
  y: number;
  width: number;
  height: number;
  job: Job;
}

export interface GraphEdge {
  from: string;
  to: string;
  points: { x: number; y: number }[];
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
}

export interface ParseResult {
  ok: boolean;
  workflow?: Workflow;
  error?: { message: string; line?: number; col?: number };
}

export interface BuildResult {
  workflow: Workflow;
  nodes: Omit<GraphNode, "x" | "y" | "layer" | "width" | "height">[];
  edges: { from: string; to: string }[];
  diagnostics: Diagnostic[];
}