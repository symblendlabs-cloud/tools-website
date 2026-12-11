import { describe, it, expect } from "vitest";
import { validateManifests } from "../validate";

describe("validateManifests", () => {
  it("returns empty result for empty input", () => {
    const r = validateManifests("");
    expect(r.docs).toEqual([]);
    expect(r.summary.documents).toBe(0);
    expect(r.parseError).toBeNull();
  });

  it("returns empty result for whitespace-only input", () => {
    const r = validateManifests("   \n\t  ");
    expect(r.docs).toEqual([]);
    expect(r.summary.documents).toBe(0);
  });

  it("parses a single valid Pod as valid", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: Pod",
      "metadata:",
      "  name: demo",
      "spec:",
      "  containers:",
      "    - name: app",
      "      image: nginx:1.25",
      "      resources:",
      "        limits:",
      "          cpu: 100m",
    ].join("\n");
    const r = validateManifests(yaml);
    expect(r.parseError).toBeNull();
    expect(r.summary.documents).toBe(1);
    const d = r.docs[0]!;
    expect(d.kind).toBe("Pod");
    expect(d.name).toBe("demo");
    expect(d.status).toBe("valid");
  });

    it("flags missing apiVersion and metadata as errors", () => {
    const yaml = "kind: Pod\n";
    const r = validateManifests(yaml);
    const d = r.docs[0]!;
    expect(d.status).toBe("error");
    const codes = d.issues.map((x) => x.code);
    expect(codes).toContain("missing-apiVersion");
    expect(codes).toContain("missing-metadata");
  });

  it("flags metadata without name as missing-name", () => {
    const yaml = "apiVersion: v1\nkind: ConfigMap\nmetadata: {}\n";
    const r = validateManifests(yaml);
    const d = r.docs[0]!;
    expect(d.status).toBe("error");
    const codes = d.issues.map((x) => x.code);
    expect(codes).toContain("missing-name");
  });

  it("flags document that is not a mapping", () => {
    const r = validateManifests("- one\n- two\n");
    expect(r.docs[0]!.status).toBe("error");
    expect(r.docs[0]!.issues[0]!.code).toBe("document-not-mapping");
  });

  it("parses multi-document YAML", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: ConfigMap",
      "metadata:",
      "  name: a",
      "---",
      "apiVersion: v1",
      "kind: ConfigMap",
      "metadata:",
      "  name: b",
    ].join("\n");
    const r = validateManifests(yaml);
    expect(r.summary.documents).toBe(2);
    expect(r.docs[0]!.name).toBe("a");
    expect(r.docs[1]!.name).toBe("b");
  });

  it("warns on duplicate kind/namespace/name", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: ConfigMap",
      "metadata:",
      "  name: dup",
      "---",
      "apiVersion: v1",
      "kind: ConfigMap",
      "metadata:",
      "  name: dup",
    ].join("\n");
    const r = validateManifests(yaml);
    const codes = r.docs[1]!.issues.map((x) => x.code);
    expect(codes).toContain("duplicate-document");
  });

  it("warns on deprecated apiVersion", () => {
    const yaml = [
      "apiVersion: extensions/v1beta1",
      "kind: Deployment",
      "metadata:",
      "  name: old",
    ].join("\n");
    const r = validateManifests(yaml);
    const codes = r.docs[0]!.issues.map((x) => x.code);
    expect(codes).toContain("deprecated-apiVersion");
  });

  it("warns when cluster-scoped kind sets namespace", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: Namespace",
      "metadata:",
      "  name: ns1",
      "  namespace: other",
    ].join("\n");
    const r = validateManifests(yaml);
    const codes = r.docs[0]!.issues.map((x) => x.code);
    expect(codes).toContain("namespace-on-cluster-scoped");
  });

  it("warns on invalid label key", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: ConfigMap",
      "metadata:",
      "  name: c",
      "  labels:",
      '    "Bad Key": x',
    ].join("\n");
    const r = validateManifests(yaml);
    const codes = r.docs[0]!.issues.map((x) => x.code);
    expect(codes).toContain("invalid-label-key");
  });

  it("warns on container image without tag", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: Pod",
      "metadata:",
      "  name: p",
      "spec:",
      "  containers:",
      "    - name: app",
      "      image: nginx",
    ].join("\n");
    const r = validateManifests(yaml);
    const codes = r.docs[0]!.issues.map((x) => x.code);
    expect(codes).toContain("container-image-no-tag");
    expect(codes).toContain("container-no-resources");
  });

  it("errors on container missing name and image", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: Pod",
      "metadata:",
      "  name: p",
      "spec:",
      "  containers:",
      "    - {}",
    ].join("\n");
    const r = validateManifests(yaml);
    const codes = r.docs[0]!.issues.map((x) => x.code);
    expect(codes).toContain("container-missing-name");
    expect(codes).toContain("container-missing-image");
  });

  it("warns on Secret with both data and stringData", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: Secret",
      "metadata:",
      "  name: s",
      "type: Opaque",
      "data:",
      "  a: YQ==",
      "stringData:",
      "  b: c",
    ].join("\n");
    const r = validateManifests(yaml);
    const codes = r.docs[0]!.issues.map((x) => x.code);
    expect(codes).toContain("secret-data-and-stringData");
  });

  it("flags yaml-parse-error for malformed document", () => {
    const r = validateManifests("a: 'unterminated\n");
    const hasParseIssue =
      r.parseError !== null ||
      r.docs.some((d) => d.issues.some((x) => x.code === "yaml-parse-error"));
    expect(hasParseIssue).toBe(true);
  });

  it("flags yaml-parse-error on individual doc", () => {
    const r = validateManifests("foo: [1, 2\n");
    const hasParseIssue =
      r.parseError !== null ||
      r.docs.some((d) => d.issues.some((x) => x.code === "yaml-parse-error"));
    expect(hasParseIssue).toBe(true);
  });

  it("strips BOM at start", () => {
    const yaml = "\uFEFFapiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: bom\n";
    const r = validateManifests(yaml);
    expect(r.summary.documents).toBe(1);
    expect(r.docs[0]!.name).toBe("bom");
  });

  it("handles CRLF line endings", () => {
    const yaml = "apiVersion: v1\r\nkind: ConfigMap\r\nmetadata:\r\n  name: crlf\r\n";
    const r = validateManifests(yaml);
    expect(r.docs[0]!.name).toBe("crlf");
  });

  it("rejects input over size limit", () => {
    const big = "a: " + "x".repeat(1_000_100);
    const r = validateManifests(big);
    expect(r.parseError).not.toBeNull();
    expect(r.docs).toEqual([]);
  });

  it("summary counts errors and warnings", () => {
    const yaml = [
      "apiVersion: v1",
      "kind: Pod",
      "metadata:",
      "  name: p",
      "spec:",
      "  containers:",
      "    - name: app",
      "      image: nginx",
    ].join("\n");
    const r = validateManifests(yaml);
    expect(r.summary.warnings).toBeGreaterThanOrEqual(2);
    expect(r.summary.errors).toBe(0);
  });
});