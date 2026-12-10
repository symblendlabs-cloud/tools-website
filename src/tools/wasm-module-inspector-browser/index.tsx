// src/tools/wasm-module-inspector-browser/index.tsx
// UI for the WASM Module Inspector. Browser-only, no network, no execution.

import { useCallback, useId, useMemo, useRef, useState } from "react";
import {
  diagnosticCounts,
  inspectWasm,
  sectionToRow,
  type SectionRow,
} from "./inspector";
import { reportToJson } from "./export";
import { MAX_FILE_BYTES, type Diagnostic, type InspectorReport } from "./types";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

const BUTTON_PRIMARY = `rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const BUTTON_SECONDARY = `rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

function formatOffset(n: number): string {
  return `0x${n.toString(16).padStart(8, "0")}`;
}

function severityClass(severity: Diagnostic["severity"]): string {
  switch (severity) {
    case "error":
      return "text-danger";
    case "warning":
      return "text-warning";
    default:
      return "text-muted-foreground";
  }
}

// ---------------------------------------------------------------------------
// Subcomponents
// ---------------------------------------------------------------------------

function DiagnosticsList({ items }: { items: Diagnostic[] }) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No diagnostics. Module structure looks clean.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {items.map((d, i) => (
        <li
          key={`${d.code}-${i}`}
          className="rounded-md border border-border bg-surface p-3 text-sm"
        >
          <div className="flex flex-wrap items-baseline gap-2">
            <span className={`font-semibold uppercase ${severityClass(d.severity)}`}>
              {d.severity}
            </span>
            <code className="rounded bg-surface-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {d.code}
            </code>
            {d.offset !== null ? (
              <span className="text-xs text-subtle-foreground">
                @ {formatOffset(d.offset)}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-foreground">{d.message}</p>
        </li>
      ))}
    </ul>
  );
}

