import { parseAllDocuments } from "yaml";

export type Severity = "error" | "warning";

export interface Issue {
  severity: Severity;
  code: string;
  path: string;
  message: string;
}

export interface Summary {
  errors: number;
  warnings: number;
}

export interface Info {
  scrapeConfigs: number;
  clients: number;
  targetKeys: string[];
  pipelineStages: number;
  positionsFile: string | null;
  serverHttpPort: number | null;
}

export interface ValidateResult {
  valid: boolean;
  parseError: string | null;
  issues: Issue[];
  summary: Summary;
  info: Info;
}

const MAX_INPUT_BYTES = 1_000_000;

const KNOWN_STAGES = new Set<string>([
  "json",
  "regex",
  "replace",
  "labels",
  "timestamp",
  "output",
  "match",
  "drop",
  "multiline",
  "metrics",
  "tenant",
  "limit",
  "template",
  "decolorize",
  "pack",
  "docker",
]);

const STAGE_ALIASES: Record<string, string> = {
  json_stage: "json",
  jsonstage: "json",
  regexp: "regex",
  regex_stage: "regex",
  label: "labels",
  labels_stage: "labels",
  timestamps: "timestamp",
  replace_stage: "replace",
  output_stage: "output",
  match_stage: "match",
  drop_stage: "drop",
  metric: "metrics",
};

const DEPRECATED_TOP_LEVEL: Record<string, string> = {
  client:
    "Top-level `client` was removed. Use `clients` (array) with at least one entry.",
  target_config:
    "Top-level `target_config` was removed. Move `sync_period` under `positions` and use `scrape_configs`.",
  scrape_config:
    "Top-level `scrape_config` (singular) was removed. Use `scrape_configs` (array).",
};

const CLIENT_REQUIRED_URL = "client url";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pushIssue(
  issues: Issue[],
  severity: Severity,
  code: string,
  path: string,
  message: string,
): void {
  issues.push({ severity, code, path, message });
}

function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function emptyInfo(): Info {
  return {
    scrapeConfigs: 0,
    clients: 0,
    targetKeys: [],
    pipelineStages: 0,
    positionsFile: null,
    serverHttpPort: null,
  };
}

function checkTopLevelDeprecated(
  doc: Record<string, unknown>,
  issues: Issue[],
): void {
  for (const key of Object.keys(doc)) {
    const msg = DEPRECATED_TOP_LEVEL[key];
    if (msg) {
      pushIssue(issues, "error", "deprecated-field", key, msg);
    }
  }
}

function checkServer(
  doc: Record<string, unknown>,
  issues: Issue[],
  info: Info,
): void {
  const server = doc.server;
  if (server === undefined) return;
  if (!isRecord(server)) {
    pushIssue(
      issues,
      "error",
      "server-not-mapping",
      "server",
      "`server` must be a mapping.",
    );
    return;
  }
  const port = server.http_listen_port;
  if (port !== undefined) {
    if (typeof port !== "number" || !Number.isInteger(port)) {
      pushIssue(
        issues,
        "error",
        "server-port-not-integer",
        "server.http_listen_port",
        "`server.http_listen_port` must be an integer.",
      );
    } else {
      info.serverHttpPort = port;
      if (port === 0) {
        pushIssue(
          issues,
          "warning",
          "server-disabled",
          "server.http_listen_port",
          "Port 0 disables the Promtail HTTP server; /metrics and /targets will be unavailable.",
        );
      } else if (port < 1 || port > 65535) {
        pushIssue(
          issues,
          "warning",
          "server-port-range",
          "server.http_listen_port",
          `Port ${port} is outside the valid range 1-65535.`,
        );
      }
    }
  }
}

function checkPositions(
  doc: Record<string, unknown>,
  issues: Issue[],
  info: Info,
): void {
  const positions = doc.positions;
  if (positions === undefined) {
    pushIssue(
      issues,
      "warning",
      "missing-positions",
      "positions",
      "No `positions` block; Promtail will use default `/var/log/positions.yaml`.",
    );
    return;
  }
  if (!isRecord(positions)) {
    pushIssue(
      issues,
      "error",
      "positions-not-mapping",
      "positions",
      "`positions` must be a mapping.",
    );
    return;
  }
  const filename = positions.filename;
  if (filename === undefined) {
    pushIssue(
      issues,
      "warning",
      "missing-positions-filename",
      "positions.filename",
      "`positions.filename` is not set; default path will be used.",
    );
  } else if (typeof filename !== "string" || filename.length === 0) {
    pushIssue(
      issues,
      "error",
      "positions-filename-invalid",
      "positions.filename",
      "`positions.filename` must be a non-empty string.",
    );
  } else {
    info.positionsFile = filename;
  }
}

