import { describe, it, expect } from "vitest";
import { validateModel, hasErrors } from "../validators";
import type { MapModel } from "../types";

function model(maps: MapModel["maps"]): MapModel {
  return { maps };
}

describe("validateModel", () => {
  it("returns no diagnostics for a clean model", () => {
    const d = validateModel(
      model([
        { name: "counts", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 64 },
      ]),
    );
    expect(d).toHaveLength(0);
  });

  it("flags invalid identifier", () => {
    const d = validateModel(
      model([
        { name: "9bad", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 1 },
      ]),
    );
    expect(d.some((x) => x.code === "invalid-identifier")).toBe(true);
    expect(hasErrors(d)).toBe(true);
  });

  it("flags duplicate names", () => {
    const d = validateModel(
      model([
        { name: "m", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 1 },
        { name: "m", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 1 },
      ]),
    );
    expect(d.some((x) => x.code === "duplicate-name")).toBe(true);
  });

  it("warns on missing max_entries for hash", () => {
    const d = validateModel(
      model([
        { name: "m", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" } },
      ]),
    );
    expect(d.some((x) => x.code === "missing-max-entries")).toBe(true);
  });

  it("errors on max_entries <= 0", () => {
    const d = validateModel(
      model([
        { name: "m", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 0 },
      ]),
    );
    expect(d.some((x) => x.code === "invalid-max-entries")).toBe(true);
  });

  it("errors on max_entries > u32 max", () => {
    const d = validateModel(
      model([
        { name: "m", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 0x1_0000_0000 },
      ]),
    );
    expect(d.some((x) => x.code === "max-entries-overflow")).toBe(true);
  });

  it("warns on ringbuf below 4096", () => {
    const d = validateModel(
      model([
        { name: "r", type: "ringbuf", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 512 },
      ]),
    );
    expect(d.some((x) => x.code === "ringbuf-small")).toBe(true);
  });

  it("does not require max_entries for ringbuf", () => {
    const d = validateModel(
      model([
        { name: "r", type: "ringbuf", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 262144 },
      ]),
    );
    expect(d.some((x) => x.code === "missing-max-entries")).toBe(false);
  });

  it("warns on invalid flag identifier", () => {
    const d = validateModel(
      model([
        { name: "m", type: "hash", key: { kind: "primitive", name: "u32" }, value: { kind: "primitive", name: "u64" }, maxEntries: 1, flags: ["9bad"] },
      ]),
    );
    expect(d.some((x) => x.code === "invalid-flag")).toBe(true);
  });

  it("hasErrors returns false for warnings only", () => {
    expect(hasErrors([{ severity: "warning", code: "x", message: "y" }])).toBe(false);
  });
});