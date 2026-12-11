import { describe, expect, it } from "vitest";
import { evaluateQuery, __getPath, __matchFilter, __deepEqual } from "../evaluate";
import type { Doc } from "../evaluate";
import type { ParsedQuery } from "../parse";

const docs: Doc[] = [
  { _id: 1, name: "alpha", qty: 10, tags: ["a", "b"], meta: { active: true }, score: 3.5 },
  { _id: 2, name: "beta", qty: 20, tags: ["b"], meta: { active: false }, score: 7.0 },
  { _id: 3, name: "gamma", qty: 30, tags: [], meta: { active: true }, score: 1.2 },
  { _id: 4, name: "delta", qty: 40, meta: { active: false } },
];

function find(filter: Record<string, unknown>, extra: Partial<Extract<ParsedQuery, { kind: "find" }>> = {}): ParsedQuery {
  return { kind: "find", filter, ...extra };
}

function agg(pipeline: Record<string, unknown>[]): ParsedQuery {
  return { kind: "aggregate", pipeline };
}

describe("getPath", () => {
  it("returns top-level and nested values", () => {
    expect(__getPath(docs[0] as Doc, "name")).toBe("alpha");
    expect(__getPath(docs[0] as Doc, "meta.active")).toBe(true);
  });
  it("returns undefined for missing paths", () => {
    expect(__getPath(docs[0] as Doc, "missing.deep.path")).toBeUndefined();
  });
  it("implicitly traverses arrays of subdocuments", () => {
    const d: Doc = { items: [{ v: 1 }, { v: 2 }] };
    expect(__getPath(d, "items.v")).toEqual([1, 2]);
  });
});

describe("deepEqual", () => {
  it("compares scalars, arrays, and objects", () => {
    expect(__deepEqual(1, 1)).toBe(true);
    expect(__deepEqual([1, 2], [1, 2])).toBe(true);
    expect(__deepEqual({ a: 1 }, { a: 1 })).toBe(true);
    expect(__deepEqual({ a: 1 }, { a: 2 })).toBe(false);
  });
});

describe("matchFilter - equality", () => {
  it("matches by scalar equality", () => {
    expect(docs.filter((d) => __matchFilter(d, { name: "beta" }))).toHaveLength(1);
  });
  it("matches array-contains semantics", () => {
    expect(docs.filter((d) => __matchFilter(d, { tags: "b" }))).toHaveLength(2);
  });
  it("matches null against missing field with $eq null", () => {
    const d: Doc = { a: null };
    expect(__matchFilter(d, { a: { $eq: null } })).toBe(true);
  });
});

describe("matchFilter - comparison operators", () => {
  it("$gt / $gte / $lt / $lte on numbers", () => {
    expect(docs.filter((d) => __matchFilter(d, { qty: { $gt: 20 } }))).toHaveLength(2);
    expect(docs.filter((d) => __matchFilter(d, { qty: { $gte: 20 } }))).toHaveLength(3);
    expect(docs.filter((d) => __matchFilter(d, { qty: { $lt: 20 } }))).toHaveLength(1);
    expect(docs.filter((d) => __matchFilter(d, { qty: { $lte: 20 } }))).toHaveLength(2);
  });
  it("$ne matches non-equal and missing", () => {
    expect(docs.filter((d) => __matchFilter(d, { name: { $ne: "alpha" } }))).toHaveLength(3);
  });
  it("$in / $nin", () => {
    expect(docs.filter((d) => __matchFilter(d, { name: { $in: ["alpha", "gamma"] } }))).toHaveLength(2);
    expect(docs.filter((d) => __matchFilter(d, { name: { $nin: ["alpha", "gamma"] } }))).toHaveLength(2);
  });
});

