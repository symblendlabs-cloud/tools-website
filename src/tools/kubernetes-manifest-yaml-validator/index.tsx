import { useCallback, useMemo, useRef, useState } from "react";
import { validateManifests, type DocResult, type Issue } from "./validate";

function severityClasses(severity: "error" | "warning"): string {
  return severity === "error"
    ? "text-red-700 dark:text-red-400"
    : "text-amber-700 dark:text-amber-400";
}

function statusClasses(status: DocResult["status"]): string {
  if (status === "error") return "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200";
  if (status === "warning") return "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200";
  return "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200";
}

function IssueList({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) {
    return <p className="text-sm text-gray-700 dark:text-gray-300">No issues.</p>;
  }
  return (
    <ul className="space-y-1">
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${i}`} className="text-sm">
          <span className={`font-semibold ${severityClasses(issue.severity)}`}>
            [{issue.severity}]
          </span>{" "}
          <span className="font-mono text-xs text-gray-700 dark:text-gray-300">{issue.code}</span>
          {issue.path ? (
            <span className="font-mono text-xs text-gray-500 dark:text-gray-500"> {issue.path}</span>
          ) : null}
          <span className="text-gray-900 dark:text-gray-100"> — {issue.message}</span>
        </li>
      ))}
    </ul>
  );
}

function DocCard({ doc }: { doc: DocResult }) {
  const title = doc.kind ? `${doc.kind}${doc.name ? `/${doc.name}` : ""}` : `Document #${doc.index + 1}`;
  return (
    <section
      className="rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4"
      aria-label={`Document ${doc.index + 1} result`}
    >
      <header className="flex items-center justify-between gap-3 flex-wrap">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">
          #{doc.index + 1} {title}
        </h3>
        <span className={`px-2 py-0.5 rounded text-xs font-medium ${statusClasses(doc.status)}`}>
          {doc.status}
        </span>
      </header>
      <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <div>
          <dt className="inline text-gray-600 dark:text-gray-400">apiVersion: </dt>
          <dd className="inline font-mono text-gray-900 dark:text-gray-100">{doc.apiVersion ?? "—"}</dd>
        </div>
        <div>
          <dt className="inline text-gray-600 dark:text-gray-400">namespace: </dt>
          <dd className="inline font-mono text-gray-900 dark:text-gray-100">{doc.namespace ?? "—"}</dd>
        </div>
      </dl>
      <div className="mt-3">
        <IssueList issues={doc.issues} />
      </div>
    </section>
  );
}

const SAMPLE = [
  "apiVersion: apps/v1",
  "kind: Deployment",
  "metadata:",
  "  name: web",
  "  namespace: default",
  "spec:",
  "  replicas: 2",
  "  template:",
  "    spec:",
  "      containers:",
  "        - name: web",
  "          image: nginx:1.25",
  "          resources:",
  "            limits:",
  "              cpu: 200m",
].join("\n");

export default function KubernetesManifestYamlValidator() {
  const [input, setInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const result = useMemo(() => validateManifests(input), [input]);

  const onFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setInput(text);
  }, []);

  const clear = useCallback(() => {
    setInput("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 text-gray-900">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          Kubernetes Manifest YAML Validator
        </h1>
        <p className="text-gray-900 dark:text-gray-200">
          Paste one or more Kubernetes YAML manifests. Validation runs entirely in your browser; nothing is uploaded.
        </p>
      </header>

      <div className="space-y-2">
        <label htmlFor="k8s-yaml-input" className="block font-medium text-gray-900 dark:text-white">
          Kubernetes YAML manifest(s)
        </label>
        <textarea
          id="k8s-yaml-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={16}
          spellCheck={false}
          placeholder="Paste Kubernetes YAML here (use --- between documents)…"
          className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-3 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".yaml,.yml,text/yaml,application/yaml"
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="text-sm text-gray-700 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            aria-label="Load YAML file"
          />
          <button
            type="button"
            onClick={() => setInput(SAMPLE)}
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
        {result.parseError ? (
          <div className="rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/30 p-4">
            <h2 className="font-semibold text-red-800 dark:text-red-200">Parse error</h2>
            <p className="mt-1 text-sm text-red-800 dark:text-red-200 whitespace-pre-wrap">
              {result.parseError}
            </p>
          </div>
        ) : null}

        {!result.parseError && result.summary.documents === 0 && input.trim().length > 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">No documents found in input.</p>
        ) : null}

        {result.summary.documents > 0 ? (
          <>
            <section
              aria-label="Summary"
              className="rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4"
            >
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">Summary</h2>
              <ul className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                <li className="text-gray-800 dark:text-gray-200">
                  Documents: <span className="font-semibold text-gray-900 dark:text-gray-100">{result.summary.documents}</span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Errors:{" "}
                  <span className="font-semibold text-red-700 dark:text-red-400">
                    {result.summary.errors}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Warnings:{" "}
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    {result.summary.warnings}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Parse errors:{" "}
                  <span className="font-semibold text-red-700 dark:text-red-400">
                    {result.summary.parseErrors}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Errors:{" "}
                  <span className="font-semibold text-red-700 dark:text-red-400">
                    {result.summary.errors}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Warnings:{" "}
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    {result.summary.warnings}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Parse errors:{" "}
                  <span className="font-semibold text-red-700 dark:text-red-400">
                    {result.summary.parseErrors}
                  </span>
                </li>
              </ul>
            </section>

            <div className="space-y-4">
              {result.docs.map((doc) => (
                <DocCard key={doc.index} doc={doc} />
              ))}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}