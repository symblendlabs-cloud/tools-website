import { useCallback, useMemo, useRef, useState } from "react";
import { validatePromtailConfig, type Issue } from "./validate";

function severityClasses(severity: "error" | "warning"): string {
  return severity === "error"
    ? "text-red-700 dark:text-red-400"
    : "text-amber-700 dark:text-amber-400";
}

function IssueList({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) {
    return (
      <p className="text-sm text-green-700 dark:text-green-400">
        No issues found.
      </p>
    );
  }
  return (
    <ul className="space-y-1">
      {issues.map((issue, i) => (
        <li key={`${issue.code}-${i}`} className="text-sm">
          <span className={`font-semibold ${severityClasses(issue.severity)}`}>
            [{issue.severity}]
          </span>{" "}
          <span className="font-mono text-xs text-gray-700 dark:text-gray-300">
            {issue.code}
          </span>
          {issue.path ? (
            <span className="font-mono text-xs text-gray-500 dark:text-gray-500">
              {" "}
              {issue.path}
            </span>
          ) : null}
          <span className="text-gray-900 dark:text-gray-100">
            {" \u2014 "}
            {issue.message}
          </span>
        </li>
      ))}
    </ul>
  );
}

const SAMPLE = [
  "server:",
  "  http_listen_port: 9080",
  "  grpc_listen_port: 0",
  "",
  "positions:",
  "  filename: /tmp/positions.yaml",
  "",
  "clients:",
  "  - url: http://loki:3100/loki/api/v1/push",
  "",
  "scrape_configs:",
  "  - job_name: system",
  "    static_configs:",
  "      - targets:",
  "          - localhost",
  "        labels:",
  "          job: varlogs",
  "          __path__: /var/log/*.log",
  "    pipeline_stages:",
  "      - regex:",
  "          expression: '^(?P<time>\\\\S+) (?P<level>\\\\S+)'",
  "      - timestamp:",
  "          source: time",
  "      - labels:",
  "          level:",
].join("\n");

export default function PromtailConfigYamlValidator() {
  const [input, setInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const result = useMemo(() => validatePromtailConfig(input), [input]);
  const hasInput = input.trim().length > 0;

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
          Promtail Config YAML Validator
        </h1>
        <p className="text-gray-900 dark:text-gray-200">
          Paste a Promtail <code>config.yaml</code>. Validation runs entirely in
          your browser; nothing is uploaded.
        </p>
      </header>

      <div className="space-y-2">
        <label
          htmlFor="promtail-yaml-input"
          className="block font-medium text-gray-900 dark:text-white"
        >
          Promtail config.yaml
        </label>
        <textarea
          id="promtail-yaml-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={16}
          spellCheck={false}
          placeholder="Paste Promtail config.yaml here\u2026"
          className="w-full rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 p-3 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".yaml,.yml,text/yaml,application/yaml"
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="text-sm text-gray-700 file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            aria-label="Load Promtail config file"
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
            <h2 className="font-semibold text-red-800 dark:text-red-200">
              Parse error
            </h2>
            <p className="mt-1 text-sm text-red-800 dark:text-red-200 whitespace-pre-wrap">
              {result.parseError}
            </p>
          </div>
        ) : null}

        {hasInput && !result.parseError ? (
          <>
            <section
              aria-label="Summary"
              className="rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4"
            >
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">
                Summary
              </h2>
              <ul className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                <li className="text-gray-800 dark:text-gray-200">
                  Status:{" "}
                  <span
                    className={
                      result.valid
                        ? "font-semibold text-green-700 dark:text-green-400"
                        : "font-semibold text-red-700 dark:text-red-400"
                    }
                  >
                    {result.valid ? "valid" : "invalid"}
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
                  Scrape configs:{" "}
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {result.info.scrapeConfigs}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Clients:{" "}
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {result.info.clients}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Pipeline stages:{" "}
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {result.info.pipelineStages}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  Positions:{" "}
                  <span className="font-mono text-xs text-gray-900 dark:text-gray-100">
                    {result.info.positionsFile ?? "\u2014"}
                  </span>
                </li>
                <li className="text-gray-800 dark:text-gray-200">
                  HTTP port:{" "}
                  <span className="font-mono text-xs text-gray-900 dark:text-gray-100">
                    {result.info.serverHttpPort ?? "\u2014"}
                  </span>
                </li>
              </ul>
            </section>

            <section
              aria-label="Issues"
              className="rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-4"
            >
              <h2 className="font-semibold text-gray-900 dark:text-gray-100">
                Issues
              </h2>
              <div className="mt-3">
                <IssueList issues={result.issues} />
              </div>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