describe("matchFilter - existence, type, regex", () => {
  it("$exists true/false", () => {
    expect(docs.filter((d) => __matchFilter(d, { score: { $exists: true } }))).toHaveLength(3);
    expect(docs.filter((d) => __matchFilter(d, { score: { $exists: false } }))).toHaveLength(1);
  });
  it("$type", () => {
    expect(docs.filter((d) => __matchFilter(d, { name: { $type: "string" } }))).toHaveLength(4);
    expect(docs.filter((d) => __matchFilter(d, { qty: { $type: "int" } }))).toHaveLength(4);
  });
  it("$regex matches strings, invalid pattern returns false", () => {
    expect(docs.filter((d) => __matchFilter(d, { name: { $regex: "^a" } }))).toHaveLength(1);
    expect(__matchFilter({ x: "abc" }, { x: { $regex: "[" } })).toBe(false);
  });
});

describe("matchFilter - array operators", () => {
  it("$size", () => {
    expect(docs.filter((d) => __matchFilter(d, { tags: { $size: 2 } }))).toHaveLength(1);
  });
  it("$all", () => {
    expect(docs.filter((d) => __matchFilter(d, { tags: { $all: ["a", "b"] } }))).toHaveLength(1);
  });
  it("$elemMatch on scalars", () => {
    expect(docs.filter((d) => __matchFilter(d, { tags: { $elemMatch: { $eq: "a" } } }))).toHaveLength(1);
  });
  it("$elemMatch on subdocuments", () => {
    const d: Doc = { items: [{ v: 1 }, { v: 5 }] };
    expect(__matchFilter(d, { items: { $elemMatch: { v: { $gt: 3 } } } })).toBe(true);
  });
});

describe("matchFilter - logical operators", () => {
  it("$and / $or / $nor", () => {
    expect(docs.filter((d) => __matchFilter(d, { $and: [{ qty: { $gte: 20 } }, { name: "beta" }] }))).toHaveLength(1);
    expect(docs.filter((d) => __matchFilter(d, { $or: [{ name: "alpha" }, { name: "delta" }] }))).toHaveLength(2);
    expect(docs.filter((d) => __matchFilter(d, { $nor: [{ name: "alpha" }, { name: "delta" }] }))).toHaveLength(2);
  });
  it("$expr with field comparison", () => {
    const d: Doc = { a: 5, b: 3 };
    expect(__matchFilter(d, { $expr: { $gt: ["$a", "$b"] } })).toBe(true);
    expect(__matchFilter(d, { $expr: { $lt: ["$a", "$b"] } })).toBe(false);
  });
  it("$not negates a condition", () => {
    expect(docs.filter((d) => __matchFilter(d, { qty: { $not: { $gt: 20 } } }))).toHaveLength(2);
  });
});

describe("evaluateQuery - find", () => {
  it("returns matched docs and a trace", () => {
    const r = evaluateQuery(find({ "meta.active": true }), docs);
    expect(r.ok).toBe(true);
    expect(r.result).toHaveLength(2);
    expect(r.trace[0]).toMatchObject({ stage: "$match", input: 4, output: 2 });
  });

  it("applies sort + skip + limit in order", () => {
    const r = evaluateQuery(
      find({}, { sort: { qty: -1 }, skip: 1, limit: 2 }),
      docs,
    );
    expect(r.result.map((d) => d.name)).toEqual(["gamma", "beta"]);
  });

  it("applies inclusion projection with _id kept", () => {
    const r = evaluateQuery(find({ name: "alpha" }, { projection: { name: 1 } }), docs);
    expect(r.result[0]).toEqual({ _id: 1, name: "alpha" });
  });

  it("applies exclusion projection", () => {
    const r = evaluateQuery(find({ name: "alpha" }, { projection: { tags: 0, meta: 0, score: 0 } }), docs);
    expect(r.result[0]).toEqual({ _id: 1, name: "alpha", qty: 10 });
  });

  it("returns empty result for no matches", () => {
    const r = evaluateQuery(find({ name: "nope" }), docs);
    expect(r.ok).toBe(true);
    expect(r.result).toEqual([]);
    expect(r.stats).toMatchObject({ scanned: 4, matched: 0, returned: 0 });
  });

  it("handles an empty collection", () => {
    const r = evaluateQuery(find({}), []);
    expect(r.ok).toBe(true);
    expect(r.result).toEqual([]);
  });
});

