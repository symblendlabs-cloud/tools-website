// src/tools/wasm-module-inspector-browser/__tests__/inspector.test.ts

import { describe, expect, it } from "vitest";
import {
  diagnosticCounts,
  inspectWasm,
  knownSectionByteTotal,
  sectionToRow,
} from "../inspector";
import { MAX_FILE_BYTES } from "../types";

function bytes(...parts: Array<number[] | Uint8Array>): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const MAGIC = [0x00, 0x61, 0x73, 0x6d];
const V1 = [0x01, 0x00, 0x00, 0x00];

function leb(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function withSection(id: number, payload: number[] | Uint8Array): Uint8Array {
  return bytes(MAGIC, V1, [id], leb(payload.length), payload);
}

describe("inspectWasm — size guard", () => {
  it("rejects files over MAX_FILE_BYTES", () => {
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    const r = inspectWasm(big);
    expect(r.ok).toBe(false);
    expect(r.sections).toHaveLength(0);
    expect(r.diagnostics).toHaveLength(1);
    expect(r.diagnostics[0]?.code).toBe("file-too-large");
  });

  it("uses originalByteLength when provided for rejected files", () => {
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    const r = inspectWasm(big, { originalByteLength: 999_999_999 });
    expect(r.header.byteLength).toBe(999_999_999);
  });

  it("passes through a valid minimal module", () => {
    const r = inspectWasm(bytes(MAGIC, V1));
    expect(r.ok).toBe(true);
    expect(r.header.version).toBe(1);
  });
});

describe("sectionToRow", () => {
  it("formats summary values and flags overrun", () => {
    const payload = bytes(leb(0));
    const r = inspectWasm(withSection(1, payload));
    const row = sectionToRow(r.sections[0]!);
    expect(row.name).toBe("type");
    expect(row.overrun).toBe(false);
    const countEntry = row.summaryEntries.find(([k]) => k === "count");
    expect(countEntry).toBeDefined();
    expect(countEntry?.[1]).toBe("0");
  });

  it("formats null as em dash", () => {
    const badName = [0xff, 0xfe];
    const payload = bytes(leb(badName.length), badName, [0x00]);
    const r = inspectWasm(withSection(0, payload));
    const row = sectionToRow(r.sections[0]!);
    const nameEntry = row.summaryEntries.find(([k]) => k === "name");
    expect(nameEntry?.[1]).toBe("\u2014");
  });
});

describe("knownSectionByteTotal", () => {
  it("sums only known sections", () => {
    const module = bytes(
      MAGIC,
      V1,
      [0x01],
      leb(1),
      bytes(leb(0)),
      [0x00],
      leb(1),
      [0x61],
    );
    const r = inspectWasm(module);
    const total = knownSectionByteTotal(r.sections);
    // Type section: 1 byte id + 1 byte size + 1 byte payload = 3.
    expect(total).toBe(3);
  });
});

describe("diagnosticCounts", () => {
  it("counts by severity", () => {
    const counts = diagnosticCounts([
      { code: "a", severity: "error", message: "", offset: null },
      { code: "b", severity: "warning", message: "", offset: null },
      { code: "c", severity: "warning", message: "", offset: null },
      { code: "d", severity: "info", message: "", offset: null },
    ]);
    expect(counts).toEqual({ error: 1, warning: 2, info: 1 });
  });
});