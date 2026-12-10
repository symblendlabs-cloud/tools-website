import { describe, it, expect } from "vitest";
import {
  generateCDefs,
  generateLibbpfInit,
  generateJsonReport,
  generateAll,
} from "../generators";
import type { MapModel } from "../types";

const simple: MapModel = {
  maps: [
    {
      name: "counts",
      type: "hash",
      key: { kind: "primitive", name: "u32" },
      value: { kind: "primitive", name: "u64" },
      maxEntries: 64,
    },
  ],
};

describe("generateCDefs", () => {
  it("emits SEC(.maps) block with libbpf type", () => {
    const out = generateCDefs(simple);
    expect(out).toContain('SEC(".maps");');
    expect(out).toContain("BPF_MAP_TYPE_HASH");
    expect(out).toContain("__uint(max_entries, 64);");
    expect(out).toContain("__type(key, u32);");
    expect(out).toContain("__type(value, u64);");
  });

  it("emits struct definitions once", () => {
    const m: MapModel = {
      maps: [
        {
          name: "a",
          type: "hash",
          key: { kind: "primitive", name: "u32" },
          value: {
            kind: "struct",
            name: "stats",
            fields: [
              { name: "pkts", type: "u64" },
              { name: "bytes", type: "u64" },
            ],
          },
          maxEntries: 4,
        },
        {
          name: "b",
          type: "hash",
          key: { kind: "primitive", name: "u32" },
          value: {
            kind: "struct",
            name: "stats",
            fields: [{ name: "pkts", type: "u64" }],
          },
          maxEntries: 4,
        },
      ],
    };
    const out = generateCDefs(m);
    const occurrences = out.split("struct stats {").length - 1;
    expect(occurrences).toBe(1);
  });

  it("emits char array type", () => {
    const m: MapModel = {
      maps: [
        {
          name: "buf",
          type: "array",
          key: { kind: "primitive", name: "u32" },
          value: { kind: "primitive", name: "char", arrayLength: 16 },
          maxEntries: 8,
        },
      ],
    };
    const out = generateCDefs(m);
    expect(out).toContain("__type(value, char[16]);");
  });

  it("handles empty maps", () => {
    const out = generateCDefs({ maps: [] });
    expect(out).toContain("No maps defined");
  });
});

describe("generateLibbpfInit", () => {
  it("emits bpf_map_def initializer", () => {
    const out = generateLibbpfInit(simple);
    expect(out).toContain('struct bpf_map_def SEC("maps") counts = {');
    expect(out).toContain(".type = BPF_MAP_TYPE_HASH,");
    expect(out).toContain(".key_size = 4,");
    expect(out).toContain(".value_size = 8,");
    expect(out).toContain(".max_entries = 64,");
  });

  it("computes struct size", () => {
    const m: MapModel = {
      maps: [
        {
          name: "s",
          type: "hash",
          key: { kind: "primitive", name: "u32" },
          value: {
            kind: "struct",
            name: "t",
            fields: [
              { name: "a", type: "u64" },
              { name: "b", type: "u64" },
            ],
          },
          maxEntries: 1,
        },
      ],
    };
    const out = generateLibbpfInit(m);
    expect(out).toContain(".value_size = 8,");
  });
});

describe("generateJsonReport", () => {
  it("emits parseable JSON with mapCount", () => {
    const out = generateJsonReport(simple);
    const parsed = JSON.parse(out);
    expect(parsed.mapCount).toBe(1);
    expect(parsed.maps[0].name).toBe("counts");
    expect(parsed.maps[0].type).toBe("hash");
    expect(parsed.maps[0].maxEntries).toBe(64);
  });
});

describe("generateAll", () => {
  it("returns all three outputs", () => {
    const r = generateAll(simple);
    expect(r.cDecls).toContain("SEC");
    expect(r.libbpfInit).toContain("bpf_map_def");
    expect(r.jsonReport).toContain("\"mapCount\": 1");
  });
});