function checkClients(
  doc: Record<string, unknown>,
  issues: Issue[],
  info: Info,
): void {
  const clients = doc.clients;
  if (clients === undefined) {
    pushIssue(
      issues,
      "error",
      "missing-clients",
      "clients",
      "Missing required `clients` array (at least one Loki push endpoint).",
    );
    return;
  }
  if (!Array.isArray(clients) || clients.length === 0) {
    pushIssue(
      issues,
      "error",
      "clients-not-array",
      "clients",
      "`clients` must be a non-empty array of `{ url }` mappings.",
    );
    return;
  }
  info.clients = clients.length;

  const seenUrls = new Map<string, number>();
  clients.forEach((entry, i) => {
    const base = `clients[${i}]`;
    if (!isRecord(entry)) {
      pushIssue(
        issues,
        "error",
        "client-not-mapping",
        base,
        "Client entry must be a mapping with a `url`.",
      );
      return;
    }
    const url = entry.url;
    if (url === undefined) {
      pushIssue(
        issues,
        "error",
        "client-missing-url",
        `${base}.url`,
        `Client entry is missing required \`${CLIENT_REQUIRED_URL}\`.`,
      );
      return;
    }
    if (typeof url !== "string" || url.length === 0) {
      pushIssue(
        issues,
        "error",
        "client-url-invalid",
        `${base}.url`,
        "`url` must be a non-empty string.",
      );
      return;
    }
    if (!isValidHttpUrl(url)) {
      pushIssue(
        issues,
        "error",
        "client-url-not-http",
        `${base}.url`,
        `URL "${url}" is not a valid http(s) URL.`,
      );
    }
    const prev = seenUrls.get(url);
    if (prev !== undefined) {
      pushIssue(
        issues,
        "warning",
        "duplicate-client-url",
        `${base}.url`,
        `Duplicate of clients[${prev}] (same url).`,
      );
    } else {
      seenUrls.set(url, i);
    }
  });
}

function hasDiscovery(stage: Record<string, unknown>): boolean {
  const keys = [
    "static_configs",
    "file_sd_configs",
    "kubernetes_sd_configs",
    "docker_sd_configs",
    "journal",
    "syslog",
    "windows_events",
    "gcp_sd_configs",
    "gcplog",
    "heroku_drain",
  ];
  return keys.some((k) => stage[k] !== undefined);
}

