import type { Config } from "@react-router/dev/config";
import { join, resolve } from "node:path";
import { getSiteContent } from "./private/integration/load-site-content";
import {
  buildSharedInputs,
  computeUrlHash,
  hashVariantEntry,
  readCache,
  writeCache,
} from "./scripts/prerender-cache.mjs";

const rawBasePath = process.env.VITE_BASE_PATH || "/";
const basePath =
  rawBasePath === "/" ? "/" : `/${rawBasePath.replace(/^\/+|\/+$/g, "")}/`;

const ROOT = resolve(process.cwd());
const TOOL_ID = "sql-to-nosql-query-translator";
const BATCH_SIZE = Number.MAX_SAFE_INTEGER;

let plannedBatch: string[] | null = null;

interface VariantManifestEntry {
  id: string;
  slug: string;
  toolSlug: string;
  title: string;
  description: string;
  summary: string;
  exampleRefs?: string[];
  referenceIds?: string[];
  faqIds?: string[];
}

async function loadVariantManifest(): Promise<VariantManifestEntry[]> {
  const p = join(ROOT, ".cache", "variant-manifest.json");
  try {
    const { readFile } = await import("node:fs/promises");
    const raw = await readFile(p, "utf8");
    const data: unknown = JSON.parse(raw);
    if (
      data &&
      typeof data === "object" &&
      "variants" in data &&
      Array.isArray((data as { variants: unknown }).variants)
    ) {
      return (data as { variants: VariantManifestEntry[] }).variants;
    }
  } catch {
    // manifest missing -> no variants this build
  }
  return [];
}

export default {
  appDirectory: "src/app",
  buildDirectory: "build",
  ssr: false,
  basename: basePath,
  async prerender({ getStaticPaths }) {
    if (plannedBatch !== null) {
      process.stdout.write(`Prerender plan (cached): batch=${plannedBatch.length}\n`);
      return plannedBatch;
    }

    const { tools, categories, articles } = await getSiteContent();
    const staticPaths = getStaticPaths();

    const normalizedStaticPaths = staticPaths
      .filter((path) => path !== "/404")
      .map((path) => (path === "/" ? path : `${path.replace(/\/+$/, "")}/`));

    const toolBasePaths = tools.map((t) => `/tools/${t.slug}/`);
    const categoryPaths = categories.map((c) => `/categories/${c.slug}/`);
    const guidePaths = articles.map((a) => `/guides/${a.id}/`);

    const variants = await loadVariantManifest();
    const variantPaths = variants
      .filter(
        (v) =>
          typeof v.slug === "string" &&
          v.slug !== "" &&
          typeof v.toolSlug === "string" &&
          v.toolSlug !== "",
      )
      .map((v) => `/tools/${v.toolSlug}/${v.slug}/`);

    const allPaths = [
      ...normalizedStaticPaths,
      ...toolBasePaths,
      ...categoryPaths,
      ...guidePaths,
      ...variantPaths,
      "/404",
    ];

    const contentRoot = process.env.TOOLS_CONTENT_PATH ?? "";
    const shared = await buildSharedInputs(ROOT, contentRoot, TOOL_ID);
    const cache = await readCache(ROOT);

    const variantByPath = new Map<string, VariantManifestEntry>();
    for (const v of variants) {
      variantByPath.set(`/tools/${v.toolSlug}/${v.slug}/`, v);
    }

    const toRender: string[] = [];
    const hashByUrl: Record<string, string> = {};
    for (const url of allPaths) {
      const variant = variantByPath.get(url);
      const variantEntryHash = variant ? hashVariantEntry(variant) : "";
      const urlHash = computeUrlHash({ ...shared, variantEntryHash, url });
      hashByUrl[url] = urlHash;
      const cached = cache.urls[url] as { hash: string } | undefined;
      if (cached && cached.hash === urlHash) continue;
      toRender.push(url);
    }

    const batch = toRender.slice(0, BATCH_SIZE);

    const nextCache = {
      version: 1,
      urls: { ...cache.urls },
      pending: toRender.slice(BATCH_SIZE),
      cursor: batch.length,
    };
    for (const url of batch) {
      const urlHashValue = hashByUrl[url];
      if (urlHashValue === undefined) continue;
      nextCache.urls[url] = { hash: urlHashValue };
    }
    for (const url of nextCache.pending) {
      delete nextCache.urls[url];
    }

    await writeCache(ROOT, nextCache);

    process.stdout.write(
      `Prerender plan: total=${allPaths.length} pending=${toRender.length} batch=${batch.length} remaining=${nextCache.pending.length}\n`,
    );

    // Always hand React Router the full path set so its ssr:false validator sees
    // every loader route as prerendered. The cache controls which URLs are
    // regenerated; this list only controls which routes are considered legal.
    const result = allPaths;
    plannedBatch = result;
    return result;
  },
} satisfies Config;