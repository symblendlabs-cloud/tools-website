// src/tools/nats-subject-permission-tester/index.tsx

import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from "react";

import {
  MIME,
  buildMatrixCsv,
  buildMatrixJson,
  buildProbeJson,
  buildProbeText,
  downloadBlob,
} from "./exporters";
import { evaluateBatch, prepareCandidates, probeSet } from "./matcher";
import { DECISION_LABELS, SAMPLE_CANDIDATES, SAMPLE_PERMISSIONS } from "./schema";
import {
  exceedsSoftLimit,
  parsePatternList,
  splitLines,
} from "./subjects";
import type {
  CandidateResult,
  Decision,
  ParseError,
  PermissionSet,
  ProbeResult,
} from "./types";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

const BUTTON_PRIMARY = `rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const BUTTON_SECONDARY = `rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const DECISION_BADGE: Record<Decision, string> = {
  allow: "inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800",
  deny: "inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800",
  none: "inline-flex items-center rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-foreground-muted",
};

interface RawSections {
  publish: string;
  publishDeny: string;
  subscribe: string;
  subscribeDeny: string;
  errors: ParseError[];
}

const SECTION_KEYS: Record<keyof Omit<RawSections, "errors">, true> = {
  publish: true,
  publishDeny: true,
  subscribe: true,
  subscribeDeny: true,
};

function isSectionKey(k: string): k is keyof typeof SECTION_KEYS {
  return Object.prototype.hasOwnProperty.call(SECTION_KEYS, k);
}

/**
 * Parse the permission textarea. Each section begins with a `<name>:` header
 * line; content lines are appended to that section. Unknown headers and
 * pre-header content are reported as errors.
 */
function parseSections(raw: string): RawSections {
  const { lines } = splitLines(raw);
  const acc: Record<keyof Omit<RawSections, "errors">, string[]> = {
    publish: [],
    publishDeny: [],
    subscribe: [],
    subscribeDeny: [],
  };
  const errors: ParseError[] = [];
  let current: keyof typeof acc | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line.endsWith(":") && !line.includes(" ")) {
      const key = line.slice(0, -1);
      if (isSectionKey(key)) {
        current = key;
        continue;
      }
      errors.push({ line: i + 1, raw: line, reason: "unknown section" });
      current = null;
      continue;
    }
    if (!current) {
      errors.push({ line: i + 1, raw: line, reason: "content before any section" });
      continue;
    }
    acc[current].push(line);
  }
  return {
    publish: acc.publish.join("\n"),
    publishDeny: acc.publishDeny.join("\n"),
    subscribe: acc.subscribe.join("\n"),
    subscribeDeny: acc.subscribeDeny.join("\n"),
    errors,
  };
}

