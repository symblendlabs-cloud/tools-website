// src/tools/gcp-iam-policy-auditor-browser/index.tsx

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
  buildAuditReport,
  buildRoleIndex,
  probeMember,
} from "./audit";
import {
  buildMatrixCsv,
  buildProbeJson,
  buildPublicExposureCsv,
  buildReportJson,
  buildRiskyCsv,
  downloadBlob,
  MIME,
} from "./exporters";
import { GcpIamParseError, parseCustomRolesText, parsePolicyDocument } from "./parse";
import { LIMITS, MEMBER_KIND_LABELS } from "./schema";
import type {
  AuditReport,
  CustomRoleDefinition,
  PolicyDocument,
  ProbeResult,
} from "./types";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

const BUTTON_PRIMARY = `rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const BUTTON_SECONDARY = `rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

const SAMPLE_POLICY = `{
  "bindings": [
    {
      "role": "roles/viewer",
      "members": ["user:alice@example.com", "group:eng@example.com"]
    },
    {
      "role": "roles/editor",
      "members": ["serviceAccount:ci@project.iam.gserviceaccount.com"]
    },
    {
      "role": "roles/storage.objectViewer",
      "members": ["allUsers"],
      "condition": {
        "title": "Public read only",
        "expression": "resource.name.startsWith('projects/_/buckets/public')"
      }
    }
  ],
  "etag": "BwXhq2abc",
  "version": 3
}`;

const SAMPLE_CUSTOM_ROLES = `[
  {
    "name": "projects/demo/roles/StorageAdminLite",
    "title": "Storage Admin Lite",
    "stage": "GA",
    "includedPermissions": [
      "storage.buckets.get",
      "storage.buckets.setIamPolicy",
      "storage.objects.delete"
    ]
  }
]`;

interface ParsedState {
  policy: PolicyDocument | null;
  customRoles: CustomRoleDefinition[];
  report: AuditReport;
}

const EMPTY_STATE: ParsedState = {
  policy: null,
  customRoles: [],
  report: buildAuditReport(null, []),
};

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsText(file);
  });
}

