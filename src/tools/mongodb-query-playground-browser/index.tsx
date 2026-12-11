import { useCallback, useMemo, useState } from "react";
import { parseQueryText, type ParseError } from "./parse";
import { evaluateQuery, type Doc, type EvalError, type StepTrace } from "./evaluate";

const SAMPLE_COLLECTION = JSON.stringify(
  [
    { _id: 1, name: "alpha", qty: 10, tags: ["a", "b"], meta: { active: true } },
    { _id: 2, name: "beta", qty: 20, tags: ["b"], meta: { active: false } },
    { _id: 3, name: "gamma", qty: 30, tags: [], meta: { active: true } },
    { _id: 4, name: "delta", qty: 40, meta: { active: false } },
  ],
  null,
  2,
);

const SAMPLE_QUERY = JSON.stringify(
  { find: { qty: { $gte: 20 } }, sort: { qty: -1 }, projection: { name: 1, qty: 1 } },
  null,
  2,
);

const MAX_COLLECTION_BYTES = 1_000_000;

interface CollectionParseResult {
  ok: boolean;
  docs: Doc[];
  errors: EvalError[];
}

function parseCollection(text: string): CollectionParseResult {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { ok: false, docs: [], errors: [{ code: "empty-collection", message: "Collection is empty." }] };
  }
  if (new TextEncoder().encode(trimmed).length > MAX_COLLECTION_BYTES) {
    return {
      ok: false,
      docs: [],
      errors: [{ code: "collection-too-large", message: "Collection exceeds the 1 MB limit." }],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      docs: [],
      errors: [{ code: "invalid-collection-json", message: `Collection is not valid JSON: ${msg}` }],
    };
  }
  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      docs: [],
      errors: [{ code: "invalid-collection", message: "Collection must be a JSON array of documents." }],
    };
  }
  for (let i = 0; i < parsed.length; i++) {
    const d = parsed[i];
    if (typeof d !== "object" || d === null || Array.isArray(d)) {
      return {
        ok: false,
        docs: [],
        errors: [
          {
            code: "invalid-document",
            message: `Document at index ${i} must be a JSON object.`,
          },
        ],
      };
    }
  }
  return { ok: true, docs: parsed as Doc[], errors: [] };
}

