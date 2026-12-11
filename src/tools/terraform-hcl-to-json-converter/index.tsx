import { useCallback, useMemo, useState } from "react";
import { parse } from "./parser";
import { hasErrors, validateBlocks } from "./validators";
import { toJsonText } from "./to-json";
import type { Diagnostic } from "./types";

const EXAMPLE = [
  'terraform {',
  '  required_version = ">= 1.5.0"',
  '}',
  '',
  'variable "region" {',
  '  type    = string',
  '  default = "us-east-1"',
  '}',
  '',
  'locals {',
  '  name = "${var.region}-web"',
  '  tags = {',
  '    env  = "prod"',
  '    team = "platform"',
  '  }',
  '}',
  '',
  'resource "aws_instance" "web" {',
  '  ami           = "ami-123456"',
  '  instance_type = "t3.micro"',
  '',
  '  tags = local.tags',
  '}',
  '',
  'output "instance_id" {',
  '  value = aws_instance.web.id',
  '}',
].join("\n");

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

export default function TerraformHclToJsonConverter() {
  const [input, setInput] = useState("");
  const [generated, setGenerated] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">(
    "idle",
  );

  const result = useMemo(() => {
    if (!generated) return null;
    if (input.trim().length === 0) {
      return { diagnostics: [] as Diagnostic[], jsonText: null };
    }
    const parsed = parse(input);
    const diagnostics = validateBlocks(parsed.blocks, parsed.diagnostics);
    if (hasErrors(diagnostics)) {
      return { diagnostics, jsonText: null };
    }
    return { diagnostics, jsonText: toJsonText(parsed.blocks) };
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

  const onCopy = useCallback(() => {
    if (!result || !result.jsonText) return;
    const clipboard = navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== "function") {
      setCopyStatus("error");
      return;
    }
    clipboard
      .writeText(result.jsonText)
      .then(() => setCopyStatus("copied"))
      .catch(() => setCopyStatus("error"));
  }, [result]);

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

  const blocked = result !== null && result.jsonText === null;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <label
          htmlFor="hcl-input"
          className="block text-sm font-medium text-foreground"
        >
          Terraform HCL (.tf)
        </label>
        <p className="text-sm text-muted-foreground">
          Paste Terraform HCL or drop a .tf file. Parsing and JSON generation run
          entirely in your browser. Nothing is uploaded.
        </p>
        <textarea
          id="hcl-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={14}
          spellCheck={false}
          className="w-full rounded-lg border border-border bg-surface p-3 font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          placeholder={'resource "aws_instance" "web" {\n  ami = "ami-123"\n}'}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept=".tf,.hcl,text/plain"
          onChange={onFile}
          aria-label="Load .tf file"
          className="text-sm text-muted-foreground"
        />
        <button
          type="button"
          onClick={onGenerate}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-hover"
        >
          Generate JSON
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
              {input.trim().length === 0
                ? "Enter HCL to generate JSON."
                : "Fix the errors above to generate JSON."}
            </p>
          ) : (
            <section aria-labelledby="output-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2
                  id="output-heading"
                  className="text-sm font-semibold text-foreground"
                >
                  JSON output
                </h2>
                <button
                  type="button"
                  onClick={onCopy}
                  className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-foreground hover:bg-surface-muted"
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
                <code>{result.jsonText}</code>
              </pre>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}