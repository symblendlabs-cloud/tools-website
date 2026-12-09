// src/tools/azure-rbac-role-permission-matrix/index.tsx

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

import { computeMatrix, probePermission } from "./matrix";
import { RoleParseError, parseJsonText, parseRoleDefinition } from "./parse";
import { LIMITS, SOURCE_LABELS } from "./schema";
import {
  MIME,
  buildMatrixCsv,
  buildMatrixJson,
  buildProbeJson,
  downloadBlob,
} from "./exporters";
import type {
  MatrixResult,
  ProbeResult,
  RoleDefinition,
} from "./types";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

const BUTTON_PRIMARY = `rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const BUTTON_SECONDARY = `rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const SAMPLE_ROLE = `{
  "Name": "Sample Compute Operator",
  "Id": "00000000-0000-0000-0000-000000000000",
  "IsCustom": true,
  "Description": "Read compute, deny secrets.",
  "Actions": [
    "Microsoft.Compute/*",
    "Microsoft.Resources/subscriptions/resourceGroups/read"
  ],
  "NotActions": [
    "Microsoft.Compute/disks/delete"
  ],
  "DataActions": [
    "Microsoft.Storage/storageAccounts/blobServices/containers/blobs/read"
  ],
  "NotDataActions": [],
  "AssignableScopes": ["/subscriptions/00000000-0000-0000-0000-000000000000"]
}`;

interface ProbeState {
  input: string;
  result: ProbeResult | null;
}

