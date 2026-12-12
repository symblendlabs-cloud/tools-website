import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { getFormat, isSqlFormat, formatsByKind } from "./formats";
import { translate } from "./translate";
import { parseVariantSlug, variantSlug, relatedVariants } from "./variant";
import { VARIANT_MANIFEST } from "./variant-manifest.generated";
import type { FormatId, Note, Reason, TranslationResult } from "./types";

interface ResultState {
  ok: true;
  output: string;
  notes: Note[];
}

interface ErrorState {
  ok: false;
  error: string;
  reasons: Reason[];
}

interface ToolProps {
  initialVariant?: string;
}

const DEFAULT_SOURCE: FormatId = "postgres";
const DEFAULT_TARGET: FormatId = "mongodb";

const SQL_OPTIONS = formatsByKind("sql");
const NOSQL_OPTIONS = formatsByKind("nosql");

const LIVE_VARIANTS = VARIANT_MANIFEST.variants;

function isLivePair(source: FormatId, target: FormatId): boolean {
  return LIVE_VARIANTS.some((v) => v.source === source && v.target === target);
}

function resolveInitial(
  variantParam: string | undefined,
  initialVariant: string | undefined,
): { source: FormatId; target: FormatId } {
  const slug = variantParam ?? initialVariant;
  if (slug !== undefined) {
    const parsed = parseVariantSlug(slug);
    if (parsed.source !== null && parsed.target !== null && isLivePair(parsed.source, parsed.target)) {
      return { source: parsed.source, target: parsed.target };
    }
  }
  return { source: DEFAULT_SOURCE, target: DEFAULT_TARGET };
}

