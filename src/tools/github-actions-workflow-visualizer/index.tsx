import { useMemo, useRef, useState } from "react";
import { parseWorkflow } from "./parse-workflow";
import { buildGraph } from "./build-graph";
import { layoutGraph } from "./layout";
import type { Diagnostic, Graph, Job } from "./types";

const SAMPLE = [
  "name: CI",
  "on:",
  "  push:",
  "    branches: [main]",
  "  pull_request:",
  "jobs:",
  "  build:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/checkout@v4",
  "      - run: npm ci",
  "      - run: npm test",
  "  lint:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/checkout@v4",
  "      - run: npm run lint",
  "  deploy:",
  "    needs: [build, lint]",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - run: echo deploy",
].join("\n");

function sevClass(s: Diagnostic["severity"]): string {
  if (s === "error") return "text-red-600";
  if (s === "warning") return "text-amber-600";
  return "text-slate-600";
}

export default function GithubActionsWorkflowVisualizer() {
  const [input, setInput] = useState("");
  const [graph, setGraph] = useState<Graph | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Job | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const nodeById = useMemo(() => {
    if (!graph) return new Map<string, Graph["nodes"][number]>();
    return new Map(graph.nodes.map((n) => [n.id, n]));
  }, [graph]);

  function run() {
    setError(null);
    setGraph(null);
    setDiagnostics([]);
    setSelected(null);
    const parsed = parseWorkflow(input);
    if (!parsed.ok || !parsed.workflow) {
      setError(parsed.error?.message ?? "Unable to parse workflow.");
      return;
    }
    const built = buildGraph(parsed.workflow);
    const diags: Diagnostic[] = [
      ...(parsed.diagnostics ?? []),
      ...built.diagnostics,
    ];
    setDiagnostics(diags);
    setGraph(layoutGraph(built));
  }

  function copyJson() {
    if (!graph) return;
    const payload = {
      nodes: graph.nodes.map((n) => ({
        id: n.id,
        name: n.job.name,
        runsOn: n.job.runsOn,
        needs: n.job.needs,
        steps: n.job.steps.length,
      })),
      edges: graph.edges.map((e) => ({ from: e.from, to: e.to })),
    };
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
  }

  return (
    <div className="mx-auto max-w-6xl p-4 space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">GitHub Actions Workflow Visualizer</h1>
        <p className="text-sm text-slate-600">
          Paste a workflow YAML to render the job graph, triggers, matrix, and diagnostics. All parsing runs in your browser.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={run}
          className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
        >
          Visualize
        </button>
        <button
          type="button"
          onClick={() => setInput(SAMPLE)}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
        >
          Load sample
        </button>
        <button
          type="button"
          onClick={() => {
            setInput("");
            setGraph(null);
            setDiagnostics([]);
            setError(null);
            setSelected(null);
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={copyJson}
          disabled={!graph}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50"
        >
          Copy graph JSON
        </button>
      </div>

      <label htmlFor="gha-input" className="block text-sm font-medium">
        Workflow YAML
      </label>
      <textarea
        id="gha-input"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        spellCheck={false}
        rows={14}
        className="w-full rounded-md border border-slate-300 p-3 font-mono text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
        placeholder="Paste GitHub Actions workflow YAML here..."
      />

      {error && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {diagnostics.length > 0 && (
        <section aria-label="Diagnostics" className="rounded-md border border-slate-200 p-3">
          <h2 className="mb-2 text-sm font-semibold">Diagnostics</h2>
          <ul className="space-y-1 text-xs">
            {diagnostics.map((d, i) => (
              <li key={i} className={sevClass(d.severity)}>
                [{d.severity}] {d.code}
                {d.jobId ? ` (${d.jobId})` : ""} — {d.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {graph && (
        <section aria-label="Job graph" className="space-y-3">
          <div className="overflow-auto rounded-md border border-slate-200 bg-white p-2">
            <svg
              ref={svgRef}
              role="img"
              aria-label={`Workflow job graph with ${graph.nodes.length} jobs and ${graph.edges.length} dependencies`}
              width={graph.width}
              height={graph.height}
              viewBox={`0 0 ${graph.width} ${graph.height}`}
            >
              <defs>
                <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b" />
                </marker>
              </defs>
              {graph.edges.map((e, i) => (
                <polyline
                  key={i}
                  points={e.points.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke="#64748b"
                  strokeWidth={1.5}
                  markerEnd="url(#arrow)"
                />
              ))}
              {graph.nodes.map((n) => (
                <g
                  key={n.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`Job ${n.label}`}
                  onFocus={() => setSelected(n.job)}
                  onClick={() => setSelected(n.job)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" || ev.key === " ") {
                      ev.preventDefault();
                      setSelected(n.job);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  <rect
                    x={n.x}
                    y={n.y}
                    width={n.width}
                    height={n.height}
                    rx={8}
                    fill="#f8fafc"
                    stroke={selected?.id === n.id ? "#0f172a" : "#cbd5e1"}
                    strokeWidth={selected?.id === n.id ? 2 : 1}
                  />
                  <text x={n.x + 12} y={n.y + 24} fontSize={12} fontWeight={600} fill="#0f172a">
                    {n.label.length > 26 ? n.label.slice(0, 25) + "\u2026" : n.label}
                  </text>
                  <text x={n.x + 12} y={n.y + 44} fontSize={10} fill="#475569">
                    {n.job.steps.length} step{n.job.steps.length === 1 ? "" : "s"}
                    {n.job.matrix ? ` \u00B7 matrix \u00D7${n.job.matrix.totalCombinations}` : ""}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          {selected && (
            <div className="rounded-md border border-slate-200 p-3 text-sm">
              <h2 className="mb-2 font-semibold">Job: {selected.name ?? selected.id}</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <dt className="text-slate-500">id</dt><dd>{selected.id}</dd>
                <dt className="text-slate-500">runs-on</dt><dd>{Array.isArray(selected.runsOn) ? selected.runsOn.join(", ") : selected.runsOn ?? "\u2014"}</dd>
                <dt className="text-slate-500">needs</dt><dd>{selected.needs.length ? selected.needs.join(", ") : "\u2014"}</dd>
                <dt className="text-slate-500">if</dt><dd>{selected.if ?? "\u2014"}</dd>
                <dt className="text-slate-500">uses</dt><dd>{selected.uses ?? "\u2014"}</dd>
                {selected.matrix && (
                  <>
                    <dt className="text-slate-500">matrix</dt>
                    <dd>
                      {selected.matrix.axes.map((a) => `${a.name}(${a.count})`).join(", ")}
                      {" \u00B7 total "}
                      {selected.matrix.totalCombinations}
                    </dd>
                  </>
                )}
              </dl>
              {selected.steps.length > 0 && (
                <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs">
                  {selected.steps.map((s, i) => (
                    <li key={i}>
                      {s.name ?? s.uses ?? (s.run ? s.run.split("\n")[0] : `step ${s.index + 1}`)}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}