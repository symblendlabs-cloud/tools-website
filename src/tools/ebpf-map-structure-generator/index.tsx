import { useMemo, useState } from "react";
import { parseSpec } from "./parsers";
import { validateModel, hasErrors } from "./validators";
import { generateAll } from "./generators";
import type { Diagnostic } from "./types";

const EXAMPLE = `{
  "maps": [
    {
      "name": "conn_counts",
      "type": "hash",
      "key": "u32",
      "value": "u64",
      "max_entries": 1024
    },
    {
      "name": "events",
      "type": "ringbuf",
      "key": "u32",
      "value": "u64",
      "max_entries": 262144
    }
  ]
}`;

type TabKey = "cDecls" | "libbpfInit" | "jsonReport";

const TABS: { key: TabKey; label: string }[] = [
  { key: "cDecls", label: "C declarations" },
  { key: "libbpfInit", label: "libbpf initializers" },
  { key: "jsonReport", label: "JSON report" },
];

const MAX_RENDER_MAPS = 200;

export default function EbpfMapStructureGenerator() {
  const [input, setInput] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("cDecls");
  const [copied, setCopied] = useState<TabKey | null>(null);

  const parseResult = useMemo(() => parseSpec(input), [input]);

  const modelDiagnostics: Diagnostic[] = useMemo(
    () => (parseResult.model ? validateModel(parseResult.model) : []),
    [parseResult],
  );

  const allDiagnostics: Diagnostic[] = useMemo(
    () => [...parseResult.diagnostics, ...modelDiagnostics],
    [parseResult, modelDiagnostics],
  );

  const errorDiagnostics = allDiagnostics.filter(
    (d) => d.severity === "error",
  );
  const warningDiagnostics = allDiagnostics.filter(
    (d) => d.severity === "warning",
  );

  const outputs = useMemo(
    () =>
      parseResult.model
        ? generateAll(parseResult.model)
        : { cDecls: "", libbpfInit: "", jsonReport: "" },
    [parseResult],
  );

  const blocked = !parseResult.ok || hasErrors(modelDiagnostics);
  const mapCount = parseResult.model?.maps.length ?? 0;
  const tooMany = mapCount > MAX_RENDER_MAPS;

  const handleCopy = async (key: TabKey) => {
    try {
      await navigator.clipboard.writeText(outputs[key]);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
    }
  };

  const loadExample = () => {
    setInput(EXAMPLE);
  };

  const clearAll = () => {
    setInput("");
    setCopied(null);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">
          eBPF Map Structure Generator
        </h1>
        <p className="text-sm text-slate-600">
          Convert a JSON spec of eBPF maps into C declarations
          (<code>SEC(&quot;.maps&quot;)</code>), legacy libbpf initializers,
          and a normalized JSON report. Runs entirely in your browser; no
          data leaves the page.
        </p>
      </header>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="ebpf-map-spec" className="text-sm font-medium">
            Map spec (JSON)
          </label>
          <button
            type="button"
            onClick={loadExample}
            className="rounded border px-2 py-1 text-xs"
          >
            Load example
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="rounded border px-2 py-1 text-xs"
          >
            Clear
          </button>
        </div>
        <textarea
          id="ebpf-map-spec"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={14}
          spellCheck={false}
          placeholder={EXAMPLE}
          className="w-full rounded border p-3 font-mono text-sm"
          aria-describedby="ebpf-map-spec-help"
        />
        <p id="ebpf-map-spec-help" className="text-xs text-slate-500">
          Provide an object with a &quot;maps&quot; array, or a top-level
          array of maps. Each map needs name, type, key, value; optional
          max_entries and flags. Supported types: hash, array, percpu_hash,
          percpu_array, lru_hash, lru_percpu_hash, ringbuf,
          perf_event_array, prog_array, stack_trace, queue, stack.
        </p>
      </section>

      {parseResult.error && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          {parseResult.error}
        </div>
      )}

      {allDiagnostics.length > 0 && (
        <section
          aria-label="Diagnostics"
          className="space-y-2 rounded border p-3"
        >
          <h2 className="text-sm font-semibold">
            Diagnostics ({errorDiagnostics.length} error
            {errorDiagnostics.length === 1 ? "" : "s"},{" "}
            {warningDiagnostics.length} warning
            {warningDiagnostics.length === 1 ? "" : "s"})
          </h2>
          <ul className="space-y-1 text-xs">
            {errorDiagnostics.map((d, i) => (
              <li key={`e-${d.code}-${i}`} className="text-red-700">
                <span className="font-mono">
                  [{d.severity}] {d.code}
                </span>
                {" — "}
                {d.message}
              </li>
            ))}
            {warningDiagnostics.map((d, i) => (
              <li key={`w-${d.code}-${i}`} className="text-amber-700">
                <span className="font-mono">
                  [{d.severity}] {d.code}
                </span>
                {" — "}
                {d.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {parseResult.ok && parseResult.model && (
        <section className="space-y-3">
          {tooMany && (
            <div
              role="alert"
              className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800"
            >
              {mapCount} maps exceeds the {MAX_RENDER_MAPS}-map preview
              limit. Showing the first {MAX_RENDER_MAPS} only; copy copies
              the full output.
            </div>
          )}

          <div
            role="tablist"
            aria-label="Generated outputs"
            className="flex flex-wrap gap-2 border-b"
          >
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={activeTab === t.key}
                aria-controls={`panel-${t.key}`}
                id={`tab-${t.key}`}
                onClick={() => setActiveTab(t.key)}
                className={
                  "rounded-t px-3 py-1 text-sm " +
                  (activeTab === t.key
                    ? "border border-b-0 bg-white font-medium"
                    : "text-slate-600")
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          {blocked && (
            <p
              role="alert"
              className="rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800"
            >
              Fix the errors above to see generated output.
            </p>
          )}

          {!blocked && (
            <div
              role="tabpanel"
              id={`panel-${activeTab}`}
              aria-labelledby={`tab-${activeTab}`}
              tabIndex={0}
              className="space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  {mapCount} map{mapCount === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(activeTab)}
                  className="rounded border px-2 py-1 text-xs"
                >
                  {copied === activeTab ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="max-h-96 overflow-auto rounded border bg-slate-50 p-3 text-xs">
                <code>{outputs[activeTab]}</code>
              </pre>
            </div>
          )}
        </section>
      )}
    </div>
  );
}