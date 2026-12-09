// src/tools/nats-subject-permission-tester/__tests__/exporters.test.ts

import { describe, expect, it } from "vitest";

import {
  MIME,
  buildMatrixCsv,
  buildMatrixJson,
  buildProbeJson,
  buildProbeText,
} from "../exporters";
import type { CandidateResult, ProbeResult } from "../types";

const results: CandidateResult[] = [
  {
    subject: "orders.create",
    pub: "allow",
    sub: "none",
    pubReasons: ["allow-list match"],
    subReasons: ["no allow or deny match"],
  },
  {
    subject: 'has,comma "and quote"',
    pub: "deny",
    sub: "deny",
    pubReasons: ["deny-list match", "no allow match"],
    subReasons: ["deny-list match"],
  },
];

describe("MIME", () => {
  it("exposes csv + json mime types", () => {
    expect(MIME.csv).toMatch(/text\/csv/);
    expect(MIME.json).toMatch(/application\/json/);
  });
});

describe("buildMatrixCsv", () => {
  it("emits header + one row per result", () => {
    const csv = buildMatrixCsv(results);
    const lines = csv.split("\r\n").filter((l) => l.length > 0);
    expect(lines[0]).toBe("subject,publish,subscribe");
    expect(lines).toHaveLength(3);
  });

  it("quotes and escapes fields with commas or quotes", () => {
    const second = results[1];
    if (!second) throw new Error("fixture missing");
    const csv = buildMatrixCsv([second]);
    expect(csv).toContain('"has,comma ""and quote"""');
  });
});

describe("buildMatrixJson", () => {
  it("emits valid JSON with version + results", () => {
    const parsed = JSON.parse(buildMatrixJson(results));
    expect(parsed.version).toBe(1);
    expect(parsed.results).toHaveLength(2);
    expect(parsed.results[0].publish).toBe("allow");
    expect(typeof parsed.generatedAt).toBe("string");
  });
});

describe("buildProbeJson", () => {
  it("emits all four lists with pattern/matched/truncated", () => {
    const probe: ProbeResult = {
      pubAllow: [{ pattern: "orders.*", matched: ["orders.create"], truncated: false }],
      pubDeny: [],
      subAllow: [{ pattern: "events.>", matched: ["events.created"], truncated: true }],
      subDeny: [],
    };
    const parsed = JSON.parse(buildProbeJson(probe));
    expect(parsed.publishAllow[0].pattern).toBe("orders.*");
    expect(parsed.subscribeAllow[0].truncated).toBe(true);
  });
});

describe("buildProbeText", () => {
  it("renders headings and indented matches", () => {
    const probe: ProbeResult = {
      pubAllow: [{ pattern: "orders.*", matched: ["orders.create"], truncated: false }],
      pubDeny: [],
      subAllow: [],
      subDeny: [],
    };
    const text = buildProbeText(probe);
    expect(text).toContain("# publish allow");
    expect(text).toContain("orders.*");
    expect(text).toContain("  orders.create");
  });

  it("empty probe -> empty string", () => {
    const empty: ProbeResult = {
      pubAllow: [],
      pubDeny: [],
      subAllow: [],
      subDeny: [],
    };
    expect(buildProbeText(empty)).toBe("");
  });
});