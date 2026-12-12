import { describe, expect, it } from "vitest";
import {
  allVariantSpecs,
  isVariantSlug,
  parseVariantSlug,
  relatedVariants,
  variantId,
  variantSlug,
  variantsForSource,
  variantsForTarget,
  type VariantSpec,
} from "../variant";
import { FORMAT_IDS } from "../formats";

describe("variant slug helpers", () => {
  it("builds a slug from source and target", () => {
    expect(variantSlug("postgres", "mongodb")).toBe("postgres-to-mongodb");
  });

  it("builds an id from source and target", () => {
    expect(variantId("mysql", "dynamodb")).toBe("mysql-to-dynamodb");
  });

  it("parses a valid slug", () => {
    const parsed = parseVariantSlug("postgres-to-mongodb");
    expect(parsed.source).toBe("postgres");
    expect(parsed.target).toBe("mongodb");
    expect(isVariantSlug("postgres-to-mongodb")).toBe(true);
  });

  it("parses known aliases", () => {
    const parsed = parseVariantSlug("postgresql-to-mongo");
    expect(parsed.source).toBe("postgres");
    expect(parsed.target).toBe("mongodb");
  });

  it("returns nulls for an unrecognized slug", () => {
    const parsed = parseVariantSlug("not-a-variant");
    expect(parsed.source).toBeNull();
    expect(parsed.target).toBeNull();
    expect(isVariantSlug("not-a-variant")).toBe(false);
  });

  it("returns nulls when only one side is recognized", () => {
    const parsed = parseVariantSlug("postgres-to-unknownformat");
    expect(parsed.source).toBe("postgres");
    expect(parsed.target).toBeNull();
  });
});

describe("allVariantSpecs", () => {
  const all: ReadonlyArray<VariantSpec> = allVariantSpecs();

  it("excludes self-pairs", () => {
    for (const spec of all) {
      expect(spec.source).not.toBe(spec.target);
    }
  });

  it("has unique ids and slugs", () => {
    const ids = new Set<string>();
    const slugs = new Set<string>();
    for (const spec of all) {
      expect(ids.has(spec.id)).toBe(false);
      expect(slugs.has(spec.slug)).toBe(false);
      ids.add(spec.id);
      slugs.add(spec.slug);
    }
  });

  it("covers every ordered pair of distinct formats", () => {
    const expected = FORMAT_IDS.length * (FORMAT_IDS.length - 1);
    expect(all.length).toBe(expected);
  });

  it("round-trips each slug through parseVariantSlug", () => {
    for (const spec of all) {
      const parsed = parseVariantSlug(spec.slug);
      expect(parsed.source).toBe(spec.source);
      expect(parsed.target).toBe(spec.target);
    }
  });
});

describe("relatedVariants", () => {
  const all: ReadonlyArray<VariantSpec> = allVariantSpecs();
  const current: VariantSpec = {
    id: variantId("postgres", "mongodb"),
    slug: variantSlug("postgres", "mongodb"),
    source: "postgres",
    target: "mongodb",
  };

  it("excludes the current variant", () => {
    const related = relatedVariants(current, all);
    for (const v of related) {
      expect(v.id).not.toBe(current.id);
    }
  });

  it("shares the source or the target", () => {
    const related = relatedVariants(current, all);
    for (const v of related) {
      expect(v.source === current.source || v.target === current.target).toBe(true);
    }
  });

  it("has no duplicates", () => {
    const related = relatedVariants(current, all);
    const ids = new Set(related.map((v) => v.id));
    expect(ids.size).toBe(related.length);
  });
});

describe("variantsForSource / variantsForTarget", () => {
  const all: ReadonlyArray<VariantSpec> = allVariantSpecs();

  it("filters by source", () => {
    const forPostgres = variantsForSource("postgres", all);
    expect(forPostgres.length).toBe(FORMAT_IDS.length - 1);
    for (const v of forPostgres) expect(v.source).toBe("postgres");
  });

  it("filters by target", () => {
    const forMongo = variantsForTarget("mongodb", all);
    expect(forMongo.length).toBe(FORMAT_IDS.length - 1);
    for (const v of forMongo) expect(v.target).toBe("mongodb");
  });
});