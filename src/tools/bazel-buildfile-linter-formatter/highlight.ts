import Prism from "prismjs";
import "prismjs/components/prism-python";

let registered = false;

/** Register a `bazel` alias that reuses Prism's python grammar (Bazel/Starlark
 *  syntax is a near-subset of Python for highlighting purposes). Idempotent. */
export function registerBazel(): typeof Prism | null {
  if (registered) return Prism;
  const langs = (Prism as unknown as { languages: Record<string, unknown> }).languages;
  if (langs && !langs["bazel"] && langs["python"]) {
    langs["bazel"] = langs["python"];
  }
  registered = true;
  return Prism;
}

export function highlight(code: string, language: string): string {
  const p = registerBazel();
  if (!p) return escapeHtml(code);
  const langs = (p as unknown as { languages: Record<string, unknown> }).languages;
  const grammar = langs[language] ?? langs["python"];
  if (!grammar) return escapeHtml(code);
  try {
    return p.highlight(code, grammar as never, language);
  } catch {
    return escapeHtml(code);
  }
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}