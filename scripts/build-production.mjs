import { readFile, mkdir, cp, rm, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { validateOrigin } from "./generate-sitemap.mjs";
import { readCache } from "./prerender-cache.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const VARIANT_MANIFEST_PATH = join(ROOT, ".cache", "variant-manifest.json");
const VITE_EXIT_GRACE_MS = 15000;

function run(cmd, args, cwd, env = process.env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: "inherit", shell: false, env });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${cmd} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

function runVite(cwd, env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [join(ROOT, "node_modules", "vite", "bin", "vite.js"), "build"],
      { cwd, stdio: ["ignore", "pipe", "pipe"], shell: false, env },
    );

    let settled = false;
    let sawCompletion = false;
    let graceTimer = null;

    const settleOk = () => {
      if (settled) return;
      settled = true;
      if (graceTimer) clearTimeout(graceTimer);
      resolvePromise();
    };

    const settleErr = (err) => {
      if (settled) return;
      settled = true;
      if (graceTimer) clearTimeout(graceTimer);
      reject(err);
    };

    const scheduleGraceKill = () => {
      if (graceTimer) return;
      graceTimer = setTimeout(() => {
        if (settled) return;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
        settleOk();
      }, VITE_EXIT_GRACE_MS);
    };

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      process.stdout.write(text);
      if (text.includes("SPA Fallback") || text.includes("SPA Mode: Generated")) {
        sawCompletion = true;
        scheduleGraceKill();
      }
    });

    child.stderr.on("data", (chunk) => {
      process.stderr.write(chunk.toString("utf8"));
    });

    child.on("error", (err) => settleErr(err));

    child.on("exit", (code) => {
      if (settled) return;
      if (code === 0) {
        settleOk();
      } else {
        settleErr(new Error(`vite build exited with code ${code}`));
      }
    });

    const hardLimit = setTimeout(() => {
      if (settled) return;
      if (sawCompletion) return;
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      settleErr(new Error("vite build exceeded hard time limit without completing prerender"));
    }, 30 * 60 * 1000);

    child.on("exit", () => clearTimeout(hardLimit));
  });
}

async function collectHtml(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (entry.name === "assets") continue;
      await collectHtml(join(dir, entry.name), out);
    } else if (entry.isFile() && entry.name === "index.html") {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

async function snapshotHtml(clientDir) {
  const map = new Map();
  for (const abs of await collectHtml(clientDir)) {
    try {
      map.set(relative(clientDir, abs), await readFile(abs));
    } catch {
      // ignore unreadable
    }
  }
  return map;
}

async function restoreHtml(clientDir, snapshot) {
  let restored = 0;
  for (const [rel, buf] of snapshot) {
    const abs = join(clientDir, rel);
    if (existsSync(abs)) continue;
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, buf);
    restored += 1;
  }
  return restored;
}

async function toolChanged(contentRoot) {
  const { buildSharedInputs, computeUrlHash } = await import("./prerender-cache.mjs");
  const toolId = "sql-to-nosql-query-translator";
  const baseUrl = `/tools/${toolId}/`;
  const shared = await buildSharedInputs(ROOT, contentRoot ?? "", toolId);
  const cache = await readCache(ROOT);
  const known = cache.urls[baseUrl];
  if (known === undefined || typeof known.hash !== "string") return true;
  const expected = computeUrlHash({ ...shared, variantEntryHash: "", url: baseUrl });
  return expected !== known.hash;
}

async function generateVariantManifest(contentRoot) {
  if (contentRoot === undefined || contentRoot === "") {
    process.stdout.write("TOOLS_CONTENT_PATH not set; skipping variant manifest generation.\n");
    return;
  }
  const contentJsonPath = join(contentRoot, "tools", "sql-to-nosql-query-translator.json");
  if (!existsSync(contentJsonPath)) {
    process.stdout.write("No variant content JSON found; skipping variant manifest.\n");
    return;
  }
  await mkdir(join(ROOT, ".cache"), { recursive: true });
  await run(
    process.execPath,
    [
      join(ROOT, "scripts", "generate-variants.mjs"),
      contentJsonPath,
      VARIANT_MANIFEST_PATH,
      "sql-to-nosql-query-translator",
    ],
    ROOT,
  );
}

async function main() {
  const origin = process.env.SITE_ORIGIN;
  const validation = validateOrigin(origin);
  if (!validation.ok) {
    process.stderr.write(`SITE_ORIGIN is required for the production build (${validation.reason}).\n`);
    process.exit(1);
  }

  const contentRoot = process.env.TOOLS_CONTENT_PATH;
  await generateVariantManifest(contentRoot);

  const buildEnv = {
    ...process.env,
    NODE_ENV: "production",
    SITE_ORIGIN: validation.origin,
  };

  const clientDir = join(ROOT, "build", "client");
  const preCache = await readCache(ROOT);
  const prePending = Array.isArray(preCache.pending) ? preCache.pending.length : 0;
  const needsWork =
    prePending > 0 ||
    !existsSync(join(clientDir, "index.html")) ||
    (await toolChanged(contentRoot));

  if (!needsWork) {
    process.stdout.write("Incremental skip: nothing pending, build/client intact. No vite build.\n");
  } else {
    if (existsSync(clientDir)) {
      process.stdout.write("Incremental mode: preserving build/client.\n");
    } else {
      await rm(clientDir, { recursive: true, force: true });
      await rm(join(ROOT, "build", "server"), { recursive: true, force: true });
    }

    const htmlSnapshot = existsSync(clientDir) ? await snapshotHtml(clientDir) : new Map();
    process.stdout.write("Building client and server bundles...\n");
    await runVite(ROOT, buildEnv);
    const restored = await restoreHtml(clientDir, htmlSnapshot);
    if (restored > 0) {
      process.stdout.write(`Restored ${restored} prerendered HTML files from previous batches.\n`);
    }

    if (existsSync(join(ROOT, "public", "_headers"))) {
      await cp(join(ROOT, "public", "_headers"), join(clientDir, "_headers"));
    }
    if (existsSync(join(ROOT, "public", "_redirects"))) {
      await cp(join(ROOT, "public", "_redirects"), join(clientDir, "_redirects"));
    }
  }

  const cache = await readCache(ROOT);
  const pending = Array.isArray(cache.pending) ? cache.pending.length : 0;
  if (pending === 0) {
    process.stdout.write("\nGenerating sitemap...\n");
    await run(
      process.execPath,
      [join(ROOT, "scripts", "generate-sitemap.mjs")],
      ROOT,
      buildEnv,
    );
  }

  process.stdout.write("Production build batch complete.\n");
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });