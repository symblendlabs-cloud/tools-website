import { readFile, writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";

export const PRERENDER_CACHE_VERSION = 1;

export function cachePath(root) {
  return join(root, ".cache", "prerender-cache.json");
}

export async function readCache(root) {
  const p = cachePath(root);
  if (!existsSync(p)) {
    return { version: PRERENDER_CACHE_VERSION, urls: {}, pending: [], cursor: 0 };
  }
  try {
    const raw = await readFile(p, "utf8");
    const data = JSON.parse(raw);
    if (data && typeof data === "object" && data.urls && typeof data.urls === "object") {
      return {
        version: typeof data.version === "number" ? data.version : PRERENDER_CACHE_VERSION,
        urls: data.urls,
        pending: Array.isArray(data.pending) ? data.pending : [],
        cursor: typeof data.cursor === "number" ? data.cursor : 0,
      };
    }
  } catch {
    // corrupt -> empty
  }
  return { version: PRERENDER_CACHE_VERSION, urls: {}, pending: [], cursor: 0 };
}

export async function writeCache(root, cache) {
  const p = cachePath(root);
  await mkdir(dirname(p), { recursive: true });
  await writeFile(p, JSON.stringify(cache, null, 2), "utf8");
}

export function sha256(input) {
  return createHash("sha256").update(input).digest("hex");
}

export async function hashFile(absPath) {
  if (!existsSync(absPath)) return "missing";
  const buf = await readFile(absPath);
  return createHash("sha256").update(buf).digest("hex");
}

export async function hashDirectory(absDir) {
  if (!existsSync(absDir)) return "missing";
  const parts = [];
  await collect(absDir, "", parts);
  parts.sort();
  return sha256(parts.join("\n"));
}

async function collect(absDir, rel, out) {
  const entries = await readdir(absDir, { withFileTypes: true });
  for (const entry of entries) {
    const childRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
    const full = join(absDir, entry.name);
    if (entry.isDirectory()) {
      await collect(full, childRel, out);
    } else if (entry.isFile()) {
      const s = await stat(full);
      out.push(`${childRel}:${s.size}:${await hashFile(full)}`);
    }
  }
}

export function hashVariantEntry(entry) {
  return sha256(JSON.stringify(entry));
}

export function computeUrlHash(inputs) {
  return sha256(
    [
      inputs.implHash,
      inputs.contentHash,
      inputs.guideHash,
      inputs.registryHash,
      inputs.variantManifestHash,
      inputs.variantEntryHash ?? "",
      inputs.url,
    ].join("|"),
  );
}

export async function buildSharedInputs(root, contentRoot, toolId) {
  const implDir = join(root, "src", "tools", toolId);
  const implHash = await hashDirectory(implDir);

  const registryPath = join(root, "private", "registry", "data", "tools.json");
  let registryHash = "missing";
  if (existsSync(registryPath)) {
    try {
      const raw = await readFile(registryPath, "utf8");
      const data = JSON.parse(raw);
      const list = Array.isArray(data) ? data : Array.isArray(data.tools) ? data.tools : [];
      const rec = list.find((r) => r && r.id === toolId);
      registryHash = rec ? sha256(JSON.stringify(rec)) : "missing";
    } catch {
      registryHash = "unparsed";
    }
  }

  const jsonPath =
    contentRoot && contentRoot !== "" ? join(contentRoot, "tools", `${toolId}.json`) : "";
  const mdPath =
    contentRoot && contentRoot !== "" ? join(contentRoot, "articles", `${toolId}.md`) : "";
  const contentHash = jsonPath ? await hashFile(jsonPath) : "no-content-root";
  const guideHash = mdPath ? await hashFile(mdPath) : "no-content-root";

  const variantManifestPath = join(root, ".cache", "variant-manifest.json");
  const variantManifestHash = await hashFile(variantManifestPath);

  return { implHash, registryHash, contentHash, guideHash, variantManifestHash };
}