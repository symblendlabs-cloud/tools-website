import { readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DEFAULT_BUILD_CLIENT_DIR = join(ROOT, "build", "client");
const VARIANT_MANIFEST_PATH = join(ROOT, ".cache", "variant-manifest.json");

const EXCLUDED_DIRS = new Set(["404", "__dev-preview"]);

export function validateOrigin(raw) {
  if (typeof raw !== "string") {
    return { ok: false, reason: "origin must be a string" };
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: false, reason: "origin must not be empty" };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "origin is not a valid URL" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "origin must use https" };
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return { ok: false, reason: "origin must not contain credentials" };
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    return { ok: false, reason: "origin must not contain a path" };
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    return { ok: false, reason: "origin must not contain a query or fragment" };
  }
  const origin = parsed.port === "" ? `${parsed.protocol}//${parsed.hostname}` : `${parsed.protocol}//${parsed.hostname}:${parsed.port}`;
  return { ok: true, origin };
}

export async function findIndexFiles(dir, results = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      await findIndexFiles(join(dir, entry.name), results);
    } else if (entry.isFile() && entry.name === "index.html") {
      results.push(join(dir, entry.name));
    }
  }
  return results;
}

export function toUrlPath(fullPath, buildClientDir) {
  const rel = relative(buildClientDir, fullPath).split(sep).join("/");
  if (rel === "index.html") return "/";
  const withoutIndex = rel.replace(/\/index\.html$/, "");
  return `/${withoutIndex}/`;
}

export function normalizeBasePath(raw = "/") {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "/") return "";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, "");
}

export function sortUrls(urls) {
  const seen = new Set();
  const unique = [];
  for (const url of urls) {
    const collapsed = url.replace(/\/{2,}/g, "/");
    if (!seen.has(collapsed)) {
      seen.add(collapsed);
      unique.push(collapsed);
    }
  }
  const rest = unique.filter((u) => u !== "/");
  rest.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return unique.includes("/") ? ["/", ...rest] : rest;
}

function withTrailingSlash(url) {
  if (url === "/") return "/";
  return url.endsWith("/") ? url : `${url}/`;
}

function underBase(url, base) {
  if (base === "") return true;
  return url === base || url === `${base}/` || url.startsWith(`${base}/`);
}

function stripBasePath(url, base) {
  if (base === "") return url;
  if (url === base || url === `${base}/`) return "/";
  if (url.startsWith(`${base}/`)) return url.slice(base.length);
  return url;
}

export function buildSitemapXml(urls, origin, basePath = "/") {
  const base = normalizeBasePath(basePath);
  const sorted = sortUrls(urls);
  if (sorted.length === 0) {
    throw new Error("No eligible pages found to build a sitemap.");
  }
  const normalized = [];
  const seen = new Set();
  for (const url of sorted) {
    const withSlash = withTrailingSlash(url);
    if (!seen.has(withSlash)) {
      seen.add(withSlash);
      normalized.push(withSlash);
    }
  }
  const rest = normalized.filter((u) => u !== "/");
  rest.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const ordered = normalized.includes("/") ? ["/", ...rest] : rest;

  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
  for (const url of ordered) {
    lines.push(`  <url><loc>${origin}${base}${url}</loc></url>`);
  }
  lines.push("</urlset>");
  return lines.join("\n");
}

export function buildRobotsTxt(origin, basePath = "/") {
  const base = normalizeBasePath(basePath);
  return [
    "User-agent: *",
    `Disallow: ${base}/__dev-preview`,
    `Disallow: ${base}/404`,
    `Sitemap: ${origin}${base}/sitemap.xml`,
    "",
  ].join("\n");
}

async function loadVariantUrls() {
  if (!existsSync(VARIANT_MANIFEST_PATH)) return [];
  try {
    const raw = await readFile(VARIANT_MANIFEST_PATH, "utf8");
    const data = JSON.parse(raw);
    const variants = Array.isArray(data.variants) ? data.variants : [];
    const urls = [];
    for (const v of variants) {
      if (typeof v.slug !== "string" || v.slug === "") continue;
      if (typeof v.toolSlug !== "string" || v.toolSlug === "") continue;
      urls.push(`/tools/${v.toolSlug}/${v.slug}/`);
    }
    return urls;
  } catch {
    return [];
  }
}

export async function generate({ buildClientDir = DEFAULT_BUILD_CLIENT_DIR, origin, basePath = "/" }) {
  const validation = validateOrigin(origin);
  if (!validation.ok) {
    throw new Error(`Invalid origin: ${validation.reason}`);
  }
  const base = normalizeBasePath(basePath);
  const outputDir = base === "" ? buildClientDir : join(buildClientDir, base.slice(1));

  const files = await findIndexFiles(buildClientDir);
  const discovered = files.map((f) => toUrlPath(f, buildClientDir));
  const filtered = base === "" ? discovered : discovered.filter((u) => underBase(u, base));
  const stripped = filtered.map((u) => stripBasePath(u, base));
  const variantUrls =
    buildClientDir === DEFAULT_BUILD_CLIENT_DIR ? await loadVariantUrls() : [];
  const merged = [...stripped, ...variantUrls];

  const xml = buildSitemapXml(merged, validation.origin, base);
  const robots = buildRobotsTxt(validation.origin, base);
  await writeFile(join(outputDir, "sitemap.xml"), xml, "utf8");
  await writeFile(join(outputDir, "robots.txt"), robots, "utf8");

  const locMatches = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)];
  return { urlCount: locMatches.length };
}

function isCliEntry() {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
}

if (isCliEntry()) {
  const origin = process.env.SITE_ORIGIN;
  const basePath = process.env.SITE_BASE_PATH ?? "/";
  generate({ origin, basePath })
    .then(({ urlCount }) => {
      process.stdout.write(`Sitemap written: ${urlCount} URLs\n`);
    })
    .catch((err) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
}