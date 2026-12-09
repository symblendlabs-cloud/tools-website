// src/tools/nats-subject-permission-tester/exporters.ts

import { DECISION_LABELS } from "./schema";
import type {
  CandidateResult,
  ProbeResult,
} from "./types";

export const MIME = {
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
} as const;

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildMatrixCsv(results: readonly CandidateResult[]): string {
  const header = ["subject", "publish", "subscribe"];
  const rows: string[] = [header.join(",")];
  for (const r of results) {
    rows.push(
      [
        csvCell(r.subject),
        csvCell(DECISION_LABELS[r.pub]),
        csvCell(DECISION_LABELS[r.sub]),
      ].join(","),
    );
  }
  return rows.join("\r\n") + "\r\n";
}

export function buildMatrixJson(results: readonly CandidateResult[]): string {
  return JSON.stringify(
    {
      version: 1,
      generatedAt: new Date().toISOString(),
      results: results.map((r) => ({
        subject: r.subject,
        publish: r.pub,
        subscribe: r.sub,
        publishReasons: r.pubReasons,
        subscribeReasons: r.subReasons,
      })),
    },
    null,
    2,
  );
}

export function buildProbeJson(probe: ProbeResult): string {
  const map = (list: ProbeResult["pubAllow"]) =>
    list.map((p) => ({
      pattern: p.pattern,
      matched: p.matched,
      truncated: p.truncated,
    }));
  return JSON.stringify(
    {
      version: 1,
      generatedAt: new Date().toISOString(),
      publishAllow: map(probe.pubAllow),
      publishDeny: map(probe.pubDeny),
      subscribeAllow: map(probe.subAllow),
      subscribeDeny: map(probe.subDeny),
    },
    null,
    2,
  );
}

export function buildProbeText(probe: ProbeResult): string {
  const lines: string[] = [];
  const dump = (label: string, list: ProbeResult["pubAllow"]) => {
    if (list.length === 0) return;
    lines.push(`# ${label}`);
    for (const p of list) {
      lines.push(`${p.pattern}${p.truncated ? " (truncated)" : ""}`);
      for (const m of p.matched) lines.push(`  ${m}`);
    }
    lines.push("");
  };
  dump("publish allow", probe.pubAllow);
  dump("publish deny", probe.pubDeny);
  dump("subscribe allow", probe.subAllow);
  dump("subscribe deny", probe.subDeny);
  return lines.join("\n");
}

export function downloadBlob(filename: string, mime: string, data: string): void {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}