function ErrorList({ errors }: { errors: Array<ParseError | EvalError> }) {
  if (errors.length === 0) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/30 p-4"
    >
      <h2 className="font-semibold text-red-800 dark:text-red-200">Error</h2>
      <ul className="mt-2 space-y-1">
        {errors.map((err, i) => (
          <li key={`${err.code}-${i}`} className="text-sm text-red-800 dark:text-red-200">
            <span className="font-mono text-xs">{err.code}</span>
            <span> — {err.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TraceTable({ trace }: { trace: StepTrace[] }) {
  if (trace.length === 0) return null;
  return (
    <section
      aria-label="Step trace"
      className="rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4"
    >
      <h2 className="font-semibold text-gray-900 dark:text-gray-100">Step trace</h2>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className="text-left text-gray-600 dark:text-gray-400">
            <th className="py-1 pr-4 font-medium">Stage</th>
            <th className="py-1 pr-4 font-medium">Label</th>
            <th className="py-1 pr-4 font-medium">In</th>
            <th className="py-1 font-medium">Out</th>
          </tr>
        </thead>
        <tbody>
          {trace.map((t, i) => (
            <tr key={`${t.stage}-${i}`} className="border-t border-gray-200 dark:border-gray-700">
              <td className="py-1 pr-4 font-mono text-xs text-gray-900 dark:text-gray-100">{t.stage}</td>
              <td className="py-1 pr-4 text-gray-800 dark:text-gray-200">{t.label}</td>
              <td className="py-1 pr-4 text-gray-800 dark:text-gray-200">{t.input}</td>
              <td className="py-1 text-gray-800 dark:text-gray-200">{t.output}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function MongodbQueryPlaygroundBrowser() {
  const [collection, setCollection] = useState("");
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const result = useMemo(() => {
    if (!submitted) return null;
    const coll = parseCollection(collection);
    if (!coll.ok) return { ok: false as const, errors: coll.errors, result: [], trace: [], stats: null };
    const parsed = parseQueryText(query);
    if (!parsed.ok || !parsed.query) {
      return { ok: false as const, errors: parsed.errors, result: [], trace: [], stats: null };
    }
    const evaluated = evaluateQuery(parsed.query, coll.docs);
    if (!evaluated.ok) {
      return {
        ok: false as const,
        errors: evaluated.errors,
        result: [],
        trace: evaluated.trace,
        stats: evaluated.stats,
      };
    }
    return {
      ok: true as const,
      errors: [] as EvalError[],
      result: evaluated.result,
      trace: evaluated.trace,
      stats: evaluated.stats,
    };
  }, [collection, query, submitted]);

  const run = useCallback(() => setSubmitted(true), []);
  const clear = useCallback(() => {
    setCollection("");
    setQuery("");
    setSubmitted(false);
  }, []);
  const loadSample = useCallback(() => {
    setCollection(SAMPLE_COLLECTION);
    setQuery(SAMPLE_QUERY);
    setSubmitted(false);
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 text-gray-900">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          MongoDB Query Playground
        </h1>
        <p className="text-gray-900 dark:text-gray-200">
          Paste a small JSON collection and a MongoDB <span className="font-mono">find</span> or{" "}
          <span className="font-mono">aggregate</span> query. Parsing and evaluation run entirely in
          your browser; nothing is uploaded, logged, or stored.
        </p>
      </header>

      <div className="space-y-2">
        <label htmlFor="mongo-collection-input" className="block font-medium text-gray-900 dark:text-white">
          Collection (JSON array of documents)
        </label>
        <textarea
          id="mongo-collection-input"
          value={collection}
          onChange={(e) => {
            setCollection(e.target.value);
            setSubmitted(false);
          }}
          rows={10}
          spellCheck={false}
          placeholder='[{"_id":1,"name":"alpha","qty":10}]'
          className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-3 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="space-y-2">
        <label htmlFor="mongo-query-input" className="block font-medium text-gray-900 dark:text-white">
          Query (find or aggregate)
        </label>
        <textarea
          id="mongo-query-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSubmitted(false);
          }}
          rows={8}
          spellCheck={false}
          placeholder='{"find":{"qty":{"$gt":10}}}'
          className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-3 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={run}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            Run
          </button>
          <button
            type="button"
            onClick={loadSample}
            className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            Load sample
          </button>
          <button
            type="button"
            onClick={clear}
            className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            Clear
          </button>
        </div>
      </div>

      <div aria-live="polite" aria-atomic="true" className="space-y-4">
        {result && result.errors.length > 0 ? <ErrorList errors={result.errors} /> : null}

        {result && result.ok && result.stats ? (
          <section
            aria-label="Summary"
            className="rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4"
          >
            <h2 className="font-semibold text-gray-900 dark:text-gray-100">Summary</h2>
            <ul className="mt-2 grid grid-cols-3 gap-2 text-sm">
              <li className="text-gray-800 dark:text-gray-200">
                Scanned: <span className="font-semibold text-gray-900 dark:text-gray-100">{result.stats.scanned}</span>
              </li>
              <li className="text-gray-800 dark:text-gray-200">
                Matched: <span className="font-semibold text-gray-900 dark:text-gray-100">{result.stats.matched}</span>
              </li>
              <li className="text-gray-800 dark:text-gray-200">
                Returned: <span className="font-semibold text-gray-900 dark:text-gray-100">{result.stats.returned}</span>
              </li>
            </ul>
          </section>
        ) : null}

        {result && result.ok ? <TraceTable trace={result.trace} /> : null}

        {result && result.ok ? (
          <section aria-label="Results" className="space-y-2">
            <h2 className="font-semibold text-gray-900 dark:text-gray-100">
              Results ({result.result.length})
            </h2>
            {result.result.length === 0 ? (
              <p className="text-sm text-gray-700 dark:text-gray-300">No documents matched.</p>
            ) : (
              <pre className="max-h-[32rem] overflow-auto rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4 font-mono text-xs text-gray-900 dark:text-gray-100">
                {JSON.stringify(result.result, null, 2)}
              </pre>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}