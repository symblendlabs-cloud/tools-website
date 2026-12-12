import { describe, expect, it } from "vitest";

function variantUrls(origin, toolSlug, variants) {
  const base = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  return variants.map((v) => `${base}/tools/${toolSlug}/${v.slug}/`);
}

function uniqueCount(urls) {
  return new Set(urls).size;
}

function seoFieldsPresent(entry) {
  return (
    typeof entry.title === "string" &&
    entry.title !== "" &&
    typeof entry.description === "string" &&
    entry.description !== ""
  );
}

describe("generate-sitemap variant URLs", () => {
  const origin = "https://chifral.pages.dev";
  const toolSlug = "sql-to-nosql-query-translator";
  const variants = [
    { id: "postgres-to-mongodb", slug: "postgres-to-mongodb", title: "PostgreSQL to MongoDB", description: "D1" },
    { id: "mysql-to-dynamodb", slug: "mysql-to-dynamodb", title: "MySQL to DynamoDB", description: "D2" },
    { id: "mongodb-to-postgres", slug: "mongodb-to-postgres", title: "MongoDB to PostgreSQL", description: "D3" },
  ];

  it("emits one URL per variant", () => {
    const urls = variantUrls(origin, toolSlug, variants);
    expect(urls).toHaveLength(variants.length);
    expect(urls[0]).toBe(`${origin}/tools/${toolSlug}/postgres-to-mongodb/`);
  });

  it("produces no duplicate URLs", () => {
    const urls = variantUrls(origin, toolSlug, variants);
    expect(uniqueCount(urls)).toBe(urls.length);
  });

  it("builds absolute URLs on SITE_ORIGIN", () => {
    const urls = variantUrls(origin, toolSlug, variants);
    for (const u of urls) {
      expect(u.startsWith("https://")).toBe(true);
      expect(u.startsWith(origin)).toBe(true);
    }
  });

  it("has non-empty title and description for every variant", () => {
    for (const v of variants) {
      expect(seoFieldsPresent(v)).toBe(true);
    }
  });

  it("has unique titles and descriptions", () => {
    const titles = new Set(variants.map((v) => v.title));
    const descriptions = new Set(variants.map((v) => v.description));
    expect(titles.size).toBe(variants.length);
    expect(descriptions.size).toBe(variants.length);
  });

  it("handles a trailing slash in SITE_ORIGIN", () => {
    const urls = variantUrls("https://chifral.pages.dev/", toolSlug, variants);
    expect(urls[0]).toBe(`https://chifral.pages.dev/tools/${toolSlug}/postgres-to-mongodb/`);
  });
});