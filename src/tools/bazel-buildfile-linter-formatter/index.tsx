import { useMemo, useState, type JSX } from "react";
import EditorPane, { MAX_BYTES } from "./EditorPane";
import ResultsPane from "./ResultsPane";
import { lint } from "./linter";
import { format } from "./formatter";
import type { FileKind, FormatStyle, LintResult } from "./types";

export interface BazelBuildfileLinterFormatterProps {
  initialInput?: string;
}

export default function BazelBuildfileLinterFormatter(
  _props: BazelBuildfileLinterFormatterProps,
): JSX.Element {
  const [input, setInput] = useState<string>("");
  const [fileKind, setFileKind] = useState<FileKind>("build");
  const [style, setStyle] = useState<FormatStyle>("canonical");
  const [formatted, setFormatted] = useState<string>("");
  const [changed, setChanged] = useState<boolean>(false);
  const [copied, setCopied] = useState<"none" | "diagnostics" | "formatted">("none");

  const truncated = useMemo(() => {
    try {
      return new Blob([input]).size > MAX_BYTES;
    } catch {
      return input.length > MAX_BYTES;
    }
  }, [input]);

  const capped = useMemo(() => {
    if (!truncated) return input;
    return input.slice(0, MAX_BYTES);
  }, [input, truncated]);

  const result: LintResult = useMemo(
    () => lint(capped, { fileKind }),
    [capped, fileKind],
  );

  const handleFormat = (): void => {
    const r = format(capped, { style });
    setFormatted(r.output);
    setChanged(r.changed);
  };

  const handleCopyDiagnostics = (): void => {
    const json = JSON.stringify(result.diagnostics, null, 2);
    void copyText(json);
    setCopied("diagnostics");
  };

  const handleCopyFormatted = (): void => {
    void copyText(formatted);
    setCopied("formatted");
  };

  return (
    <section className="mx-auto flex max-w-6xl flex-col gap-6 p-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-slate-900">
          Bazel BUILD File Linter &amp; Formatter
        </h1>
        <p className="text-sm text-slate-600">
          Paste a Bazel BUILD, WORKSPACE, or .bzl file to lint common style issues
          and reformat calls. Everything runs locally in your browser.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <EditorPane
            value={input}
            onChange={setInput}
            fileKind={fileKind}
            onFileKindChange={setFileKind}
            truncated={truncated}
          />

          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="bzl-style" className="text-sm font-medium text-slate-700">
              Format style
            </label>
            <select
              id="bzl-style"
              aria-label="Format style"
              className="rounded border border-slate-300 bg-white px-2 py-1 text-sm"
              value={style}
              onChange={(e) => setStyle(e.target.value as FormatStyle)}
            >
              <option value="canonical">Canonical</option>
              <option value="compact">Compact</option>
            </select>

            <button
              type="button"
              onClick={handleFormat}
              className="rounded bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Format
            </button>

            <button
              type="button"
              onClick={() => {
                setInput("");
                setFormatted("");
                setChanged(false);
                setCopied("none");
              }}
              className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
            >
              Clear
            </button>
          </div>
        </div>

        <ResultsPane
          result={result}
          formatted={formatted}
          changed={changed}
          onCopyDiagnostics={handleCopyDiagnostics}
          onCopyFormatted={handleCopyFormatted}
          copied={copied}
        />
      </div>
    </section>
  );
}

async function copyText(text: string): Promise<void> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }
  } catch {
    // clipboard permission denied — silently ignore; caller shows intent state
  }
}