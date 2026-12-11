import { lex } from "./lexer";
import type { Attribute, Block, Diagnostic, HclValue, ParseResult, Token } from "./types";

interface ParserState {
  tokens: Token[];
  index: number;
  diagnostics: Diagnostic[];
}

function current(state: ParserState): Token {
  const token = state.tokens[state.index];
  if (token !== undefined) return token;
  const last = state.tokens[state.tokens.length - 1];
  if (last !== undefined) return last;
  return { type: "eof", value: "", line: 1, column: 1 };
}

function peek(state: ParserState, offset: number): Token {
  const idx = state.index + offset;
  const token = state.tokens[idx < state.tokens.length ? idx : state.tokens.length - 1];
  if (token !== undefined) return token;
  return { type: "eof", value: "", line: 1, column: 1 };
}

function skipNewlines(state: ParserState): void {
  while (current(state).type === "newline") {
    state.index += 1;
  }
}

function error(state: ParserState, token: Token, code: string, message: string): void {
  state.diagnostics.push({
    severity: "error",
    code,
    message,
    line: token.line,
    column: token.column,
  });
}

function parseValue(state: ParserState): HclValue | null {
  skipNewlines(state);
  const token = current(state);

  if (token.type === "string") {
    state.index += 1;
    return { kind: "string", value: token.value };
  }
  if (token.type === "number") {
    state.index += 1;
    const num = Number(token.value);
    if (Number.isNaN(num)) {
      error(state, token, "hcl.parse.number", `Invalid number "${token.value}".`);
      return { kind: "number", value: 0 };
    }
    return { kind: "number", value: num };
  }
  if (token.type === "boolean") {
    state.index += 1;
    return { kind: "boolean", value: token.value === "true" };
  }
  if (token.type === "null") {
    state.index += 1;
    return { kind: "null" };
  }
  if (token.type === "punct" && token.value === "[") {
    return parseList(state);
  }
  if (token.type === "punct" && token.value === "{") {
    return parseMap(state);
  }
  if (token.type === "identifier") {
    return parseReference(state);
  }

  error(state, token, "hcl.parse.value", `Expected a value but found "${token.value}".`);
  if (token.type !== "eof") {
    state.index += 1;
  }
  return null;
}

function parseList(state: ParserState): HclValue {
  const items: HclValue[] = [];
  const open = current(state);
  state.index += 1;
  skipNewlines(state);
  while (!(current(state).type === "punct" && current(state).value === "]")) {
    if (current(state).type === "eof") {
      error(state, open, "hcl.parse.list-unterminated", "List is not terminated with ].");
      break;
    }
    if (current(state).type === "punct" && current(state).value === ",") {
      state.index += 1;
      skipNewlines(state);
      continue;
    }
    const value = parseValue(state);
    if (value === null) break;
    items.push(value);
    skipNewlines(state);
    if (current(state).type === "punct" && current(state).value === ",") {
      state.index += 1;
      skipNewlines(state);
    }
  }
  if (current(state).type === "punct" && current(state).value === "]") {
    state.index += 1;
  }
  return { kind: "list", items };
}

function parseMap(state: ParserState): HclValue {
  const entries: { key: string; value: HclValue }[] = [];
  const open = current(state);
  state.index += 1;
  skipNewlines(state);
  while (!(current(state).type === "punct" && current(state).value === "}")) {
    if (current(state).type === "eof") {
      error(state, open, "hcl.parse.map-unterminated", "Map is not terminated with }.");
      break;
    }
    const keyToken = current(state);
    let key: string;
    if (keyToken.type === "string" || keyToken.type === "identifier") {
      key = keyToken.value;
      state.index += 1;
    } else {
      error(state, keyToken, "hcl.parse.map-key", "Expected a map key.");
      state.index += 1;
      skipNewlines(state);
      continue;
    }
    if (current(state).type === "punct" && current(state).value === "=") {
      state.index += 1;
    } else if (current(state).type === "punct" && current(state).value === ":") {
      state.index += 1;
    } else {
      error(state, current(state), "hcl.parse.map-equals", "Expected = after map key.");
    }
    const value = parseValue(state);
    if (value !== null) {
      entries.push({ key, value });
    }
    skipNewlines(state);
    if (current(state).type === "punct" && current(state).value === ",") {
      state.index += 1;
      skipNewlines(state);
    }
  }
  if (current(state).type === "punct" && current(state).value === "}") {
    state.index += 1;
  }
  return { kind: "map", entries };
}