describe("evaluateQuery - aggregate", () => {
  it("$match + $sort", () => {
    const r = evaluateQuery(agg([{ $match: { "meta.active": true } }, { $sort: { qty: 1 } }]), docs);
    expect(r.result.map((d) => d.name)).toEqual(["alpha", "gamma"]);
  });

  it("$group with $sum, $avg, $min, $max, $push, $count", () => {
    const r = evaluateQuery(
      agg([
        {
          $group: {
            _id: "$meta.active",
            total: { $sum: "$qty" },
            avg: { $avg: "$qty" },
            lo: { $min: "$qty" },
            hi: { $max: "$qty" },
            names: { $push: "$name" },
            n: { $count: {} },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      docs,
    );
    expect(r.ok).toBe(true);
    const active = r.result.find((g) => g._id === true)!;
    expect(active.total).toBe(40);
    expect(active.avg).toBe(20);
    expect(active.lo).toBe(10);
    expect(active.hi).toBe(30);
    expect(active.names).toEqual(["alpha", "gamma"]);
    expect(active.n).toBe(2);
  });

  it("$count stage returns a single doc", () => {
    const r = evaluateQuery(agg([{ $match: { "meta.active": true } }, { $count: "total" }]), docs);
    expect(r.result).toEqual([{ total: 2 }]);
  });

  it("$unwind flattens arrays", () => {
    const r = evaluateQuery(agg([{ $unwind: "$tags" }]), docs);
    // docs[0] contributes 2, docs[1] contributes 1, docs[2] has [] (dropped), docs[3] missing (dropped)
    expect(r.result).toHaveLength(3);
    expect(r.result.map((d) => d.tags)).toEqual(["a", "b", "b"]);
  });

  it("$unwind with preserveNullAndEmptyArrays keeps empties", () => {
    const r = evaluateQuery(agg([{ $unwind: { path: "$tags", preserveNullAndEmptyArrays: true } }]), docs);
    expect(r.result).toHaveLength(5);
  });

  it("$project with field renames and _id suppression", () => {
    const r = evaluateQuery(agg([{ $project: { _id: 0, label: "$name" } }]), docs);
    expect(r.result[0]!).toEqual({ label: "alpha" });
    expect(r.result[0]).not.toHaveProperty("_id");
  });

  it("$addFields copies a field", () => {
    const r = evaluateQuery(agg([{ $addFields: { double: "$qty" } }]), docs);
    expect(r.result[0]!.double).toBe(10);
  });

  it("$unset removes a field", () => {
    const r = evaluateQuery(agg([{ $unset: "meta" }]), docs);
    expect(r.result[0]).not.toHaveProperty("meta");
  });

  it("$sortByCount groups by field and sorts by count desc", () => {
    const r = evaluateQuery(agg([{ $sortByCount: "$meta.active" }]), docs);
    expect(r.result[0]).toEqual({ _id: true, count: 2 });
  });

  it("$replaceRoot promotes a subdocument", () => {
    const r = evaluateQuery(agg([{ $replaceRoot: { newRoot: "$meta" } }]), docs);
    expect(r.result[0]).toEqual({ active: true });
  });

  it("$replaceRoot errors when path is not an object", () => {
    const r = evaluateQuery(agg([{ $replaceRoot: { newRoot: "$name" } }]), docs);
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("invalid-replaceroot");
  });

  it("errors on unknown stage", () => {
    const r = evaluateQuery(agg([{ $frobnicate: {} } as Record<string, unknown>]), docs);
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("unknown-stage");
  });

  it("errors on unsupported accumulator", () => {
    const r = evaluateQuery(agg([{ $group: { _id: null, x: { $median: "$qty" } } }]), docs);
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("invalid-accumulator");
  });

  it("errors on invalid $limit argument", () => {
    const r = evaluateQuery(agg([{ $limit: -1 }]), docs);
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.code).toBe("invalid-limit");
  });
});