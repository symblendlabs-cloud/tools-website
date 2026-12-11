import { describe, it, expect } from "vitest";
import { parseWorkflow } from "../parse-workflow";

describe("parseWorkflow", () => {
  it("returns error on empty input", () => {
    const r = parseWorkflow("   \n  ");
    expect(r.ok).toBe(false);
    expect(r.error?.message).toMatch(/empty/i);
  });

  it("returns error on invalid YAML", () => {
    const r = parseWorkflow("name: [unclosed\njobs: {");
    expect(r.ok).toBe(false);
    expect(r.error).toBeDefined();
  });

  it("flags non-object top-level", () => {
    const r = parseWorkflow("- a\n- b\n");
    expect(r.ok).toBe(true);
    expect(r.diagnostics?.some((d) => d.code === "not-object")).toBe(true);
  });

  it("parses a minimal valid workflow", () => {
    const src = [
      "name: CI",
      "on: push",
      "jobs:",
      "  build:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - run: echo hi",
    ].join("\n");
    const r = parseWorkflow(src);
    expect(r.ok).toBe(true);
    expect(r.workflow?.name).toBe("CI");
    expect(r.workflow?.jobs).toHaveLength(1);
    const job = r.workflow!.jobs[0]!;
    expect(job.id).toBe("build");
    expect(job.runsOn).toBe("ubuntu-latest");
    expect(job.steps[0]!.run).toBe("echo hi");
  });

  it("summarizes triggers with detail", () => {
    const src = [
      "on:",
      "  push:",
      "    branches: [main, dev]",
      "  schedule:",
      "    - cron: '0 0 * * *'",
      "jobs: {}",
    ].join("\n");
    const r = parseWorkflow(src);
    expect(r.ok).toBe(true);
    const push = r.workflow!.on.find((t) => t.key === "push");
    expect(push?.kind).toBe("push");
    expect(push?.detail).toContain("branches");
    const sched = r.workflow!.on.find((t) => t.key === "schedule");
    expect(sched?.detail).toContain("0 0 * * *");
  });

  it("summarizes matrix", () => {
    const src = [
      "on: push",
      "jobs:",
      "  build:",
      "    runs-on: ubuntu-latest",
      "    strategy:",
      "      matrix:",
      "        os: [linux, mac, win]",
      "        node: [18, 20]",
      "    steps:",
      "      - run: echo",
    ].join("\n");
    const r = parseWorkflow(src);
    expect(r.ok).toBe(true);
    const m = r.workflow!.jobs[0]!.matrix;
    expect(m?.totalCombinations).toBe(6);
    expect(m?.axes).toHaveLength(2);
  });

  it("strips BOM and handles CRLF", () => {
    const src = "\uFEFFname: X\r\non: push\r\njobs: {}\r\n";
    const r = parseWorkflow(src);
    expect(r.ok).toBe(true);
    expect(r.workflow?.name).toBe("X");
  });

  it("reports missing jobs and missing on", () => {
    const r = parseWorkflow("name: X\n");
    expect(r.ok).toBe(true);
    expect(r.diagnostics?.some((d) => d.code === "missing-jobs")).toBe(true);
    expect(r.diagnostics?.some((d) => d.code === "missing-on")).toBe(true);
  });

  it("flags unknown top-level keys", () => {
    const r = parseWorkflow("on: push\njobs: {}\nbogus: 1\n");
    expect(r.ok).toBe(true);
    expect(r.diagnostics?.some((d) => d.code === "unknown-top-key")).toBe(true);
  });
});