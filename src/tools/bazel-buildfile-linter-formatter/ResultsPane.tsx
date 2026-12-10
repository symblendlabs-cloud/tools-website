import type { Diagnostic, LintResult, Severity } from "./types";

export interface ResultsPaneProps {
  result: LintResult;
  formatted: string;
  changed: boolean;
  onCopyDiagnostics: () => void;
  onCopyFormatted: () => void;
  copied: "none" | "diagnostics" | "formatted";
}

const severityStyles: Record<Severity, string> = {
  error: "bg-red-100 text-red-800 border-red-300",
  warning: "bg-amber-100 text-amber-800 border-amber-300",
  info: "bg-slate-100 text-slate-700 border-slate-300",
};

export default function ResultsPane({
  result,
  formatted,
  changed,
  onCopyDiagnostics,
  onCopyFormatted,
  copied,
}: ResultsPaneProps) {
  const { diagnostics, counts } = result;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 text-sm">
        <span className="rounded border border-red-300 bg-red-50 px-2 py-1">
          Errors: <strong data-testid="count-error">{counts.error}</strong>
        </span>
        <span className="rounded border border-amber-300 bg-amber-50 px-2 py-1">
          Warnings: <strong data-testid="count-warning">{counts.warning}</strong>
        </span>
        <span className="rounded border border-slate-300 bg-slate-50 px-2 py-1">
          Infos: <strong data-testid="count-info">{counts.info}</strong>
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onCopyDiagnostics}
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
        >
          Copy diagnostics JSON
        </button>
        <button
          type="button"
          onClick={onCopyFormatted}
          disabled={!changed}
          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
        >
          Copy formatted output
        </button>
        <span aria-live="polite" className="text-xs text-emerald-700">
          {copied === "diagnostics" ? "Diagnostics copied." : null}
          {copied === "formatted" ? "Formatted output copied." : null}
        </span>
      </div>

      {diagnostics.length === 0 ? (
        <p className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          No diagnostics — looks clean.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {diagnostics.map((d: Diagnostic, i) => (
            <li
              key={`${d.ruleId}-${d.line}-${d.col}-${i}`}
              className={`rounded border px-3 py-2 text-sm ${severityStyles[d.severity]}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs">
                  L{d.line}:C{d.col}
                </span>
                <span className="font-mono text-xs">{d.ruleId}</span>
                <span className="text-xs uppercase">{d.severity}</span>
              </div>
              <div className="mt-1">{d.message}</div>
              {d.suggestion ? (
                <div className="mt-0.5 text-xs opacity-80">{d.suggestion}</div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <div>
        <label
          htmlFor="bzl-formatted-output"
          className="mb-1 block text-sm font-medium text-slate-700"
        >
          Formatted output
        </label>
        <textarea
          id="bzl-formatted-output"
          data-testid="formatted-output"
          readOnly
          spellCheck={false}
          className="h-60 w-full resize-y rounded border border-slate-300 bg-slate-50 p-3 font-mono text-sm leading-6"
          value={formatted}
        />
      </div>
    </div>
  );
}