function checkPipelineStages(
  stages: unknown,
  basePath: string,
  issues: Issue[],
  counter: { value: number },
): void {
  if (stages === undefined) return;
  if (!Array.isArray(stages)) {
    pushIssue(
      issues,
      "error",
      "pipeline-stages-not-array",
      basePath,
      "`pipeline_stages` must be an array of stage mappings.",
    );
    return;
  }
  stages.forEach((stage, i) => {
    const base = `${basePath}[${i}]`;
    counter.value += 1;
    if (!isRecord(stage)) {
      pushIssue(
        issues,
        "error",
        "stage-not-mapping",
        base,
        "Pipeline stage must be a mapping with exactly one stage key.",
      );
      return;
    }
    const keys = Object.keys(stage);
    if (keys.length === 0) {
      pushIssue(
        issues,
        "error",
        "stage-empty",
        base,
        "Pipeline stage has no key.",
      );
      return;
    }
    if (keys.length > 1) {
      pushIssue(
        issues,
        "warning",
        "stage-multiple-keys",
        base,
        `Pipeline stage has multiple keys (${keys.join(", ")}); only one stage per entry is expected.`,
      );
    }
    const key = keys[0]!;
    if (!KNOWN_STAGES.has(key)) {
      const alias = STAGE_ALIASES[key];
      if (alias) {
        pushIssue(
          issues,
          "warning",
          "unknown-stage-key",
          `${base}.${key}`,
          `Unknown stage key "${key}"; did you mean "${alias}"?`,
        );
      } else {
        pushIssue(
          issues,
          "warning",
          "unknown-stage-key",
          `${base}.${key}`,
          `Unknown stage key "${key}". Known stages: ${Array.from(KNOWN_STAGES).sort().join(", ")}.`,
        );
      }
    }

    const cfg = stage[key];
    if (key === "regex") {
      if (!isRecord(cfg) || typeof cfg.expression !== "string") {
        pushIssue(
          issues,
          "error",
          "regex-missing-expression",
          `${base}.regex.expression`,
          "`regex` stage requires `expression` (string).",
        );
      }
    } else if (key === "replace") {
      if (!isRecord(cfg) || typeof cfg.expression !== "string") {
        pushIssue(
          issues,
          "error",
          "replace-missing-expression",
          `${base}.replace.expression`,
          "`replace` stage requires `expression` (string).",
        );
      }
      if (!isRecord(cfg) || typeof cfg.replace !== "string") {
        pushIssue(
          issues,
          "error",
          "replace-missing-replace",
          `${base}.replace.replace`,
          "`replace` stage requires `replace` (string).",
        );
      }
    } else if (key === "timestamp") {
      if (!isRecord(cfg) || typeof cfg.source !== "string") {
        pushIssue(
          issues,
          "error",
          "timestamp-missing-source",
          `${base}.timestamp.source`,
          "`timestamp` stage requires `source` (string).",
        );
      }
    } else if (key === "match") {
      if (!isRecord(cfg) || typeof cfg.selector !== "string") {
        pushIssue(
          issues,
          "error",
          "match-missing-selector",
          `${base}.match.selector`,
          "`match` stage requires `selector` (string).",
        );
      }
      if (isRecord(cfg)) {
        checkPipelineStages(cfg.stages, `${base}.match.stages`, issues, counter);
      }
    } else if (key === "json" || key === "labels" || key === "output") {
      // No required fields; expressions optional.
    }
  });
}

function checkScrapeConfigs(
  doc: Record<string, unknown>,
  issues: Issue[],
  info: Info,
): void {
  const configs = doc.scrape_configs;
  if (configs === undefined) {
    pushIssue(
      issues,
      "error",
      "missing-scrape-configs",
      "scrape_configs",
      "Missing required `scrape_configs` array.",
    );
    return;
  }
  if (!Array.isArray(configs) || configs.length === 0) {
    pushIssue(
      issues,
      "error",
      "scrape-configs-not-array",
      "scrape_configs",
      "`scrape_configs` must be a non-empty array.",
    );
    return;
  }
  info.scrapeConfigs = configs.length;

  const counter = { value: 0 };
  const targetKeys = new Set<string>();

  configs.forEach((cfg, i) => {
    const base = `scrape_configs[${i}]`;
    if (!isRecord(cfg)) {
      pushIssue(
        issues,
        "error",
        "scrape-config-not-mapping",
        base,
        "Scrape config must be a mapping.",
      );
      return;
    }
    if (typeof cfg.job_name !== "string" || cfg.job_name.length === 0) {
      pushIssue(
        issues,
        "error",
        "missing-job-name",
        `${base}.job_name`,
        "Scrape config requires a non-empty `job_name`.",
      );
    }
    if (!hasDiscovery(cfg)) {
      pushIssue(
        issues,
        "warning",
        "scrape-config-no-discovery",
        base,
        "Scrape config has no discovery block (static_configs, file_sd_configs, kubernetes_sd_configs, etc.).",
      );
    }

    const staticConfigs = cfg.static_configs;
    if (staticConfigs !== undefined) {
      if (!Array.isArray(staticConfigs)) {
        pushIssue(
          issues,
          "error",
          "static-configs-not-array",
          `${base}.static_configs`,
          "`static_configs` must be an array.",
        );
      } else {
        staticConfigs.forEach((sc, j) => {
          const sbase = `${base}.static_configs[${j}]`;
          if (!isRecord(sc)) {
            pushIssue(
              issues,
              "error",
              "static-config-not-mapping",
              sbase,
              "`static_configs` entry must be a mapping.",
            );
            return;
          }
          const targets = sc.targets;
          if (!Array.isArray(targets) || targets.length === 0) {
            pushIssue(
              issues,
              "error",
              "static-config-no-targets",
              `${sbase}.targets`,
              "`static_configs` entry requires a non-empty `targets` array.",
            );
          } else {
            targets.forEach((t) => {
              if (typeof t === "string" && t.length > 0) {
                targetKeys.add(t);
              }
            });
          }
          if (sc.labels === undefined) {
            pushIssue(
              issues,
              "warning",
              "static-config-no-labels",
              `${sbase}.labels`,
              "No `labels` block; consider adding `__path__` and job labels for filtering.",
            );
          } else if (!isRecord(sc.labels)) {
            pushIssue(
              issues,
              "error",
              "static-config-labels-not-mapping",
              `${sbase}.labels`,
              "`labels` must be a mapping.",
            );
          }
        });
      }
    }

    checkPipelineStages(
      cfg.pipeline_stages,
      `${base}.pipeline_stages`,
      issues,
      counter,
    );
  });

  info.pipelineStages = counter.value;
  info.targetKeys = Array.from(targetKeys).sort();
}

