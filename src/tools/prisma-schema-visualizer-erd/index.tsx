import { useMemo, useRef, useState } from "react";
import { parseSchema } from "./parse-schema";
import { layoutGraph } from "./layout";
import type { Diagnostic, Field, Graph, ModelDef } from "./types";

const SAMPLE = [
  'datasource db {',
  '  provider = "postgresql"',
  '  url      = env("DATABASE_URL")',
  '}',
  '',
  'generator client {',
  '  provider = "prisma-client-js"',
  '}',
  '',
  'enum Role {',
  '  USER',
  '  ADMIN',
  '}',
  '',
  'model User {',
  '  id    Int    @id @default(autoincrement())',
  '  email String @unique',
  '  name  String?',
  '  role  Role   @default(USER)',
  '  posts Post[]',
  '}',
  '',
  'model Post {',
  '  id       Int    @id @default(autoincrement())',
  '  title    String',
  '  authorId Int',
  '  author   User   @relation(fields: [authorId], references: [id])',
  '}',
].join("\n");

function sevClass(s: Diagnostic["severity"]): string {
  if (s === "error") return "text-red-600";
  if (s === "warning") return "text-amber-600";
  return "text-slate-600";
}

function fieldBadges(f: Field): string {
  const badges: string[] = [];
  if (f.isId) badges.push("PK");
  if (f.isUnique) badges.push("UQ");
  if (f.relationFields.length > 0) badges.push("FK");
  if (f.isList) badges.push("[]");
  if (f.isOptional) badges.push("?");
  return badges.join(" ");
}

export default function PrismaSchemaVisualizerErd() {
  const [input, setInput] = useState("");
  const [graph, setGraph] = useState<Graph | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ModelDef | null>(null);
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
    const parsed = parseSchema(input);
    if (!parsed.ok) {
      setError(parsed.error?.message ?? "Unable to parse schema.");
      return;
    }
    setDiagnostics(parsed.diagnostics);
    setGraph(layoutGraph(parsed.models, parsed.relations));
  }

  function copyJson() {
    if (!graph) return;
    const payload = {
      nodes: graph.nodes.map((n) => ({
        id: n.id,
        name: n.model.name,
        fields: n.model.fields.length,
      })),
      edges: graph.edges.map((e) => ({ from: e.from, to: e.to, label: e.label })),
    };
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
  }

  return (
    <div className="mx-auto max-w-6xl p-4 space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Prisma Schema Visualizer (ERD)</h1>
        <p className="text-sm text-slate-600">
          Paste a Prisma schema to render the entity-relationship diagram, model fields, relations, and diagnostics. All parsing runs in your browser.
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
          Copy schema JSON
        </button>
      </div>

      <label htmlFor="prisma-input" className="block text-sm font-medium">
        Prisma schema
      </label>
      <textarea
        id="prisma-input"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        spellCheck={false}
        rows={14}
        className="w-full rounded-md border border-slate-300 p-3 font-mono text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
        placeholder="Paste Prisma schema here..."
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
                {d.modelName ? ` (${d.modelName})` : ""} \u2014 {d.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {graph && (
        <section aria-label="Entity relationship diagram" className="space-y-3">
          <div className="overflow-auto rounded-md border border-slate-200 bg-white p-2">
            <svg
              ref={svgRef}
              role="img"
              aria-label={`ER diagram with ${graph.nodes.length} models and ${graph.edges.length} relations`}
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
                <g key={i}>
                  <polyline
                    points={e.points.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="none"
                    stroke="#64748b"
                    strokeWidth={1.5}
                    markerEnd={e.isSelf ? undefined : "url(#arrow)"}
                  />
                  {e.points[0] && (
                    <text
                      x={e.points[0].x + 6}
                      y={e.points[0].y + 12}
                      fontSize={9}
                      fill="#475569"
                    >
                      {e.label}
                    </text>
                  )}
                </g>
              ))}
              {graph.nodes.map((n) => (
                <g
                  key={n.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`Model ${n.label}`}
                  onFocus={() => setSelected(n.model)}
                  onClick={() => setSelected(n.model)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" || ev.key === " ") {
                      ev.preventDefault();
                      setSelected(n.model);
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
                    stroke={selected?.name === n.id ? "#0f172a" : "#cbd5e1"}
                    strokeWidth={selected?.name === n.id ? 2 : 1}
                  />
                  <text x={n.x + 12} y={n.y + 24} fontSize={12} fontWeight={600} fill="#0f172a">
                    {n.label.length > 24 ? n.label.slice(0, 23) + "\u2026" : n.label}
                  </text>
                  <text x={n.x + 12} y={n.y + 44} fontSize={10} fill="#475569">
                    {n.fieldCount} field{n.fieldCount === 1 ? "" : "s"}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          {selected && (
            <div className="rounded-md border border-slate-200 p-3 text-sm">
              <h2 className="mb-2 font-semibold">Model: {selected.name}</h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <dt className="text-slate-500">fields</dt>
                <dd>{selected.fields.length}</dd>
                <dt className="text-slate-500">db name</dt>
                <dd>{selected.dbName ?? "\u2014"}</dd>
              </dl>
              {selected.fields.length > 0 && (
                <table className="mt-3 w-full text-left text-xs">
                  <thead>
                    <tr className="text-slate-500">
                      <th className="py-1 pr-3">Field</th>
                      <th className="py-1 pr-3">Type</th>
                      <th className="py-1 pr-3">Flags</th>
                      <th className="py-1">Default</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.fields.map((f) => (
                      <tr key={f.name} className="border-t border-slate-100">
                        <td className="py-1 pr-3 font-mono">{f.name}</td>
                        <td className="py-1 pr-3 font-mono">{f.type}</td>
                        <td className="py-1 pr-3">{fieldBadges(f)}</td>
                        <td className="py-1 font-mono text-slate-500">{f.defaultRaw ?? "\u2014"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}