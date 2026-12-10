import { useCallback, useMemo, useState } from "react";
import { parseSchema } from "./parser";
import { validateSchema, hasErrors } from "./validators";
import { generateJsonSchema, generateJsonSample } from "./generators";
import type { Diagnostic } from "./types";

const EXAMPLE = [
  "namespace MyGame.Sample;",
  "",
  "enum Color : byte { Red = 0, Green, Blue }",
  "",
  "struct Vec3 { x: float; y: float; z: float; }",
  "",
  "table Weapon {",
  "  name: string (required);",
  "  damage: short = 0;",
  "}",
  "",
  "table Monster {",
  "  pos: Vec3;",
  "  mana: short = 150;",
  "  hp: short = 100;",
  "  name: string (required);",
  "  color: Color = Blue;",
  "  weapon: Weapon;",
  "}",
  "",
  "root_type Monster;",
].join("\n");

type Tab = "schema" | "sample";

function severityLabel(severity: Diagnostic["severity"]): string {
  return severity === "error" ? "Error" : "Warning";
}

function DiagnosticList({ diagnostics }: { diagnostics: Diagnostic[] }) {
  if (diagnostics.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        No diagnostics.
      </p>
    );
  }
  return (
    <ul className="space-y-2" role="status" aria-live="polite">
      {diagnostics.map((d, i) => (
        <li
          key={`${d.code}-${d.line ?? 0}-${d.column ?? 0}-${i}`}
          className="rounded-md border border-border bg-surface p-3 text-sm"
        >
          <span
            className={
              d.severity === "error"
                ? "font-semibold text-red-600"
                : "font-semibold text-amber-600"
            }
          >
            {severityLabel(d.severity)}
          </span>
          <span className="ml-2 text-subtle-foreground">{d.code}</span>
          {d.line !== undefined ? (
            <span className="ml-2 text-subtle-foreground">
              line {d.line}
              {d.column !== undefined ? `:${d.column}` : ""}
            </span>
          ) : null}
          <p className="mt-1 text-foreground">{d.message}</p>
        </li>
      ))}
    </ul>
  );
}

export default function FlatbuffersSchemaToJson() {
  const [input, setInput] = useState("");
  const [generated, setGenerated] = useState(false);
  const [tab, setTab] = useState<Tab>("schema");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">(
    "idle",
  );

  const result = useMemo(() => {
    if (!generated) return null;
    const { schema, diagnostics } = parseSchema(input);
    const allDiagnostics = validateSchema(schema, diagnostics);
    if (hasErrors(allDiagnostics)) {
      return { diagnostics: allDiagnostics, schemaText: null, sampleText: null };
    }
    const jsonSchema = generateJsonSchema(schema);
    const sample = generateJsonSample(schema);
    return {
      diagnostics: allDiagnostics,
      schemaText: JSON.stringify(jsonSchema, null, 2),
      sampleText: sample === null ? "null" : JSON.stringify(sample, null, 2),
    };
  }, [generated, input]);

  const onGenerate = useCallback(() => {
    setGenerated(true);
    setCopyStatus("idle");
  }, []);

  const onClear = useCallback(() => {
    setInput("");
    setGenerated(false);
    setCopyStatus("idle");
  }, []);

  const onLoadExample = useCallback(() => {
    setInput(EXAMPLE);
    setGenerated(false);
    setCopyStatus("idle");
  }, []);

  const activeText =
    result && tab === "schema" ? result.schemaText : result?.sampleText;

  const onCopy = useCallback(() => {
    if (!activeText) return;
    const clipboard = navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== "function") {
      setCopyStatus("error");
      return;
    }
    clipboard
      .writeText(activeText)
      .then(() => setCopyStatus("copied"))
      .catch(() => setCopyStatus("error"));
  }, [activeText]);

  const onFile = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setInput(typeof reader.result === "string" ? reader.result : "");
      setGenerated(false);
      setCopyStatus("idle");
    };
    reader.readAsText(file);
  }, []);

  const blocked = result !== null && result.schemaText === null;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <label
          htmlFor="fbs-input"
          className="block text-sm font-medium text-foreground"
        >
          FlatBuffers schema (.fbs)
        </label>
        <p className="text-sm text-muted-foreground">
          Paste a schema or drop a .fbs file. Parsing and generation run
          entirely in your browser. Nothing is uploaded.
        </p>
        <textarea
          id="fbs-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={14}
          spellCheck={false}
          className="w-full rounded-lg border border-border bg-surface p-3 font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          placeholder={'namespace MyGame;\ntable Monster { hp: short; name: string; }'}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".fbs,text/plain"
          onChange={onFile}
          aria-label="Load .fbs file"
          className="text-sm text-muted-foreground"
        />
        <button
          type="button"
          onClick={onGenerate}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-hover"
        >
          Generate
        </button>
        <button
          type="button"
          onClick={onLoadExample}
          className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-surface-muted"
        >
          Load example
        </button>
        <button
          type="button"
          onClick={onClear}
          className="rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-surface-muted"
        >
          Clear
        </button>
      </div>

      {result ? (
        <div className="space-y-4">
          <section aria-labelledby="diagnostics-heading" className="space-y-2">
            <h2
              id="diagnostics-heading"
              className="text-sm font-semibold text-foreground"
            >
              Diagnostics
            </h2>
            <DiagnosticList diagnostics={result.diagnostics} />
          </section>

          {blocked ? (
            <p className="text-sm text-muted-foreground" role="status">
              Fix the errors above to generate output.
            </p>
          ) : (
            <section aria-labelledby="output-heading" className="space-y-3">
              <h2
                id="output-heading"
                className="text-sm font-semibold text-foreground"
              >
                Output
              </h2>
              <div role="tablist" className="flex gap-2">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "schema"}
                  onClick={() => setTab("schema")}
                  className={
                    tab === "schema"
                      ? "rounded-md bg-surface-muted px-3 py-1.5 text-sm font-medium text-foreground"
                      : "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-surface-muted"
                  }
                >
                  JSON Schema
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "sample"}
                  onClick={() => setTab("sample")}
                  className={
                    tab === "sample"
                      ? "rounded-md bg-surface-muted px-3 py-1.5 text-sm font-medium text-foreground"
                      : "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-surface-muted"
                  }
                >
                  JSON sample
                </button>
                <button
                  type="button"
                  onClick={onCopy}
                  className="ml-auto rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-foreground hover:bg-surface-muted"
                >
                  Copy
                </button>
              </div>

              {copyStatus === "copied" ? (
                <p className="text-sm text-green-600" role="status">
                  Copied to clipboard.
                </p>
              ) : null}
              {copyStatus === "error" ? (
                <p className="text-sm text-red-600" role="status">
                  Copy failed. Select the text and copy manually.
                </p>
              ) : null}

              <pre className="max-h-[28rem] overflow-auto rounded-lg border border-border bg-surface p-4 text-xs text-foreground">
                <code>{activeText}</code>
              </pre>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}