function TableShell({
  caption,
  children,
}: {
  caption: string;
  children: React.ReactNode;
}): ReactElement {
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export default function GcpIamPolicyAuditorBrowser(): ReactElement {
  const policyId = useId();
  const customId = useId();
  const probeId = useId();
  const policyFileId = useId();
  const customFileId = useId();

  const [policyText, setPolicyText] = useState("");
  const [customText, setCustomText] = useState("");
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedState>(EMPTY_STATE);
  const [probeInput, setProbeInput] = useState("");
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [dragging, setDragging] = useState<"policy" | "custom" | null>(null);

  const dragCounter = useRef(0);
  const policyFileRef = useRef<HTMLInputElement | null>(null);
  const customFileRef = useRef<HTMLInputElement | null>(null);

  const runParse = useCallback(
    (nextPolicyText: string, nextCustomText: string) => {
      let policy: PolicyDocument | null = null;
      let customRoles: CustomRoleDefinition[] = [];
      let nextPolicyError: string | null = null;
      let nextCustomError: string | null = null;

      if (nextPolicyText.trim().length > 0) {
        try {
          policy = parsePolicyDocument(nextPolicyText);
        } catch (error) {
          nextPolicyError =
            error instanceof GcpIamParseError
              ? error.message
              : "Unexpected error while parsing the policy.";
        }
      }

      if (nextCustomText.trim().length > 0) {
        try {
          customRoles = parseCustomRolesText(nextCustomText);
        } catch (error) {
          nextCustomError =
            error instanceof GcpIamParseError
              ? error.message
              : "Unexpected error while parsing custom roles.";
        }
      }

      setPolicyError(nextPolicyError);
      setCustomError(nextCustomError);

      const report = buildAuditReport(
        nextPolicyError ? null : policy,
        nextCustomError ? [] : customRoles,
      );

      setParsed({
        policy: nextPolicyError ? null : policy,
        customRoles: nextCustomError ? [] : customRoles,
        report,
      });

      setProbeResult(null);
    },
    [],
  );

  const onPolicyChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const value = event.target.value;
      setPolicyText(value);
      runParse(value, customText);
    },
    [customText, runParse],
  );

  const onCustomChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => {
      const value = event.target.value;
      setCustomText(value);
      runParse(policyText, value);
    },
    [policyText, runParse],
  );

  const onLoadSample = useCallback(() => {
    setPolicyText(SAMPLE_POLICY);
    setCustomText(SAMPLE_CUSTOM_ROLES);
    runParse(SAMPLE_POLICY, SAMPLE_CUSTOM_ROLES);
  }, [runParse]);

  const onClear = useCallback(() => {
    setPolicyText("");
    setCustomText("");
    setProbeInput("");
    setProbeResult(null);
    setPolicyError(null);
    setCustomError(null);
    setParsed(EMPTY_STATE);
  }, []);

  const ingestFile = useCallback(
    async (kind: "policy" | "custom", file: File) => {
      if (file.size > LIMITS.maxFileBytes) {
        const msg = `File exceeds ${(LIMITS.maxFileBytes / (1024 * 1024)).toLocaleString()} MB.`;
        if (kind === "policy") setPolicyError(msg);
        else setCustomError(msg);
        return;
      }
      try {
        const text = await readFileAsText(file);
        if (kind === "policy") {
          setPolicyText(text);
          runParse(text, customText);
        } else {
          setCustomText(text);
          runParse(policyText, text);
        }
      } catch {
        const msg = "Failed to read file.";
        if (kind === "policy") setPolicyError(msg);
        else setCustomError(msg);
      }
    },
    [customText, policyText, runParse],
  );

  const onPolicyFile = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) void ingestFile("policy", file);
      event.target.value = "";
    },
    [ingestFile],
  );

  const onCustomFile = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) void ingestFile("custom", file);
      event.target.value = "";
    },
    [ingestFile],
  );

  const onDrop = useCallback(
    (kind: "policy" | "custom") => (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragCounter.current = 0;
      setDragging(null);
      const file = event.dataTransfer.files?.[0];
      if (file) void ingestFile(kind, file);
    },
    [ingestFile],
  );

  const onDragOver = useCallback(
    (kind: "policy" | "custom") => (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(kind);
    },
    [],
  );

  const onDragLeave = useCallback(() => {
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setDragging(null);
    }
  }, []);

  const onProbe = useCallback(() => {
    if (!parsed.policy) {
      setProbeResult(null);
      return;
    }
    const roleIndex = buildRoleIndex(parsed.customRoles);
    setProbeResult(probeMember(probeInput, parsed.policy, roleIndex));
  }, [parsed.customRoles, parsed.policy, probeInput]);

  const onExportMatrixCsv = useCallback(() => {
    const csv = buildMatrixCsv(parsed.report.matrix);
    downloadBlob(new Blob([csv], { type: MIME.csv }), "gcp-iam-matrix.csv");
  }, [parsed.report.matrix]);

  const onExportPublicCsv = useCallback(() => {
    const csv = buildPublicExposureCsv(parsed.report.publicExposure);
    downloadBlob(
      new Blob([csv], { type: MIME.csv }),
      "gcp-iam-public-exposure.csv",
    );
  }, [parsed.report.publicExposure]);

  const onExportRiskyCsv = useCallback(() => {
    const csv = buildRiskyCsv(parsed.report.risky);
    downloadBlob(new Blob([csv], { type: MIME.csv }), "gcp-iam-risky.csv");
  }, [parsed.report.risky]);

  const onExportReportJson = useCallback(() => {
    const json = buildReportJson(parsed.report);
    downloadBlob(
      new Blob([json], { type: MIME.json }),
      "gcp-iam-report.json",
    );
  }, [parsed.report]);

  const onExportProbeJson = useCallback(() => {
    if (!probeResult) return;
    const json = buildProbeJson(probeResult);
    downloadBlob(new Blob([json], { type: MIME.json }), "gcp-iam-probe.json");
  }, [probeResult]);

  const hasPolicy = parsed.policy !== null;
  const hasAnything =
    parsed.report.matrix.length > 0 ||
    parsed.report.publicExposure.length > 0 ||
    parsed.report.risky.length > 0 ||
    parsed.report.customRoleRows.length > 0;

  const matrixRows = useMemo(() => parsed.report.matrix, [parsed.report.matrix]);
  const publicRows = useMemo(
    () => parsed.report.publicExposure,
    [parsed.report.publicExposure],
  );
  const riskyRows = useMemo(() => parsed.report.risky, [parsed.report.risky]);
  const customRows = useMemo(
    () => parsed.report.customRoleRows,
    [parsed.report.customRoleRows],
  );

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-foreground">
          GCP IAM Policy Auditor
        </h1>
        <p className="text-sm text-foreground-muted">
          Paste a GCP IAM policy JSON (and optionally one or more custom role
          definitions) to compute an effective-permission matrix, flag public
          exposure, and highlight risky permissions. All processing runs in
          your browser; no network calls.
        </p>
      </header>

      <section className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON_PRIMARY}
            onClick={onLoadSample}
          >
            Load sample
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={onClear}
          >
            Clear
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div
            onDragOver={onDragOver("policy")}
            onDragLeave={onDragLeave}
            onDrop={onDrop("policy")}
            className={
              dragging === "policy"
                ? "rounded-md border-2 border-dashed border-primary bg-surface-muted p-3"
                : "rounded-md border border-border bg-surface p-3"
            }
          >
            <label
              htmlFor={policyId}
              className="block text-sm font-medium text-foreground"
            >
              IAM policy JSON
            </label>
            <textarea
              id={policyId}
              value={policyText}
              onChange={onPolicyChange}
              spellCheck={false}
              rows={12}
              className="mt-2 w-full resize-y rounded-md border border-border bg-surface p-2 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              placeholder='{ "bindings": [ { "role": "roles/viewer", "members": ["user:you@example.com"] } ] }'
              aria-describedby={policyError ? `${policyId}-error` : undefined}
            />
            <div className="mt-2 flex items-center gap-2">
              <input
                ref={policyFileRef}
                id={policyFileId}
                type="file"
                accept="application/json,.json"
                onChange={onPolicyFile}
                className="sr-only"
              />
              <button
                type="button"
                className={BUTTON_SECONDARY}
                onClick={() => policyFileRef.current?.click()}
              >
                Choose policy file
              </button>
              <span className="text-xs text-foreground-muted">
                or drop a file here
              </span>
            </div>
            {policyError ? (
              <p
                id={`${policyId}-error`}
                role="alert"
                className="mt-2 text-xs text-danger"
              >
                {policyError}
              </p>
            ) : null}
          </div>

          <div
            onDragOver={onDragOver("custom")}
            onDragLeave={onDragLeave}
            onDrop={onDrop("custom")}
            className={
              dragging === "custom"
                ? "rounded-md border-2 border-dashed border-primary bg-surface-muted p-3"
                : "rounded-md border border-border bg-surface p-3"
            }
          >
            <label
              htmlFor={customId}
              className="block text-sm font-medium text-foreground"
            >
              Custom role definitions (optional)
            </label>
            <textarea
              id={customId}
              value={customText}
              onChange={onCustomChange}
              spellCheck={false}
              rows={12}
              className="mt-2 w-full resize-y rounded-md border border-border bg-surface p-2 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              placeholder='[ { "name": "projects/p/roles/X", "includedPermissions": ["storage.buckets.get"] } ]'
              aria-describedby={customError ? `${customId}-error` : undefined}
            />
            <div className="mt-2 flex items-center gap-2">
              <input
                ref={customFileRef}
                id={customFileId}
                type="file"
                accept="application/json,.json"
                onChange={onCustomFile}
                className="sr-only"
              />
              <button
                type="button"
                className={BUTTON_SECONDARY}
                onClick={() => customFileRef.current?.click()}
              >
                Choose roles file
              </button>
              <span className="text-xs text-foreground-muted">
                or drop a file here
              </span>
            </div>
            {customError ? (
              <p
                id={`${customId}-error`}
                role="alert"
                className="mt-2 text-xs text-danger"
              >
                {customError}
              </p>
            ) : null}
          </div>
        </div>

        {!hasAnything ? (
          <p className="text-sm text-foreground-muted">
            Paste a policy or load the sample to see the audit.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={onExportMatrixCsv}
            disabled={matrixRows.length === 0}
          >
            Export matrix CSV
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={onExportPublicCsv}
            disabled={publicRows.length === 0}
          >
            Export public-exposure CSV
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={onExportRiskyCsv}
            disabled={riskyRows.length === 0}
          >
            Export risky CSV
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={onExportReportJson}
            disabled={!hasAnything}
          >
            Export report JSON
          </button>
        </div>
      </section>

      {hasPolicy ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-foreground">
            Effective permission matrix
          </h2>
          {parsed.report.matrixTruncated ? (
            <p className="text-xs text-warning">
              Matrix truncated at {LIMITS.maxMatrixRows.toLocaleString()} roles.
            </p>
          ) : null}
          {matrixRows.length === 0 ? (
            <p className="text-sm text-foreground-muted">
              No bindings to display.
            </p>
          ) : (
            <TableShell caption="Effective permission matrix">
              <thead className="bg-surface-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">Role</th>
                  <th scope="col" className="px-3 py-2">Resolution</th>
                  <th scope="col" className="px-3 py-2">Members</th>
                  <th scope="col" className="px-3 py-2">Kinds</th>
                  <th scope="col" className="px-3 py-2">Condition</th>
                  <th scope="col" className="px-3 py-2">Permissions</th>
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((row) => (
                  <tr key={row.role} className="border-t border-border align-top">
                    <td className="px-3 py-2 font-mono text-xs">{row.roleRaw}</td>
                    <td className="px-3 py-2">{row.resolution}</td>
                    <td className="px-3 py-2">{row.memberCount}</td>
                    <td className="px-3 py-2">
                      {row.memberKinds.map((k) => MEMBER_KIND_LABELS[k]).join(", ")}
                    </td>
                    <td className="px-3 py-2">
                      {row.condition
                        ? row.condition.isEmpty
                          ? "(empty condition)"
                          : (row.condition.title ??
                            row.condition.expression ??
                            "")
                        : ""}
                    </td>
                    <td className="px-3 py-2">
                      {row.permissions.length === 0
                        ? row.resolution === "primitive"
                          ? "(primitive role)"
                          : row.resolution === "unresolved"
                            ? "(permissions not provided)"
                            : ""
                        : row.permissions.join(", ")}
                      {row.permissionsTruncated ? " \u2026" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </section>
      ) : null}

      {publicRows.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-foreground">
            Public exposure
          </h2>
          <TableShell caption="Public exposure">
            <thead className="bg-surface-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Role</th>
                <th scope="col" className="px-3 py-2">Public principals</th>
                <th scope="col" className="px-3 py-2">Condition</th>
                <th scope="col" className="px-3 py-2">Primitive</th>
              </tr>
            </thead>
            <tbody>
              {publicRows.map((row) => (
                <tr key={row.roleRaw} className="border-t border-border align-top">
                  <td className="px-3 py-2 font-mono text-xs">{row.roleRaw}</td>
                  <td className="px-3 py-2">{row.publicPrincipals.join(", ")}</td>
                  <td className="px-3 py-2">
                    {row.condition
                      ? row.condition.isEmpty
                        ? "(empty condition)"
                        : (row.condition.title ?? row.condition.expression ?? "")
                      : ""}
                  </td>
                  <td className="px-3 py-2">{row.isPrimitive ? "yes" : "no"}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </section>
      ) : null}

      {riskyRows.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-foreground">
            Risky permissions (advisory)
          </h2>
          <TableShell caption="Risky permissions">
            <thead className="bg-surface-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Role</th>
                <th scope="col" className="px-3 py-2">Permission</th>
                <th scope="col" className="px-3 py-2">Category</th>
                <th scope="col" className="px-3 py-2">Primitive</th>
              </tr>
            </thead>
            <tbody>
              {riskyRows.map((row, index) => (
                <tr
                  key={`${row.role}-${row.permission}-${row.category}-${index}`}
                  className="border-t border-border align-top"
                >
                  <td className="px-3 py-2 font-mono text-xs">{row.role}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {row.permission}
                  </td>
                  <td className="px-3 py-2">{row.category}</td>
                  <td className="px-3 py-2">
                    {row.viaPrimitiveRole ? "yes" : "no"}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </section>
      ) : null}

      {customRows.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-foreground">
            Custom roles
          </h2>
          <TableShell caption="Custom roles">
            <thead className="bg-surface-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Role</th>
                <th scope="col" className="px-3 py-2">Title</th>
                <th scope="col" className="px-3 py-2">Stage</th>
                <th scope="col" className="px-3 py-2">Permissions</th>
                <th scope="col" className="px-3 py-2">Deleted</th>
              </tr>
            </thead>
            <tbody>
              {customRows.map((row) => (
                <tr key={row.role} className="border-t border-border align-top">
                  <td className="px-3 py-2 font-mono text-xs">{row.role}</td>
                  <td className="px-3 py-2">{row.title ?? ""}</td>
                  <td className="px-3 py-2">{row.stage ?? ""}</td>
                  <td className="px-3 py-2">
                    {row.permissionCount}
                    {row.truncated ? " (truncated in views)" : ""}
                  </td>
                  <td className="px-3 py-2">{row.deleted ? "yes" : "no"}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </section>
      ) : null}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-foreground">Probe member</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[240px]">
            <label
              htmlFor={probeId}
              className="block text-sm font-medium text-foreground"
            >
              Member
            </label>
            <input
              id={probeId}
              type="text"
              value={probeInput}
              onChange={(e) => setProbeInput(e.target.value)}
              placeholder="user:alice@example.com or allUsers"
              className="mt-2 w-full rounded-md border border-border bg-surface p-2 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            />
          </div>
          <button
            type="button"
            className={BUTTON_PRIMARY}
            onClick={onProbe}
            disabled={!hasPolicy || probeInput.trim().length === 0}
          >
            Probe
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={onExportProbeJson}
            disabled={!probeResult}
          >
            Export probe JSON
          </button>
        </div>

        {probeResult ? (
          <div className="space-y-2 rounded-md border border-border bg-surface p-3 text-sm">
            <p>
              <span className="font-medium">Decision:</span>{" "}
              {probeResult.decision}
            </p>
            {probeResult.conditioned ? (
              <p className="text-xs text-foreground-muted">
                At least one granting binding carries a condition.
              </p>
            ) : null}
            {probeResult.roles.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5">
                {probeResult.roles.map((r) => (
                  <li key={r.role}>
                    <span className="font-mono text-xs">{r.roleRaw}</span>{" "}
                    ({r.resolution})
                  </li>
                ))}
              </ul>
            ) : null}
            {probeResult.permissions.length > 0 ? (
              <p className="font-mono text-xs">
                {probeResult.permissions.join(", ")}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}