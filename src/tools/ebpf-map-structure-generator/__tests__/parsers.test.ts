import { describe, it, expect } from "vitest";
import { parseSpec } from "../parsers";

describe("parseSpec", () => {
  it("rejects empty input", () => {
    const r = parseSpec("");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/empty/i);
  });

  it("rejects malformed JSON", () => {
    const r = parseSpec('{ "maps": [');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Invalid JSON/i);
  });

  it("rejects non-object non-array root", () => {
    const r = parseSpec("42");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/maps/);
  });

  it("rejects when maps is not an array", () => {
    const r = parseSpec('{ "maps": {} }');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/"maps" must be an array/);
  });

  it("accepts top-level array form", () => {
    const r = parseSpec(
      '[{ "name": "counts", "type": "hash", "key": "u32", "value": "u64", "max_entries": 64 }]',
    );
    expect(r.ok).toBe(true);
    expect(r.model?.maps).toHaveLength(1);
    expect(r.model?.maps.length).toBe(1);
    expect(r.model?.maps[0]!.name).toBe("counts");
    expect(r.model?.maps[0]!.type).toBe("hash");
  });

  it("accepts object with maps array", () => {
    const r = parseSpec(
      JSON.stringify({
        maps: [
          { name: "events", type: "ringbuf", key: "u32", value: "u64", max_entries: 262144 },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.model?.maps[0]!.type).toBe("ringbuf");
  });

  it("parses primitive array type", () => {
    const r = parseSpec(
      JSON.stringify({
        maps: [
          {
            name: "buf",
            type: "array",
            key: "u32",
            value: "char[16]",
            max_entries: 8,
          },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    const v = r.model?.maps[0]!.value;
    expect(v?.kind).toBe("primitive");
    if (v?.kind === "primitive") {
      expect(v.name).toBe("char");
      expect(v.arrayLength).toBe(16);
    }
  });

  it("parses struct type", () => {
    const r = parseSpec(
      JSON.stringify({
        maps: [
          {
            name: "per_ip",
            type: "hash",
            key: "u32",
            value: {
              kind: "struct",
              name: "ip_stats",
              fields: [
                { name: "pkts", type: "u64" },
                { name: "bytes", type: "u64" },
              ],
            },
            max_entries: 1024,
          },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    const v = r.model?.maps[0]!.value;
    expect(v?.kind).toBe("struct");
    if (v?.kind === "struct") {
      expect(v.name).toBe("ip_stats");
      expect(v.fields).toHaveLength(2);
    }
  });

  it("flags unknown map type as error and skips map", () => {
    const r = parseSpec(
      JSON.stringify({
        maps: [{ name: "m", type: "bogus", key: "u32", value: "u64" }],
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.model?.maps).toHaveLength(0);
    expect(r.diagnostics.some((d) => d.code === "unknown-map-type")).toBe(true);
  });

  it("flags duplicate names", () => {
    const r = parseSpec(
      JSON.stringify({
        maps: [
          { name: "dup", type: "hash", key: "u32", value: "u64", max_entries: 1 },
          { name: "dup", type: "hash", key: "u32", value: "u64", max_entries: 1 },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.diagnostics.some((d) => d.code === "duplicate-name")).toBe(true);
  });

  it("warns on empty maps", () => {
    const r = parseSpec('{ "maps": [] }');
    expect(r.ok).toBe(true);
    expect(r.diagnostics.some((d) => d.code === "empty-maps")).toBe(true);
  });

  it("defaults key/value when missing", () => {
    const r = parseSpec(JSON.stringify({ maps: [{ name: "m", type: "hash" }] }));
    expect(r.ok).toBe(true);
    expect(r.model?.maps[0]!.key.kind).toBe("primitive");
    expect(r.model?.maps[0]!.value.kind).toBe("primitive");
  });

  it("handles large spec (500+) with warning", () => {
    const maps = Array.from({ length: 501 }, (_, i) => ({
      name: `m${i}`,
      type: "hash",
      key: "u32",
      value: "u64",
      max_entries: 1,
    }));
    const r = parseSpec(JSON.stringify({ maps }));
    expect(r.ok).toBe(true);
    expect(r.diagnostics.some((d) => d.code === "large-spec")).toBe(true);
  });
});