export default function AzureRbacRolePermissionMatrix(): ReactElement {
  const inputId = useId();
  const probeId = useId();
  const fileInputId = useId();

  const [text, setText] = useState("");
  const [role, setRole] = useState<RoleDefinition | null>(null);
  const [matrix, setMatrix] = useState<MatrixResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [probe, setProbe] = useState<ProbeState>({ input: "", result: null });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounter = useRef(0);

  // -------------------------------------------------------------------------
  // Parsing pipeline
  // -------------------------------------------------------------------------

  const runParse = useCallback((raw: string) => {
    setError(null);
    setRole(null);
    setMatrix(null);
    setProbe({ input: "", result: null });

    if (raw.trim().length === 0) return;

    try {
      const json = parseJsonText(raw);
      const parsed = parseRoleDefinition(json);
      const computed = computeMatrix(parsed);
      setRole(parsed);
      setMatrix(computed);
    } catch (err) {
      if (err instanceof RoleParseError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Parse failed.");
      }
    }
  }, []);

  const onChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const value = event.target.value;
      setText(value);
      runParse(value);
    },
    [runParse],
  );

  const acceptFile = useCallback(
    async (file: File) => {
      if (file.size > LIMITS.maxFileBytes) {
        setError(
          `File exceeds ${(LIMITS.maxFileBytes / (1024 * 1024)).toFixed(0)} MB.`,
        );
        return;
      }
      try {
        const content = await file.text();
        setText(content);
        runParse(content);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Could not read the file.",
        );
      }
    },
    [runParse],
  );

  const onFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) void acceptFile(file);
      event.target.value = "";
    },
    [acceptFile],
  );

  const onDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current += 1;
    if (event.dataTransfer?.items?.length) setDragging(true);
  }, []);

  const onDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setDragging(false);
    }
  }, []);

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragCounter.current = 0;
      setDragging(false);
      const file = event.dataTransfer?.files?.[0];
      if (file) void acceptFile(file);
    },
    [acceptFile],
  );

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  const onLoadSample = useCallback(() => {
    setText(SAMPLE_ROLE);
    runParse(SAMPLE_ROLE);
  }, [runParse]);

  const onClear = useCallback(() => {
    setText("");
    setError(null);
    setRole(null);
    setMatrix(null);
    setProbe({ input: "", result: null });
  }, []);

  const onProbeInput = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      setProbe((prev) => ({ ...prev, input: value }));
      if (!role) {
        setProbe({ input: value, result: null });
        return;
      }
      if (value.trim().length === 0) {
        setProbe({ input: value, result: null });
        return;
      }
      setProbe({ input: value, result: probePermission(role, value) });
    },
    [role],
  );

  const onExportCsv = useCallback(() => {
    if (!matrix) return;
    const blob = new Blob([buildMatrixCsv(matrix)], { type: MIME.csv });
    downloadBlob(blob, "azure-rbac-matrix.csv");
  }, [matrix]);

  const onExportJson = useCallback(() => {
    if (!matrix || !role) return;
    const blob = new Blob([buildMatrixJson(role, matrix)], {
      type: MIME.json,
    });
    downloadBlob(blob, "azure-rbac-matrix.json");
  }, [matrix, role]);

  const onExportProbe = useCallback(() => {
    if (!probe.result) return;
    const blob = new Blob([buildProbeJson(probe.result)], {
      type: MIME.json,
    });
    downloadBlob(blob, "azure-rbac-probe.json");
  }, [probe.result]);

  // -------------------------------------------------------------------------
  // Derived UI state
  // -------------------------------------------------------------------------

  const allowedCount = useMemo(
    () =>
      matrix ? matrix.effective.filter((e) => e.decision === "allowed").length : 0,
    [matrix],
  );
  const deniedCount = useMemo(
    () =>
      matrix ? matrix.effective.filter((e) => e.decision === "denied").length : 0,
    [matrix],
  );

  return (
    <section className="space-y-8">
      {/* Input ------------------------------------------------------------ */}
      <div
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        onDragOver={onDragOver}
        onDrop={onDrop}
        className={`rounded-lg border ${
          dragging ? "border-primary bg-surface-muted" : "border-border bg-surface"
        } p-4 transition-colors`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor={inputId}
            className="text-sm font-semibold text-foreground"
          >
            Role definition JSON
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload JSON
            </button>
            <button type="button" className={BUTTON_SECONDARY} onClick={onLoadSample}>
              Load sample
            </button>
            <button
              type="button"
              className={BUTTON_SECONDARY}
              onClick={onClear}
              disabled={text.length === 0}
            >
              Clear
            </button>
          </div>
          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={onFileChange}
          />
        </div>

        <textarea
          id={inputId}
          value={text}
          onChange={onChange}
          spellCheck={false}
          placeholder='{ "Name": "...", "Actions": [...], "NotActions": [...] }'
          className={`mt-3 h-64 w-full resize-y rounded-md border border-border bg-surface p-3 font-mono text-xs text-foreground placeholder:text-subtle-foreground ${FOCUS_RING}`}
        />
        <p className="mt-2 text-xs text-muted-foreground">
          Paste or drop a single Azure role definition JSON. All processing
          happens in your browser.
        </p>

        {error ? (
          <div
            role="alert"
            className="mt-3 rounded-md border border-danger bg-surface-muted px-3 py-2 text-sm text-danger"
          >
            {error}
          </div>
        ) : null}
      </div>

      {/* Summary ---------------------------------------------------------- */}
      {role && matrix ? (
        <div className="rounded-lg border border-border bg-surface p-4">
          <h3 className="text-sm font-semibold text-foreground">{role.name}</h3>
          {role.description ? (
            <p className="mt-1 text-sm text-muted-foreground">
              {role.description}
            </p>
          ) : null}
          <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-subtle-foreground">Allowed</dt>
              <dd className="text-foreground">{allowedCount}</dd>
            </div>
            <div>
              <dt className="text-subtle-foreground">Denied</dt>
              <dd className="text-foreground">{deniedCount}</dd>
            </div>
            <div>
              <dt className="text-subtle-foreground">Expanded</dt>
              <dd className="text-foreground">{matrix.expandedCount}</dd>
            </div>
            <div>
              <dt className="text-subtle-foreground">Custom</dt>
              <dd className="text-foreground">{role.isCustom ? "Yes" : "No"}</dd>
            </div>
          </dl>
          {matrix.truncatedWildcards.length > 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Matrix truncated to {LIMITS.maxExpandedPermissions} rows;{" "}
              {matrix.truncatedWildcards.length} wildcard(s) summarized only.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Matrix ----------------------------------------------------------- */}
      {matrix && matrix.effective.length > 0 ? (
        <div className="rounded-lg border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h3 className="text-sm font-semibold text-foreground">
              Effective permission matrix
            </h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON_SECONDARY} onClick={onExportCsv}>
                Export CSV
              </button>
              <button
                type="button"
                className={BUTTON_SECONDARY}
                onClick={onExportJson}
              >
                Export JSON
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="px-3 py-2 font-semibold text-foreground">
                    Permission
                  </th>
                  <th className="px-3 py-2 font-semibold text-foreground">
                    Decision
                  </th>
                  <th className="px-3 py-2 font-semibold text-foreground">
                    Granted by
                  </th>
                  <th className="px-3 py-2 font-semibold text-foreground">
                    Denied by
                  </th>
                </tr>
              </thead>
              <tbody>
                {matrix.effective.map((row) => (
                  <tr
                    key={row.permission}
                    className="border-t border-border align-top"
                  >
                    <td className="px-3 py-2 font-mono text-foreground break-all">
                      {row.permission}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          row.decision === "allowed"
                            ? "text-success"
                            : "text-danger"
                        }
                      >
                        {row.decision}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {row.grantedBy ? SOURCE_LABELS[row.grantedBy] : "—"}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {row.deniedBy ? SOURCE_LABELS[row.deniedBy] : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Probe ------------------------------------------------------------ */}
      <div className="rounded-lg border border-border bg-surface p-4">
        <label htmlFor={probeId} className="text-sm font-semibold text-foreground">
          Probe a permission
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            id={probeId}
            type="text"
            value={probe.input}
            onChange={onProbeInput}
            placeholder="Microsoft.Compute/virtualMachines/read"
            spellCheck={false}
            className={`w-full flex-1 rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground placeholder:text-subtle-foreground sm:w-auto ${FOCUS_RING}`}
          />
          <button
            type="button"
            className={BUTTON_PRIMARY}
            disabled={!probe.result}
            onClick={onExportProbe}
          >
            Export probe JSON
          </button>
        </div>

        {probe.result ? (
          <div className="mt-4 rounded-md border border-border bg-surface-muted p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-subtle-foreground">Decision:</span>
              <span
                className={
                  probe.result.decision === "allowed"
                    ? "font-semibold text-success"
                    : probe.result.decision === "denied"
                      ? "font-semibold text-danger"
                      : "font-semibold text-foreground"
                }
              >
                {probe.result.decision}
              </span>
            </div>
            {probe.result.grantedBy ? (
              <p className="mt-2 text-muted-foreground">
                Matched grant:{" "}
                <code className="font-mono text-foreground">
                  {probe.result.grantedBy.raw}
                </code>{" "}
                ({SOURCE_LABELS[probe.result.grantedBy.source]})
              </p>
            ) : null}
            {probe.result.deniedBy ? (
              <p className="mt-2 text-muted-foreground">
                Matched exclusion:{" "}
                <code className="font-mono text-foreground">
                  {probe.result.deniedBy.raw}
                </code>{" "}
                ({SOURCE_LABELS[probe.result.deniedBy.source]})
              </p>
            ) : null}
            {probe.result.decision === "not-covered" ? (
              <p className="mt-2 text-muted-foreground">
                No action or data action in this role covers this permission.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}