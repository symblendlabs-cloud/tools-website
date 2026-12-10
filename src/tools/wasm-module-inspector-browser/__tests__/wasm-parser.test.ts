// src/tools/wasm-module-inspector-browser/__tests__/wasm-parser.test.ts

import { describe, expect, it } from "vitest";
import { parseWasmModule } from "../wasm-parser";

// ---------------------------------------------------------------------------
// Fixture builders
// ---------------------------------------------------------------------------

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

/** Encode an unsigned LEB128 (u32 range, small values only). */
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

/** Header only, no sections. */
function headerOnly(): Uint8Array {
  return bytes(MAGIC, V1);
}

/** Header + one section: id + LEB(size) + payload. */
function withSection(id: number, payload: number[] | Uint8Array): Uint8Array {
  return bytes(MAGIC, V1, [id], leb(payload.length), payload);
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

describe("header", () => {
  it("accepts a minimal header-only module", () => {
    const r = parseWasmModule(headerOnly());
    expect(r.header.magicValid).toBe(true);
    expect(r.header.version).toBe(1);
    expect(r.header.versionValid).toBe(true);
    expect(r.header.byteLength).toBe(8);
    expect(r.sections).toHaveLength(0);
    expect(r.ok).toBe(true);
  });

  it("flags wrong magic", () => {
    const r = parseWasmModule(bytes([0x7f, 0x45, 0x4c, 0x46], V1));
    expect(r.header.magicValid).toBe(false);
    expect(r.ok).toBe(false);
    expect(r.diagnostics.some((d) => d.code === "wrong-magic")).toBe(true);
  });

  it("flags empty input", () => {
    const r = parseWasmModule(new Uint8Array(0));
    expect(r.header.magicValid).toBe(false);
    expect(r.header.byteLength).toBe(0);
    expect(r.ok).toBe(false);
  });

  it("flags truncation after magic", () => {
    const r = parseWasmModule(bytes(MAGIC));
    expect(r.header.magicValid).toBe(true);
    expect(r.header.version).toBeNull();
    expect(r.diagnostics.some((d) => d.code === "truncated-version")).toBe(true);
  });

  it("flags unsupported version", () => {
    const r = parseWasmModule(bytes(MAGIC, [0x02, 0x00, 0x00, 0x00]));
    expect(r.header.magicValid).toBe(true);
    expect(r.header.version).toBe(2);
    expect(r.header.versionValid).toBe(false);
    expect(r.diagnostics.some((d) => d.code === "unsupported-version")).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------
// Section table
// ---------------------------------------------------------------------------

describe("section table", () => {
  it("reads a single type section with byte ranges", () => {
    // type section: vec of 1 functype (0x60) with 0 params, 0 results.
    const payload = bytes(leb(1), [0x60, 0x00, 0x00]);
    const module = withSection(1, payload);
    const r = parseWasmModule(module);
    expect(r.ok).toBe(true);
    expect(r.sections).toHaveLength(1);
    const s = r.sections[0]!;
    expect(s.id).toBe(1);
    expect(s.name).toBe("type");
    expect(s.custom).toBe(false);
    expect(s.start).toBe(8);
    expect(s.end).toBe(8 + 1 + 1 + payload.length);
    expect(s.payloadSize).toBe(payload.length);
    expect(s.declaredSize).toBe(payload.length);
    expect(s.summary.count).toBe(1);
  });

  it("keeps multiple sections with correct indexes", () => {
    const t = withSection(1, bytes(leb(0)));
    const f = withSection(3, bytes(leb(0)));
    const module = bytes(t, f.subarray(8)); // append section 3 after section 1
    const r = parseWasmModule(module);
    expect(r.sections.map((s) => s.id)).toEqual([1, 3]);
    expect(r.sections.map((s) => s.index)).toEqual([0, 1]);
  });

  it("decodes the start section function index", () => {
    const r = parseWasmModule(withSection(8, leb(42)));
    expect(r.sections[0]!.name).toBe("start");
    expect(r.sections[0]!.summary.startFunction).toBe(42);
  });

  it("labels unknown section ids", () => {
    const r = parseWasmModule(withSection(99, [0x00]));
    const s = r.sections[0]!;
    expect(s.name).toBe("unknown(99)");
    expect(s.custom).toBe(true);
    expect(s.sectionDiagnostics.some((d) => d.code === "unknown-section-id")).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------
// Custom sections
// ---------------------------------------------------------------------------

describe("custom sections", () => {
  it("extracts a UTF-8 custom name", () => {
    const name = "my.custom";
    const nameBytes = Array.from(new TextEncoder().encode(name));
    const content = [0xde, 0xad];
    const payload = bytes(leb(nameBytes.length), nameBytes, content);
    const r = parseWasmModule(withSection(0, payload));
    const s = r.sections[0]!;
    expect(s.custom).toBe(true);
    expect(s.customName).toBe(name);
    expect(s.summary.contentLength).toBe(content.length);
  });

  it("allows repeated custom sections", () => {
    const p1 = bytes(leb(1), [0x61], [0x01]);
    const p2 = bytes(leb(1), [0x62], [0x02]);
    const module = bytes(withSection(0, p1), withSection(0, p2).subarray(8));
    const r = parseWasmModule(module);
    expect(r.sections).toHaveLength(2);
    expect(r.diagnostics.some((d) => d.code === "duplicate-section")).toBe(false);
  });

  it("marks invalid UTF-8 custom name with name=null", () => {
    const badName = [0xff, 0xfe];
    const payload = bytes(leb(badName.length), badName, [0x00]);
    const r = parseWasmModule(withSection(0, payload));
    expect(r.sections[0]!.summary.name).toBeNull();
    expect(r.sections[0]!.summary.nameUtf8Valid).toBe(false);
    expect(r.sections[0]!.customName).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Structural diagnostics
// ---------------------------------------------------------------------------

describe("diagnostics", () => {
  it("flags duplicate known sections", () => {
    const p = bytes(leb(0));
    const module = bytes(withSection(1, p), withSection(1, p).subarray(8));
    const r = parseWasmModule(module);
    const dup = r.diagnostics.filter((d) => d.code === "duplicate-section");
    expect(dup).toHaveLength(1);
    expect(r.ok).toBe(false);
  });

  it("flags section overrun and stops", () => {
    // Declares 10 bytes but only 2 present.
    const module = bytes(MAGIC, V1, [0x01], leb(10), [0x00, 0x00]);
    const r = parseWasmModule(module);
    expect(r.diagnostics.some((d) => d.code === "section-overrun")).toBe(true);
    expect(r.ok).toBe(false);
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0]!.payloadSize).toBe(2);
    expect(r.sections[0]!.declaredSize).toBe(10);
  });

  it("flags truncated section header", () => {
    // id byte present, size LEB truncated.
    const module = bytes(MAGIC, V1, [0x01, 0x80]);
    const r = parseWasmModule(module);
    expect(
      r.diagnostics.some((d) => d.code === "truncated-section-header"),
    ).toBe(true);
    expect(r.ok).toBe(false);
  });

  it("ok is true when only warnings exist", () => {
    const r = parseWasmModule(withSection(99, [0x00]));
    expect(r.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// LEB128 edge cases
// ---------------------------------------------------------------------------

describe("LEB128", () => {
  it("reads multi-byte LEB128 section sizes", () => {
    // Payload of 200 bytes forces a 2-byte LEB size.
    const payload = new Uint8Array(200);
    payload[0] = 0x7f; // just some byte
    const module = bytes(MAGIC, V1, [0x0b], leb(200), payload);
    const r = parseWasmModule(module);
    expect(r.sections[0]!.declaredSize).toBe(200);
    expect(r.sections[0]!.payloadSize).toBe(200);
  });

  it("fails on LEB128 that never terminates within 5 bytes", () => {
    // Five continuation bytes → invalid.
    const module = bytes(MAGIC, V1, [0x01, 0x80, 0x80, 0x80, 0x80, 0x80]);
    const r = parseWasmModule(module);
    expect(
      r.diagnostics.some((d) => d.code === "truncated-section-header"),
    ).toBe(true);
  });
});