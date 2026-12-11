import type { BuildResult, Diagnostic, Job, Workflow } from "./types";

const MAX_NODES = 500;

export function buildGraph(workflow: Workflow): BuildResult {
  const diagnostics: Diagnostic[] = [];
  const jobs = workflow.jobs;
  const jobIds = new Set(jobs.map((j) => j.id));
  const byId = new Map<string, Job>(jobs.map((j) => [j.id, j]));

  const edges: { from: string; to: string }[] = [];
  const adjacency = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const j of jobs) {
    adjacency.set(j.id, []);
    indegree.set(j.id, 0);
  }

  for (const j of jobs) {
    for (const dep of j.needs) {
      if (!jobIds.has(dep)) {
        diagnostics.push({
          severity: "warning",
          code: "needs-missing",
          jobId: j.id,
          message: `Job "${j.id}" needs unknown job "${dep}".`,
        });
        continue;
      }
      edges.push({ from: dep, to: j.id });
      adjacency.get(dep)!.push(j.id);
      indegree.set(j.id, (indegree.get(j.id) ?? 0) + 1);
    }
  }

  // Cycle detection (Kahn). Nodes left over are in cycles.
  const queue: string[] = [];
  for (const [id, deg] of indegree) if (deg === 0) queue.push(id);
  const visited = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!;
    visited.add(id);
    for (const n of adjacency.get(id) ?? []) {
      indegree.set(n, (indegree.get(n) ?? 0) - 1);
      if ((indegree.get(n) ?? 0) === 0) queue.push(n);
    }
  }
  const cycleNodes = jobs.map((j) => j.id).filter((id) => !visited.has(id));
  if (cycleNodes.length > 0) {
    diagnostics.push({
      severity: "error",
      code: "needs-cycle",
      message: `Cyclic "needs" dependency among: ${cycleNodes.join(", ")}.`,
    });
  }

  if (jobs.length > MAX_NODES) {
    diagnostics.push({
      severity: "warning",
      code: "too-many-jobs",
      message: `Workflow has ${jobs.length} jobs; rendering capped at ${MAX_NODES}.`,
    });
  }

  const nodes = jobs.map((j) => ({ id: j.id, label: j.name ?? j.id, job: j }));
  void byId;
  return { workflow, nodes, edges, diagnostics };
}

export function computeLayers(edges: { from: string; to: string }[], ids: string[]): Map<string, number> {
  const idSet = new Set(ids);
  const layer = new Map<string, number>();
  for (const id of ids) layer.set(id, 0);

  const out = new Map<string, string[]>();
  for (const id of ids) out.set(id, []);
  const indeg = new Map<string, number>();
  for (const id of ids) indeg.set(id, 0);
  for (const e of edges) {
    if (!idSet.has(e.from) || !idSet.has(e.to)) continue;
    out.get(e.from)!.push(e.to);
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, d] of indeg) if (d === 0) queue.push(id);
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!;
    seen.add(id);
    const l = layer.get(id) ?? 0;
    for (const n of out.get(id) ?? []) {
      layer.set(n, Math.max(layer.get(n) ?? 0, l + 1));
      indeg.set(n, (indeg.get(n) ?? 0) - 1);
      if ((indeg.get(n) ?? 0) === 0) queue.push(n);
    }
  }
  // Cycle fallback: assign remaining nodes to the next layer deterministically.
  const leftover = ids.filter((id) => !seen.has(id)).sort();
  let fallback = 0;
  for (const id of leftover) {
    layer.set(id, fallback);
    fallback += 1;
  }
  return layer;
}