export function validatePromtailConfig(input: string): ValidateResult {
  const issues: Issue[] = [];
  const info = emptyInfo();
  const emptySummary: Summary = { errors: 0, warnings: 0 };

  if (typeof input !== "string" || input.trim().length === 0) {
    return {
      valid: true,
      parseError: null,
      issues,
      summary: emptySummary,
      info,
    };
  }

  if (new TextEncoder().encode(input).length > MAX_INPUT_BYTES) {
    return {
      valid: false,
      parseError: `Input exceeds ${MAX_INPUT_BYTES} bytes. Reduce size and try again.`,
      issues,
      summary: emptySummary,
      info,
    };
  }

  let docs: ReturnType<typeof parseAllDocuments>;
  try {
    docs = parseAllDocuments(input, { prettyErrors: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse YAML.";
    return {
      valid: false,
      parseError: message,
      issues,
      summary: emptySummary,
      info,
    };
  }

  if (docs.length > 1) {
    pushIssue(
      issues,
      "error",
      "multiple-documents",
      "",
      `Promtail config must be a single YAML document; found ${docs.length}.`,
    );
    return {
      valid: false,
      parseError: null,
      issues,
      summary: {
        errors: issues.filter((x) => x.severity === "error").length,
        warnings: issues.filter((x) => x.severity === "warning").length,
      },
      info,
    };
  }

  const doc = docs[0];
  if (!doc) {
    return {
      valid: true,
      parseError: null,
      issues,
      summary: emptySummary,
      info,
    };
  }

  const firstErr = doc.errors && doc.errors[0];
  if (firstErr) {
    pushIssue(issues, "error", "yaml-parse-error", "", firstErr.message);
    return {
      valid: false,
      parseError: firstErr.message,
      issues,
      summary: {
        errors: issues.filter((x) => x.severity === "error").length,
        warnings: issues.filter((x) => x.severity === "warning").length,
      },
      info,
    };
  }

  const value: unknown = doc.toJS({ maxAliasCount: 100 });

  if (value === null || value === undefined) {
    return {
      valid: true,
      parseError: null,
      issues,
      summary: emptySummary,
      info,
    };
  }

  if (!isRecord(value)) {
    pushIssue(
      issues,
      "error",
      "document-not-mapping",
      "",
      "Promtail config must be a mapping (object) at the top level.",
    );
    return {
      valid: false,
      parseError: null,
      issues,
      summary: {
        errors: issues.filter((x) => x.severity === "error").length,
        warnings: issues.filter((x) => x.severity === "warning").length,
      },
      info,
    };
  }

  checkTopLevelDeprecated(value, issues);
  checkServer(value, issues, info);
  checkPositions(value, issues, info);
  checkClients(value, issues, info);
  checkScrapeConfigs(value, issues, info);

  const summary: Summary = {
    errors: issues.filter((x) => x.severity === "error").length,
    warnings: issues.filter((x) => x.severity === "warning").length,
  };

  return {
    valid: summary.errors === 0,
    parseError: null,
    issues,
    summary,
    info,
  };
}