function parseReference(state: ParserState): HclValue {
  let text = "";
  while (
    current(state).type === "identifier" ||
    (current(state).type === "punct" && (current(state).value === "." || current(state).value === "*"))
  ) {
    text += current(state).value;
    state.index += 1;
  }
  if (current(state).type === "punct" && current(state).value === "(") {
    let depth = 0;
    while (current(state).type !== "eof") {
      const t = current(state);
      text += t.value;
      if (t.type === "punct" && t.value === "(") depth += 1;
      if (t.type === "punct" && t.value === ")") {
        depth -= 1;
        state.index += 1;
        if (depth === 0) break;
        continue;
      }
      state.index += 1;
    }
  }
  return { kind: "reference", text };
}

function parseAttribute(state: ParserState): Attribute | null {
  const nameToken = current(state);
  if (nameToken.type !== "identifier") {
    error(state, nameToken, "hcl.parse.attribute-name", "Expected an attribute name.");
    state.index += 1;
    return null;
  }
  state.index += 1;
  if (!(current(state).type === "punct" && current(state).value === "=")) {
    error(state, current(state), "hcl.parse.attribute-equals", `Expected = after attribute "${nameToken.value}".`);
    return { name: nameToken.value, value: { kind: "null" }, line: nameToken.line, column: nameToken.column };
  }
  state.index += 1;
  const value = parseValue(state);
  return {
    name: nameToken.value,
    value: value ?? { kind: "null" },
    line: nameToken.line,
    column: nameToken.column,
  };
}

function parseBlock(state: ParserState): Block | null {
  const typeToken = current(state);
  if (typeToken.type !== "identifier") {
    return null;
  }
  const labelTokens: string[] = [];
  let lookahead = 1;
  while (peek(state, lookahead).type === "string") {
    const labelToken = peek(state, lookahead);
    labelTokens.push(labelToken.value);
    lookahead += 1;
  }
  const afterLabels = peek(state, lookahead);
  if (!(afterLabels.type === "punct" && afterLabels.value === "{")) {
    return null;
  }
  state.index += 1;
  const labels: string[] = labelTokens;
  for (let n = 0; n < labels.length; n++) {
    state.index += 1;
  }
  state.index += 1;

  const attributes: Attribute[] = [];
  const blocks: Block[] = [];

  for (;;) {
    skipNewlines(state);
    const token = current(state);
    if (token.type === "eof") {
      error(state, typeToken, "hcl.parse.block-unterminated", `Block "${typeToken.value}" is not terminated with }.`);
      break;
    }
    if (token.type === "punct" && token.value === "}") {
      state.index += 1;
      break;
    }
    if (token.type === "punct" && (token.value === "," || token.value === ";")) {
      state.index += 1;
      continue;
    }
    if (token.type === "identifier") {
      const next = peek(state, 1);
      if (next.type === "punct" && next.value === "=") {
        const attribute = parseAttribute(state);
        if (attribute !== null) attributes.push(attribute);
        continue;
      }
      if (next.type === "string" || (next.type === "punct" && next.value === "{")) {
        const block = parseBlock(state);
        if (block !== null) blocks.push(block);
        continue;
      }
      error(state, token, "hcl.parse.unknown", `Unexpected identifier "${token.value}" inside block.`);
      state.index += 1;
      continue;
    }
    error(state, token, "hcl.parse.unexpected", `Unexpected token "${token.value}".`);
    state.index += 1;
  }

  return {
    type: typeToken.value,
    labels,
    attributes,
    blocks,
    line: typeToken.line,
    column: typeToken.column,
  };
}

export function parse(input: string): ParseResult {
  const { tokens, diagnostics } = lex(input);
  const state: ParserState = { tokens, index: 0, diagnostics: [...diagnostics] };
  const blocks: Block[] = [];

  for (;;) {
    skipNewlines(state);
    const token = current(state);
    if (token.type === "eof") break;
    if (token.type === "identifier") {
      const next = peek(state, 1);
      const isAttribute =
        next.type === "punct" && next.value === "=";
      if (isAttribute) {
        const attribute = parseAttribute(state);
        if (attribute !== null) {
          let root = blocks.find((b) => b.type === "__root__");
          if (root === undefined) {
            root = {
              type: "__root__",
              labels: [],
              attributes: [],
              blocks: [],
              line: attribute.line,
              column: attribute.column,
            };
            blocks.push(root);
          }
          root.attributes.push(attribute);
        }
        continue;
      }
      const block = parseBlock(state);
      if (block !== null) {
        blocks.push(block);
      } else {
        const attribute = parseAttribute(state);
        if (attribute !== null) {
          let root = blocks.find((b) => b.type === "__root__");
          if (root === undefined) {
            root = {
              type: "__root__",
              labels: [],
              attributes: [],
              blocks: [],
              line: attribute.line,
              column: attribute.column,
            };
            blocks.push(root);
          }
          root.attributes.push(attribute);
        }
      }
      continue;
    }
    error(state, token, "hcl.parse.top-level", `Unexpected token "${token.value}" at top level.`);
    state.index += 1;
  }

  return { blocks, diagnostics: state.diagnostics };
}