function SectionDetail({ row }: { row: SectionRow }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Index</dt>
          <dd className="font-mono text-foreground">{row.index}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Section id</dt>
          <dd className="font-mono text-foreground">{row.id}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Name</dt>
          <dd className="font-mono text-foreground">{row.name}</dd>
        </div>
        {row.customName !== null ? (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Custom name</dt>
            <dd className="font-mono break-all text-foreground">
              {row.customName}
            </dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Byte range</dt>
          <dd className="font-mono text-foreground">
            {formatOffset(row.start)} \u2013 {formatOffset(row.end)}
          </dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Payload</dt>
          <dd className="font-mono text-foreground">
            {formatBytes(row.payloadSize)} / declared {formatBytes(row.declaredSize)}
          </dd>
        </div>
      </dl>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-subtle-foreground">
          Summary
        </p>
        <dl className="mt-2 space-y-1 text-sm">
          {row.summaryEntries.length === 0 ? (
            <div className="text-muted-foreground">\u2014</div>
          ) : (
            row.summaryEntries.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-mono break-all text-foreground">{v}</dd>
              </div>
            ))
          )}
        </dl>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function WasmModuleInspectorBrowser() {
  const fileInputId = useId();
  const dropZoneId = useId();
  const statusId = useId();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [report, setReport] = useState<InspectorReport | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState<boolean>(false);
  const [copyState, setCopyState] = useState<"idle" | "ok" | "err">("idle");
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo<SectionRow[]>(
    () => (report ? report.sections.map(sectionToRow) : []),
    [report],
  );

  const selectedRow = useMemo<SectionRow | null>(
    () => (rows.length > 0 ? rows[Math.min(selectedIndex, rows.length - 1)] ?? null : null),
    [rows, selectedIndex],
  );

  const counts = useMemo(
    () => (report ? diagnosticCounts(report.diagnostics) : { error: 0, warning: 0, info: 0 }),
    [report],
  );

  const handleFiles = useCallback(async (files: FileList | null) => {
    setError(null);
    setCopyState("idle");
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError(
        `${file.name} is ${formatBytes(file.size)}, over the ${formatBytes(MAX_FILE_BYTES)} limit.`,
      );
      setReport(null);
      setFileName(null);
      return;
    }
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const next = inspectWasm(buf, { originalByteLength: file.size });
      setReport(next);
      setSelectedIndex(0);
      setFileName(file.name);
    } catch {
      setError("Could not read the file. Try again.");
      setReport(null);
      setFileName(null);
    }
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);
      void handleFiles(e.dataTransfer?.files ?? null);
    },
    [handleFiles],
  );

  const onDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(true);
  }, []);

  const onDragLeave = useCallback(() => setDragging(false), []);

  const onInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      void handleFiles(e.target.files);
    },
    [handleFiles],
  );

  const onCopy = useCallback(async () => {
    if (!report) return;
    try {
      const text = reportToJson(report);
      await navigator.clipboard.writeText(text);
      setCopyState("ok");
    } catch {
      setCopyState("err");
    }
  }, [report]);

  const onDownload = useCallback(() => {
    if (!report) return;
    const text = reportToJson(report);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const base = fileName?.replace(/\.wasm$/i, "") ?? "wasm-module";
    a.href = url;
    a.download = `${base}.inspection.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [report, fileName]);

  const onReset = useCallback(() => {
    setReport(null);
    setFileName(null);
    setError(null);
    setCopyState("idle");
    setSelectedIndex(0);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const hasSections = rows.length > 0;

  return (
    <div className="rounded-lg border border-border bg-surface">
      <div
        id={dropZoneId}
        role="region"
        aria-label="WASM file drop zone"
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        className={`m-4 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
          dragging
            ? "border-primary bg-surface-muted"
            : "border-border bg-surface"
        }`}
      >
        <p className="text-sm font-medium text-foreground">
          Drop a .wasm file here
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          or
        </p>
        <label
          htmlFor={fileInputId}
          className={`mt-2 inline-block ${BUTTON_SECONDARY}`}
        >
          Choose file
        </label>
        <input
          id={fileInputId}
          ref={fileInputRef}
          type="file"
          accept=".wasm,application/wasm"
          className="sr-only"
          onChange={onInputChange}
        />
        <p className="mt-2 text-xs text-subtle-foreground">
          Max {formatBytes(MAX_FILE_BYTES)}. Nothing is uploaded.
        </p>
      </div>

      <div
        id={statusId}
        role="status"
        aria-live="polite"
        className="border-t border-border px-4 py-3 text-sm"
      >
        {error ? (
          <p className="text-danger">{error}</p>
        ) : report ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-medium text-foreground">
              {fileName ?? "module"}
            </span>
            <span className="text-muted-foreground">
              {formatBytes(report.header.byteLength)} \u00b7 version{" "}
              {report.header.version ?? "\u2014"}
            </span>
            <span className={report.ok ? "text-success" : "text-danger"}>
              {report.ok ? "clean" : "errors"}
            </span>
            <span className="text-muted-foreground">
              {counts.error} err \u00b7 {counts.warning} warn \u00b7 {counts.info} info
            </span>
          </div>
        ) : (
          <p className="text-muted-foreground">
            No file loaded. The report appears here after you pick a module.
          </p>
        )}
      </div>

      {report ? (
        <>
          <div className="border-t border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">
                Sections
              </h2>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onCopy}
                  disabled={!report}
                  className={BUTTON_SECONDARY}
                >
                  {copyState === "ok"
                    ? "Copied"
                    : copyState === "err"
                      ? "Copy failed"
                      : "Copy JSON"}
                </button>
                <button
                  type="button"
                  onClick={onDownload}
                  disabled={!report}
                  className={BUTTON_SECONDARY}
                >
                  Download JSON
                </button>
                <button
                  type="button"
                  onClick={onReset}
                  className={BUTTON_SECONDARY}
                >
                  Reset
                </button>
              </div>
            </div>

            {hasSections ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <caption className="sr-only">
                    WASM sections in file order
                  </caption>
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-subtle-foreground">
                      <th scope="col" className="py-2 pr-3">#</th>
                      <th scope="col" className="py-2 pr-3">Name</th>
                      <th scope="col" className="py-2 pr-3">Id</th>
                      <th scope="col" className="py-2 pr-3">Start</th>
                      <th scope="col" className="py-2 pr-3">Payload</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const selected = selectedRow?.index === row.index;
                      return (
                        <tr
                          key={row.index}
                          className={`border-b border-border last:border-b-0 ${
                            selected ? "bg-surface-muted" : ""
                          }`}
                        >
                          <td className="py-2 pr-3 align-top">
                            <button
                              type="button"
                              onClick={() => setSelectedIndex(row.index)}
                              aria-pressed={selected}
                              className={`text-left ${FOCUS_RING}`}
                            >
                              {row.index}
                            </button>
                          </td>
                          <td className="py-2 pr-3 align-top">
                            <button
                              type="button"
                              onClick={() => setSelectedIndex(row.index)}
                              className={`text-left font-mono ${FOCUS_RING}`}
                            >
                              {row.name}
                              {row.customName ? ` (${row.customName})` : ""}
                            </button>
                          </td>
                          <td className="py-2 pr-3 align-top font-mono">
                            {row.id}
                          </td>
                          <td className="py-2 pr-3 align-top font-mono text-xs">
                            {formatOffset(row.start)}
                          </td>
                          <td className="py-2 pr-3 align-top font-mono text-xs">
                            {formatBytes(row.payloadSize)}
                            {row.overrun ? (
                              <span className="ml-1 text-danger">overrun</span>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                This module declares no sections. It contains only the WASM
                header.
              </p>
            )}
          </div>

          {selectedRow ? (
            <div className="border-t border-border p-4">
              <h2 className="text-base font-semibold text-foreground">
                Section detail \u2014 {selectedRow.name}
              </h2>
              <div className="mt-3">
                <SectionDetail row={selectedRow} />
              </div>
            </div>
          ) : null}

          <div className="border-t border-border p-4">
            <h2 className="text-base font-semibold text-foreground">
              Diagnostics
            </h2>
            <div className="mt-3">
              <DiagnosticsList items={report.diagnostics} />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}