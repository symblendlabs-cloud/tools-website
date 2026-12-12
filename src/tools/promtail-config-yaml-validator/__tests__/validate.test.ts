import { describe, it, expect } from "vitest";
import { validatePromtailConfig } from "../validate";

const VALID = [
  "server:",
  "  http_listen_port: 9080",
  "positions:",
  "  filename: /var/log/positions.yaml",
  "clients:",
  "  - url: http://loki:3100/loki/api/v1/push",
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
  "          expression: '^(?P<time>\\\\S+)'",
  "      - timestamp:",
  "          source: time",
  "      - labels:",
  "          level:",
].join("\n");

describe("validatePromtailConfig", () => {
  it("returns valid empty result for empty input", () => {
    const r = validatePromtailConfig("");
    expect(r.valid).toBe(true);
    expect(r.parseError).toBeNull();
    expect(r.issues).toEqual([]);
    expect(r.summary).toEqual({ errors: 0, warnings: 0 });
  });

  it("returns valid empty result for whitespace-only input", () => {
    const r = validatePromtailConfig("   \n\t  ");
    expect(r.valid).toBe(true);
    expect(r.issues).toEqual([]);
  });

  it("accepts a full valid config", () => {
    const r = validatePromtailConfig(VALID);
    expect(r.parseError).toBeNull();
    expect(r.valid).toBe(true);
    expect(r.summary.errors).toBe(0);
    expect(r.info.clients).toBe(1);
    expect(r.info.scrapeConfigs).toBe(1);
    expect(r.info.positionsFile).toBe("/var/log/positions.yaml");
    expect(r.info.serverHttpPort).toBe(9080);
    expect(r.info.pipelineStages).toBe(3);
    expect(r.info.targetKeys).toContain("localhost");
  });

  it("flags missing clients", () => {
    const r = validatePromtailConfig("scrape_configs: []\n");
    expect(r.summary.errors).toBeGreaterThan(0);
    expect(r.issues.map((i) => i.code)).toContain("missing-clients");
  });

  it("flags missing scrape_configs", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/loki/api/v1/push\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("missing-scrape-configs");
  });

  it("errors on deprecated top-level client", () => {
    const r = validatePromtailConfig(
      "client:\n  url: http://loki:3100/loki/api/v1/push\nclients:\n  - url: http://loki:3100/loki/api/v1/push\nscrape_configs:\n  - job_name: x\n",
    );
    const issue = r.issues.find((i) => i.code === "deprecated-field");
    expect(issue?.severity).toBe("error");
    expect(issue?.path).toBe("client");
  });

  it("errors on deprecated target_config", () => {
    const r = validatePromtailConfig(
      "target_config:\n  sync_period: 5s\nclients:\n  - url: http://loki:3100/loki/api/v1/push\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("deprecated-field");
  });

  it("errors when client url is not http(s)", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: ftp://loki:3100\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("client-url-not-http");
  });

  it("errors when client entry lacks url", () => {
    const r = validatePromtailConfig(
      "clients:\n  - {}\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("client-missing-url");
  });

  it("warns on duplicate client urls", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("duplicate-client-url");
  });

  it("errors when scrape config lacks job_name", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - static_configs:\n      - targets:\n          - localhost\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("missing-job-name");
  });

  it("warns when scrape config has no discovery", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain(
      "scrape-config-no-discovery",
    );
  });

  it("errors when static_configs entry lacks targets", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    static_configs:\n      - labels:\n          a: b\n",
    );
    expect(r.issues.map((i) => i.code)).toContain(
      "static-config-no-targets",
    );
  });

  it("warns on missing labels in static_configs entry", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    static_configs:\n      - targets:\n          - localhost\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("static-config-no-labels");
  });

  it("warns on unknown stage key with alias suggestion", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    pipeline_stages:\n      - regexp:\n          expression: 'x'\n",
    );
    const issue = r.issues.find((i) => i.code === "unknown-stage-key");
    expect(issue?.severity).toBe("warning");
    expect(issue?.message).toContain("regex");
  });

  it("errors when regex stage lacks expression", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    pipeline_stages:\n      - regex: {}\n",
    );
    expect(r.issues.map((i) => i.code)).toContain(
      "regex-missing-expression",
    );
  });

  it("errors when replace stage lacks replace", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    pipeline_stages:\n      - replace:\n          expression: 'x'\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("replace-missing-replace");
  });

  it("errors when timestamp stage lacks source", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    pipeline_stages:\n      - timestamp: {}\n",
    );
    expect(r.issues.map((i) => i.code)).toContain(
      "timestamp-missing-source",
    );
  });

  it("errors when match stage lacks selector", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    pipeline_stages:\n      - match:\n          stages: []\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("match-missing-selector");
  });

  it("recurses into match.stages", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n    pipeline_stages:\n      - match:\n          selector: '{app=\"x\"}'\n          stages:\n            - regex: {}\n",
    );
    expect(r.issues.map((i) => i.code)).toContain(
      "regex-missing-expression",
    );
  });

  it("warns when server port is 0", () => {
    const r = validatePromtailConfig(
      "server:\n  http_listen_port: 0\nclients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("server-disabled");
  });

  it("errors when server port is not integer", () => {
    const r = validatePromtailConfig(
      "server:\n  http_listen_port: 'nine'\nclients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain(
      "server-port-not-integer",
    );
  });

  it("warns when positions block missing", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("missing-positions");
  });

  it("warns when positions.filename missing", () => {
    const r = validatePromtailConfig(
      "positions: {}\nclients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.issues.map((i) => i.code)).toContain(
      "missing-positions-filename",
    );
  });

  it("errors on multi-document input", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n---\nfoo: bar\n",
    );
    expect(r.issues.map((i) => i.code)).toContain("multiple-documents");
    expect(r.valid).toBe(false);
  });

  it("errors when top-level is not a mapping", () => {
    const r = validatePromtailConfig("- one\n- two\n");
    expect(r.issues.map((i) => i.code)).toContain("document-not-mapping");
  });

  it("returns parseError on malformed YAML", () => {
    const r = validatePromtailConfig("a: 'unterminated\n");
    expect(r.parseError).not.toBeNull();
    expect(r.valid).toBe(false);
  });

  it("handles BOM at start", () => {
    const r = validatePromtailConfig("\uFEFF" + VALID);
    expect(r.parseError).toBeNull();
    expect(r.info.clients).toBe(1);
  });

  it("handles CRLF line endings", () => {
    const r = validatePromtailConfig(VALID.replace(/\n/g, "\r\n"));
    expect(r.info.clients).toBe(1);
    expect(r.info.scrapeConfigs).toBe(1);
  });

  it("rejects input over size limit", () => {
    const big = "clients:\n  - url: http://loki:3100/x\n# " + "x".repeat(1_000_100);
    const r = validatePromtailConfig(big);
    expect(r.parseError).not.toBeNull();
    expect(r.valid).toBe(false);
  });

  it("marks valid=false when errors present", () => {
    const r = validatePromtailConfig("kind: Pod\n");
    expect(r.valid).toBe(false);
    expect(r.summary.errors).toBeGreaterThan(0);
  });

  it("counts warnings separately from errors", () => {
    const r = validatePromtailConfig(
      "clients:\n  - url: http://loki:3100/x\nscrape_configs:\n  - job_name: x\n",
    );
    expect(r.summary.errors).toBe(0);
    expect(r.summary.warnings).toBeGreaterThan(0);
    expect(r.valid).toBe(true);
  });
});