export default function SqlToNosqlQueryTranslator({ initialVariant }: ToolProps) {
  const params = useParams<{ variant?: string }>();
  const navigate = useNavigate();

  const initial = useMemo(
    () => resolveInitial(params.variant, initialVariant),
    [params.variant, initialVariant],
  );

  const [source, setSourceState] = useState<FormatId>(initial.source);
  const [target, setTargetState] = useState<FormatId>(initial.target);
  const [input, setInput] = useState<string>("");
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    setSourceState(initial.source);
    setTargetState(initial.target);
  }, [initial]);

  const syncUrl = useCallback(
    (nextSource: FormatId, nextTarget: FormatId): void => {
      if (!isLivePair(nextSource, nextTarget)) return;
      const slug = variantSlug(nextSource, nextTarget);
      navigate(`/tools/sql-to-nosql-query-translator/${slug}/`);
    },
    [navigate],
  );

  const onSourceChange = useCallback(
    (id: FormatId): void => {
      if (id === target) return;
      setSourceState(id);
      syncUrl(id, target);
    },
    [syncUrl, target],
  );

  const onTargetChange = useCallback(
    (id: FormatId): void => {
      if (id === source) return;
      setTargetState(id);
      syncUrl(source, id);
    },
    [syncUrl, source],
  );

  const direction = useMemo<"sql-sql" | "sql-nosql" | "nosql-nosql" | "nosql-sql">(() => {
    const s = isSqlFormat(source) ? "sql" : "nosql";
    const t = isSqlFormat(target) ? "sql" : "nosql";
    if (s === "sql" && t === "sql") return "sql-sql";
    if (s === "sql" && t === "nosql") return "sql-nosql";
    if (s === "nosql" && t === "nosql") return "nosql-nosql";
    return "nosql-sql";
  }, [source, target]);

  const directionBlocked = direction === "nosql-sql";

  const onConvert = useCallback(async (): Promise<void> => {
    if (input.trim() === "" || directionBlocked) return;
    setBusy(true);
    try {
      const r = await translate(source, target, input);
      setResult(r);
    } finally {
      setBusy(false);
    }
  }, [input, source, target, directionBlocked]);

  const onClear = useCallback((): void => {
    setInput("");
    setResult(null);
  }, []);

  const onCopy = useCallback(async (): Promise<void> => {
    if (result === null || !result.ok) return;
    try {
      await navigator.clipboard.writeText(result.output);
    } catch {
      /* clipboard unavailable */
    }
  }, [result]);

  const related = useMemo(() => {
    const all = LIVE_VARIANTS.map((v) => ({
      id: v.id,
      slug: v.slug,
      source: v.source as FormatId,
      target: v.target as FormatId,
    }));
    return relatedVariants(
      { id: `${source}-to-${target}`, slug: variantSlug(source, target), source, target },
      all,
    ).slice(0, 8);
  }, [source, target]);

  const sourceFormat = getFormat(source);
  const targetFormat = getFormat(target);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-8">
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          {sourceFormat.label} to {targetFormat.label}
        </h2>
        <p className="mt-3 max-w-3xl text-base text-slate-600">
          Translate queries between 13 SQL dialects and 12 NoSQL engines. All processing runs in your
          browser; nothing is uploaded.
        </p>
      </header>

      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">Source format</span>
          <select
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-slate-500 focus:outline-none"
            value={source}
            onChange={(e) => onSourceChange(e.target.value as FormatId)}
          >
            <optgroup label="SQL dialects">
              {SQL_OPTIONS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </optgroup>
            <optgroup label="NoSQL engines">
              {NOSQL_OPTIONS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </optgroup>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">Target format</span>
          <select
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-slate-500 focus:outline-none"
            value={target}
            onChange={(e) => onTargetChange(e.target.value as FormatId)}
          >
            <optgroup label="SQL dialects">
              {SQL_OPTIONS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </optgroup>
            <optgroup label="NoSQL engines">
              {NOSQL_OPTIONS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </optgroup>
          </select>
        </label>
      </section>

      {directionBlocked ? (
        <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-900">
          NoSQL to SQL translation is not supported yet. Pick a SQL source dialect or a NoSQL target.
        </div>
      ) : null}

      <section className="mb-6">
        <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="input-query">
          Input query
        </label>
        <textarea
          id="input-query"
          className="h-48 w-full rounded-md border border-slate-300 bg-white p-3 font-mono text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          spellCheck={false}
        />
        <div className="mt-3 flex gap-3">
          <button
            type="button"
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
            onClick={() => void onConvert()}
            disabled={busy || input.trim() === "" || directionBlocked}
          >
            {busy ? "Converting…" : "Convert"}
          </button>
          <button
            type="button"
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            onClick={onClear}
          >
            Clear
          </button>
        </div>
      </section>

      {result !== null && result.ok ? <ResultPanel result={result} onCopy={() => void onCopy()} /> : null}
      {result !== null && !result.ok ? <ErrorPanel error={result} /> : null}

      {related.length > 0 ? (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold text-slate-900">Related translations</h2>
          <ul className="flex flex-wrap gap-2">
            {related.map((v) => (
              <li key={v.id}>
                <a
                  className="rounded-full border border-slate-300 px-3 py-1 text-sm text-slate-700 hover:bg-slate-100"
                  href={`/tools/sql-to-nosql-query-translator/${v.slug}/`}
                >
                  {getFormat(v.source).label} to {getFormat(v.target).label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

interface ResultPanelProps {
  result: ResultState;
  onCopy: () => void;
}

function ResultPanel({ result, onCopy }: ResultPanelProps) {
  return (
    <section className="mb-6">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-medium text-slate-700">Translated output</h2>
        <button
          type="button"
          className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          onClick={onCopy}
        >
          Copy
        </button>
      </div>
      <pre className="overflow-x-auto rounded-md border border-slate-300 bg-slate-50 p-3 font-mono text-sm text-slate-900">
        {result.output}
      </pre>
      {result.notes.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm text-amber-800">
          {result.notes.map((n) => (
            <li key={n.code + n.construct}>{n.message}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

interface ErrorPanelProps {
  error: ErrorState;
}

function ErrorPanel({ error }: ErrorPanelProps) {
  return (
    <section className="mb-6 rounded-md border border-rose-300 bg-rose-50 p-4 text-rose-900">
      <p className="font-medium">{error.error}</p>
      {error.reasons.length > 1 ? (
        <ul className="mt-2 list-disc pl-5 text-sm">
          {error.reasons.slice(1).map((r) => (
            <li key={r.code + r.construct}>{r.message}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}