export default function NatsSubjectPermissionTester(): ReactElement {
  const permId = useId();
  const candId = useId();
  const fileInputId = useId();
  const resultsHeadingId = useId();

  const [permissions, setPermissions] = useState("");
  const [candidates, setCandidates] = useState("");
  const [dragging, setDragging] = useState(false);
  const [results, setResults] = useState<readonly CandidateResult[] | null>(null);
  const [errors, setErrors] = useState<readonly ParseError[]>([]);
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounter = useRef(0);

  const candidatesForProbe = useMemo(() => {
    const { lines } = splitLines(candidates);
    return prepareCandidates(lines);
  }, [candidates]);

  const clearOutputs = useCallback(() => {
    setResults(null);
    setErrors([]);
    setWarnings([]);
    setProbe(null);
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      const text = await file.text();
      setPermissions(text);
      clearOutputs();
    },
    [clearOutputs],
  );

  const handleFileChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) void loadFile(file);
      e.target.value = "";
    },
    [loadFile],
  );

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const handleDragEnter = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounter.current += 1;
    setDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setDragging(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragCounter.current = 0;
      setDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (file) void loadFile(file);
    },
    [loadFile],
  );

  function handleRun() {
    const sections = parseSections(permissions);
    const warn: string[] = [];

    const pa = parsePatternList(sections.publish);
    const pd = parsePatternList(sections.publishDeny);
    const sa = parsePatternList(sections.subscribe);
    const sd = parsePatternList(sections.subscribeDeny);

    const allErrors: ParseError[] = [
      ...sections.errors,
      ...pa.errors,
      ...pd.errors,
      ...sa.errors,
      ...sd.errors,
    ];

    for (const [label, list] of [
      ["publish", pa],
      ["publishDeny", pd],
      ["subscribe", sa],
      ["subscribeDeny", sd],
    ] as const) {
      if (exceedsSoftLimit(list.sourceCount)) {
        warn.push(`${label}: ${list.sourceCount} entries exceeds soft limit 2000.`);
      }
      if (list.duplicateCount > 0) {
        warn.push(`${label}: ${list.duplicateCount} duplicate pattern(s) removed.`);
      }
    }

    const set: PermissionSet = {
      publishAllow: pa.patterns,
      publishDeny: pd.patterns,
      subscribeAllow: sa.patterns,
      subscribeDeny: sd.patterns,
    };

    const { lines } = splitLines(candidates);
    const batch = evaluateBatch(lines, set);

    for (const err of batch.errors) {
      allErrors.push({ line: err.line, raw: err.raw, reason: `candidate: ${err.reason}` });
    }

    setErrors(allErrors);
    setWarnings(warn);
    setResults(batch.results);
    setProbe(null);
  }

  function handleProbe() {
    if (results === null) return;
    const sections = parseSections(permissions);
    const set: PermissionSet = {
      publishAllow: parsePatternList(sections.publish).patterns,
      publishDeny: parsePatternList(sections.publishDeny).patterns,
      subscribeAllow: parsePatternList(sections.subscribe).patterns,
      subscribeDeny: parsePatternList(sections.subscribeDeny).patterns,
    };
    setProbe(probeSet(set, candidatesForProbe));
  }

  function handleClear() {
    setPermissions("");
    setCandidates("");
    setResults(null);
    setErrors([]);
    setWarnings([]);
    setProbe(null);
  }

  function handleLoadSample() {
    setPermissions(SAMPLE_PERMISSIONS);
    setCandidates(SAMPLE_CANDIDATES);
    setResults(null);
    setErrors([]);
    setWarnings([]);
    setProbe(null);
  }

  function handleExportCsv() {
    if (!results) return;
    downloadBlob(
      "nats-subject-permissions.csv",
      MIME.csv,
      buildMatrixCsv(results),
    );
  }

  function handleExportJson() {
    if (!results) return;
    downloadBlob(
      "nats-subject-permissions.json",
      MIME.json,
      buildMatrixJson(results),
    );
  }

  function handleExportProbe() {
    if (!probe) return;
    downloadBlob(
      "nats-subject-probe.json",
      MIME.json,
      buildProbeJson(probe),
    );
  }

  async function handleCopyProbe() {
    if (!probe) return;
    const text = buildProbeText(probe);
    if (!text) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      setCopied(false);
    }
  }

  const hasResults = results !== null;

  return (
    <section className="mx-auto w-full max-w-4xl space-y-8 px-4 py-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-foreground">
          NATS Subject Permission Tester
        </h1>
        <p className="text-sm text-foreground-muted">
          Paste a NATS user&apos;s publish/subscribe allow and deny subject
          patterns, then list candidate subjects. Everything runs in your
          browser; nothing is uploaded.
        </p>
      </header>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={permId} className="text-sm font-medium text-foreground">
            Permission set
          </label>
          <div className="flex gap-2">
            <button type="button" className={BUTTON_SECONDARY} onClick={handleLoadSample}>
              Load sample
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => fileInputRef.current?.click()}
            >
              Load .txt file
            </button>
            <input
              id={fileInputId}
              ref={fileInputRef}
              type="file"
              accept=".txt,text/plain"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>
        </div>
        <div
          onDragOver={handleDragOver}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-md border ${dragging ? "border-primary bg-surface-muted" : "border-border bg-surface"}`}
        >
          <textarea
            id={permId}
            value={permissions}
            onChange={(e) => {
              setPermissions(e.target.value);
              clearOutputs();
            }}
            rows={14}
            spellCheck={false}
            placeholder={"publish:\norders.*\n\nsubscribe:\norders.*\n\nevents.>"}
            className="w-full resize-y rounded-md bg-transparent p-3 font-mono text-sm text-foreground placeholder:text-foreground-muted focus:outline-none"
          />
        </div>
        <p className="text-xs text-foreground-muted">
          Sections: <code>publish:</code>, <code>subscribe:</code>,{" "}
          <code>publishDeny:</code>, <code>subscribeDeny:</code>. Lines starting
          with <code>#</code> and blank lines are ignored. You can also drop a
          .txt file onto the box.
        </p>
      </div>

      <div className="space-y-3">
        <label htmlFor={candId} className="text-sm font-medium text-foreground">
          Candidate subjects (one per line)
        </label>
        <textarea
          id={candId}
          value={candidates}
          onChange={(e) => {
            setCandidates(e.target.value);
            setProbe(null);
          }}
          rows={8}
          spellCheck={false}
          placeholder={"orders.create\norders.delete\nevents.created"}
          className="w-full resize-y rounded-md border border-border bg-surface p-3 font-mono text-sm text-foreground placeholder:text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BUTTON_PRIMARY}
          onClick={handleRun}
          disabled={permissions.trim().length === 0 && candidates.trim().length === 0}
        >
          Evaluate
        </button>
        <button type="button" className={BUTTON_SECONDARY} onClick={handleClear}>
          Clear
        </button>
        <button
          type="button"
          className={BUTTON_SECONDARY}
          onClick={handleProbe}
          disabled={!hasResults}
        >
          Probe patterns
        </button>
      </div>

      {warnings.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-border bg-surface-muted p-3 text-xs text-foreground">
          {warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      ) : null}

      {errors.length > 0 ? (
        <div
          role="alert"
          aria-live="polite"
          className="space-y-1 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-800"
        >
          <p className="font-medium">
            {errors.length} problem{errors.length === 1 ? "" : "s"} found
          </p>
          <ul className="space-y-0.5">
            {errors.slice(0, 20).map((e, i) => (
              <li key={i}>
                line {e.line}: {e.reason}
                {e.raw ? ` \u2014 ${e.raw}` : ""}
              </li>
            ))}
            {errors.length > 20 ? <li>...and {errors.length - 20} more</li> : null}
          </ul>
        </div>
      ) : null}

      {hasResults ? (
        <div className="space-y-3">
          <h2 id={resultsHeadingId} className="text-lg font-semibold text-foreground">
            Results ({results.length})
          </h2>
          {results.length === 0 ? (
            <p className="text-sm text-foreground-muted">No candidates evaluated.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="min-w-full divide-y divide-border text-sm">
                <thead className="bg-surface-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                      Subject
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                      Publish
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium text-foreground">
                      Subscribe
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {results.map((r) => (
                    <tr key={r.subject}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-foreground">
                        {r.subject}
                      </td>
                      <td className="px-3 py-2">
                        <span className={DECISION_BADGE[r.pub]}>
                          {DECISION_LABELS[r.pub]}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className={DECISION_BADGE[r.sub]}>
                          {DECISION_LABELS[r.sub]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON_SECONDARY} onClick={handleExportCsv}>
              Export CSV
            </button>
            <button type="button" className={BUTTON_SECONDARY} onClick={handleExportJson}>
              Export JSON
            </button>
          </div>
        </div>
      ) : null}

      {probe ? (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">Probe patterns</h2>
          <ProbeSection title="publish allow" list={probe.pubAllow} />
          <ProbeSection title="publish deny" list={probe.pubDeny} />
          <ProbeSection title="subscribe allow" list={probe.subAllow} />
          <ProbeSection title="subscribe deny" list={probe.subDeny} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON_SECONDARY} onClick={handleExportProbe}>
              Export probe JSON
            </button>
            <button type="button" className={BUTTON_SECONDARY} onClick={() => void handleCopyProbe()}>
              {copied ? "Copied" : "Copy probe text"}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

interface ProbeSectionProps {
  readonly title: string;
  readonly list: ProbeResult["pubAllow"];
}

function ProbeSection({ title, list }: ProbeSectionProps): ReactElement | null {
  if (list.length === 0) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <ul className="space-y-1 font-mono text-xs text-foreground">
        {list.map((p) => (
          <li key={p.pattern} className="rounded border border-border bg-surface p-2">
            <span className="font-medium">{p.pattern}</span>
            {p.truncated ? " (truncated)" : ""}
            <ul className="mt-1 space-y-0.5">
              {p.matched.length === 0 ? (
                <li className="text-foreground-muted">(no matches)</li>
              ) : (
                p.matched.map((m) => <li key={m}>{m}</li>)
              )}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}