import type { Block, Diagnostic } from "./types";

const KNOWN_BLOCKS = new Set([
  "resource",
  "data",
  "variable",
  "output",
  "provider",
  "module",
  "locals",
  "terraform",
  "moved",
  "import",
  "check",
]);

const LABELED_BLOCKS = new Set([
  "resource",
  "data",
  "variable",
  "output",
  "provider",
  "module",
]);

function validateBlock(block: Block, diagnostics: Diagnostic[]): void {
  if (!KNOWN_BLOCKS.has(block.type)) {
    diagnostics.push({
      severity: "warning",
      code: "hcl.validate.unknown-block",
      message: `Unknown top-level block type "${block.type}".`,
      line: block.line,
      column: block.column,
    });
  } else if (LABELED_BLOCKS.has(block.type) && block.labels.length === 0) {
    diagnostics.push({
      severity: "warning",
      code: "hcl.validate.missing-labels",
      message: `Block "${block.type}" usually requires at least one label.`,
      line: block.line,
      column: block.column,
    });
  }

  const seen = new Set<string>();
  for (const attribute of block.attributes) {
    if (seen.has(attribute.name)) {
      diagnostics.push({
        severity: "error",
        code: "hcl.validate.duplicate-attribute",
        message: `Duplicate attribute "${attribute.name}" in block "${block.type}".`,
        line: attribute.line,
        column: attribute.column,
      });
    } else {
      seen.add(attribute.name);
    }
  }

  for (const child of block.blocks) {
    validateBlock(child, diagnostics);
  }
}

function duplicateBlockKey(block: Block): string {
  return block.type + "\u0000" + block.labels.join("\u0000");
}

export function validateBlocks(blocks: Block[], diagnostics: Diagnostic[]): Diagnostic[] {
  const all = [...diagnostics];
  const seen = new Set<string>();

  for (const block of blocks) {
    if (block.type === "__root__") continue;
    validateBlock(block, all);

    if (block.labels.length > 0) {
      const key = duplicateBlockKey(block);
      if (seen.has(key)) {
        all.push({
          severity: "error",
          code: "hcl.validate.duplicate-block",
          message: `Duplicate block "${block.type} ${block.labels.join(" ")}".`,
          line: block.line,
          column: block.column,
        });
      } else {
        seen.add(key);
      }
    }
  }

  return all;
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}