import type {
  Diagnostic,
  EnumBaseType,
  EnumDef,
  EnumMember,
  Field,
  FieldAttribute,
  FieldType,
  Schema,
  ScalarType,
  StructDef,
  TableDef,
  TypeDef,
  UnionDef,
  UnionMember,
} from "./types";

const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const WARN_INPUT_BYTES = 500 * 1024;

const SCALARS: ReadonlySet<string> = new Set([
  "byte",
  "ubyte",
  "bool",
  "short",
  "ushort",
  "int",
  "uint",
  "float",
  "long",
  "ulong",
  "double",
  "string",
]);

const ENUM_BASE_TYPES: ReadonlySet<string> = new Set([
  "byte",
  "ubyte",
  "short",
  "ushort",
  "int",
  "uint",
  "long",
  "ulong",
]);

const UNSUPPORTED_KEYWORDS = new Set(["rpc_service", "flexbuffer"]);

interface Token {
  value: string;
  line: number;
  column: number;
}

class Lexer {
  private src: string;
  private pos = 0;
  private line = 1;
  private col = 1;
  private tokens: Token[] = [];

  constructor(src: string) {
    this.src = src;
  }

  tokenize(): { tokens: Token[]; diagnostics: Diagnostic[] } {
    const diagnostics: Diagnostic[] = [];
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos] as string;
      if (ch === "\r") {
        this.pos += 1;
        continue;
      }
      if (ch === "\n") {
        this.advance();
        continue;
      }
      if (ch === " " || ch === "\t") {
        this.advance();
        continue;
      }
      if (ch === "/" && this.src[this.pos + 1] === "/") {
        while (this.pos < this.src.length && this.src[this.pos] !== "\n") {
          this.pos += 1;
        }
        continue;
      }
      if (ch === "/" && this.src[this.pos + 1] === "*") {
        const startLine = this.line;
        const startCol = this.col;
        this.pos += 2;
        this.col += 2;
        let closed = false;
        while (this.pos < this.src.length) {
          if (this.src[this.pos] === "*" && this.src[this.pos + 1] === "/") {
            this.pos += 2;
            this.col += 2;
            closed = true;
            break;
          }
          this.advance();
        }
        if (!closed) {
          diagnostics.push({
            code: "unterminated-block",
            severity: "error",
            message: "Unterminated block comment.",
            line: startLine,
            column: startCol,
          });
        }
        continue;
      }
      if (
        ch === "{" ||
        ch === "}" ||
        ch === "[" ||
        ch === "]" ||
        ch === "(" ||
        ch === ")" ||
        ch === ":" ||
        ch === ";" ||
        ch === "=" ||
        ch === "," ||
        ch === "."
      ) {
        this.tokens.push({ value: ch, line: this.line, column: this.col });
        this.advance();
        continue;
      }
      if (ch === '"' || ch === "'") {
        const quote = ch;
        const startLine = this.line;
        const startCol = this.col;
        this.advance();
        let value = "";
        let closed = false;
        while (this.pos < this.src.length) {
          const c = this.src[this.pos];
          if (c === "\\") {
            value += c + (this.src[this.pos + 1] ?? "");
            this.pos += 2;
            this.col += 2;
            continue;
          }
          if (c === quote) {
            this.advance();
            closed = true;
            break;
          }
          value += c;
          this.advance();
        }
        if (!closed) {
          diagnostics.push({
            code: "unterminated-block",
            severity: "error",
            message: "Unterminated string literal.",
            line: startLine,
            column: startCol,
          });
        }
        this.tokens.push({
          value: `"${value}"`,
          line: startLine,
          column: startCol,
        });
        continue;
      }
      if (this.isIdentStart(ch)) {
        const startLine = this.line;
        const startCol = this.col;
        let value = "";
        while (this.pos < this.src.length) {
          const c = this.src[this.pos] as string;
          if (!this.isIdentPart(c)) break;
          value += c;
          this.advance();
        }
        this.tokens.push({ value, line: startLine, column: startCol });
        continue;
      }
      // Unknown character: skip silently to be forgiving.
      if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(this.src[this.pos + 1] ?? ""))) {
        const startLine = this.line;
        const startCol = this.col;
        let value = "";
        if (ch === "-") {
          value += "-";
          this.advance();
        }
        while (this.pos < this.src.length && /[0-9]/.test(this.src[this.pos] as string)) {
          value += this.src[this.pos] as string;
          this.advance();
        }
        this.tokens.push({ value, line: startLine, column: startCol });
        continue;
      }
      // Unknown character: skip silently to be forgiving.
      this.advance();
    }
    return { tokens: this.tokens, diagnostics };
  }

  private advance(): void {
    const ch = this.src[this.pos] as string;
    this.pos += 1;
    if (ch === "\n") {
      this.line += 1;
      this.col = 1;
    } else {
      this.col += 1;
    }
  }

  private isIdentStart(ch: string): boolean {
    return /[A-Za-z_]/.test(ch);
  }

  private isIdentPart(ch: string): boolean {
    return /[A-Za-z0-9_]/.test(ch);
  }
}

class Parser {
  private tokens: Token[];
  private pos = 0;
  private diagnostics: Diagnostic[] = [];
  private types: TypeDef[] = [];
  private knownNames = new Map<string, TypeDef>();
  private activeNamespace: string[] = [];
  private schema: Schema = {
    namespaces: [],
    includes: [],
    attributes: [],
    types: [],
  };

  constructor(tokens: Token[], initialDiagnostics: Diagnostic[]) {
    this.tokens = tokens;
    this.diagnostics.push(...initialDiagnostics);
  }

  parse(): { schema: Schema; diagnostics: Diagnostic[] } {
    while (!this.eof()) {
      const tok = this.peek();
      if (!tok) break;
      const value = tok.value;
      if (value === "namespace") {
        this.parseNamespace();
      } else if (value === "include" || value === "import") {
        this.parseInclude(value);
      } else if (value === "attribute") {
        this.parseAttributeDecl();
      } else if (value === "file_identifier") {
        this.parseFileIdentifier();
      } else if (value === "file_extension") {
        this.parseFileExtension();
      } else if (value === "root_type") {
        this.parseRootType();
      } else if (value === "table") {
        this.parseStructLike("table");
      } else if (value === "struct") {
        this.parseStructLike("struct");
      } else if (value === "enum") {
        this.parseEnum();
      } else if (value === "union") {
        this.parseUnion();
      } else if (UNSUPPORTED_KEYWORDS.has(value)) {
        this.diagnostics.push({
          code: "unsupported-construct",
          severity: "warning",
          message: `Construct "${value}" is not supported in v1 and was skipped.`,
          line: tok.line,
          column: tok.column,
        });
        this.skipStatement();
      } else if (value === ";") {
        this.next();
      } else {
        this.diagnostics.push({
          code: "unsupported-construct",
          severity: "warning",
          message: `Unexpected token "${value}" at top level; skipped.`,
          line: tok.line,
          column: tok.column,
        });
        this.skipStatement();
      }
    }
    this.schema.types = this.types;
    return { schema: this.schema, diagnostics: this.diagnostics };
  }

  private parseNamespace(): void {
    this.next(); // namespace
    const ns = this.parseQualifiedName();
    if (ns) {
      this.schema.namespaces.push(ns);
      this.activeNamespace = ns;
    }
    this.expect(";");
  }

  private parseInclude(keyword: string): void {
    this.next();
    const tok = this.peek();
    if (!tok) return;
    if (tok.value.startsWith('"')) {
      this.schema.includes.push(tok.value.slice(1, -1));
      this.next();
      this.diagnostics.push({
        code: "unresolved-include",
        severity: "warning",
        message: `Include "${tok.value.slice(1, -1)}" is not resolved; external files are not loaded.`,
        line: tok.line,
        column: tok.column,
      });
    } else {
      this.diagnostics.push({
        code: "unresolved-include",
        severity: "warning",
        message: `Malformed ${keyword} statement.`,
        line: tok.line,
        column: tok.column,
      });
      this.skipStatement();
      return;
    }
    this.expect(";");
  }

  private parseAttributeDecl(): void {
    this.next(); // attribute
    const value = this.peek();
    if (!value || value.value === ";") {
      this.expect(";");
      return;
    }
    if (value.value.startsWith('"')) {
      this.schema.attributes.push(value.value.slice(1, -1));
    } else {
      this.schema.attributes.push(value.value);
    }
    this.next();
    this.expect(";");
  }

  private parseFileIdentifier(): void {
    this.next();
    const tok = this.peek();
    if (tok && tok.value.startsWith('"')) {
      this.schema.fileIdentifier = tok.value.slice(1, -1);
      this.next();
    }
    this.expect(";");
  }

  private parseFileExtension(): void {
    this.next();
    const tok = this.peek();
    if (tok && tok.value.startsWith('"')) {
      this.schema.fileExtension = tok.value.slice(1, -1);
      this.next();
    }
    this.expect(";");
  }

  private parseRootType(): void {
    this.next();
    const name = this.parseQualifiedName();
    if (name) {
      const explicitNs = name.slice(0, -1);
      this.schema.rootType = {
        name: name[name.length - 1] as string,
        namespace: explicitNs.length ? explicitNs : this.activeNamespace,
      };
    }
    this.expect(";");
  }

  private parseStructLike(kind: "table" | "struct"): void {
    const startTok = this.peek();
    this.next();
    const nameParts = this.parseQualifiedName();
    if (!nameParts) return;
    const name = nameParts[nameParts.length - 1];
    const explicitNs = nameParts.slice(0, -1);
    const namespace = explicitNs.length ? explicitNs : this.activeNamespace;
    const attributes = this.parseAttributes();
    if (!this.expect("{")) return;
    const fields: Field[] = [];
    while (!this.eof() && this.peek()?.value !== "}") {
      const field = this.parseField();
      if (field) {
        fields.push(field);
      } else {
        break;
      }
    }
    if (!this.expect("}")) return;
    const def: TableDef | StructDef = {
      kind,
      name: name as string,
      namespace: namespace.length ? namespace : undefined,
      fields,
      attributes,
      line: startTok?.line ?? 1,
    };
    this.registerType(`${name}`, def);
    this.types.push(def);
  }

  private parseField(): Field | null {
    const nameTok = this.peek();
    if (!nameTok) return null;
    const line = nameTok.line;

    if (nameTok.value === ";") {
      this.next();
      return null;
    }
    if (nameTok.value === "}") {
      return null;
    }
    if (nameTok.value.startsWith('"')) {
      this.skipStatement();
      return null;
    }

    const fieldName = nameTok.value;
    this.next(); // field name

    if (this.peek()?.value !== ":") {
      this.diagnostics.push({
        code: "unknown-type",
        severity: "error",
        message: `Field "${fieldName}" is missing ":" before its type.`,
        line: nameTok.line,
        column: nameTok.column,
      });
      this.skipStatement();
      return null;
    }
    this.next(); // :

    const type = this.parseFieldType();
    if (!type) {
      this.diagnostics.push({
        code: "unknown-type",
        severity: "error",
        message: `Field "${fieldName}" has an unrecognized type.`,
        line: nameTok.line,
        column: nameTok.column,
      });
      this.skipStatement();
      return null;
    }

    let defaultValue: string | undefined;
    if (this.peek()?.value === "=") {
      this.next();
      const valTok = this.peek();
      if (valTok) {
        defaultValue = valTok.value;
        this.next();
      }
    }

    const attributes = this.parseAttributes();
    this.expect(";");

    return {
      name: fieldName,
      type,
      attributes,
      default: defaultValue,
      line,
    };
  }

  private parseFieldType(): FieldType | null {
    const tok = this.peek();
    if (!tok) return null;
    if (tok.value === "[") {
      this.next();
      const inner = this.parseFieldType();
      if (!this.expect("]")) return null;
      if (!inner) return null;
      return { kind: "vector", element: inner };
    }
    if (tok.value.startsWith('"')) {
      this.next();
      return { kind: "scalar", scalar: "string" };
    }
    if (SCALARS.has(tok.value)) {
      this.next();
      return { kind: "scalar", scalar: tok.value as ScalarType };
    }
    if (tok.value === "[" || tok.value === "(") {
      return null;
    }
    if (this.isIdentifier(tok.value)) {
      // Could be a custom fixed-length array syntax or a named type.
      if (this.peekAt(1)?.value === ":") {
        // Fixed-size array: [T:N] handled above; "T:N" form is not std, skip.
        return null;
      }
      this.next();
      const parts: string[] = [tok.value];
      while (this.peek()?.value === ".") {
        this.next();
        const next = this.peek();
        if (!next) break;
        parts.push(next.value);
        this.next();
      }
      const name = parts[parts.length - 1];
      const namespace = parts.slice(0, -1);
      return {
        kind: "named",
        name: name as string,
        namespace: namespace.length ? namespace : undefined,
      };
    }
    return null;
  }

  private parseEnum(): void {
    const startTok = this.peek();
    this.next();
    const nameParts = this.parseQualifiedName();
    if (!nameParts) return;
    const name = nameParts[nameParts.length - 1];
    const explicitNs = nameParts.slice(0, -1);
    const namespace = explicitNs.length ? explicitNs : this.activeNamespace;

    let baseType: EnumBaseType | undefined;
    let bitFlags = false;
    if (this.peek()?.value === ":") {
      this.next();
      const bt = this.peek();
      if (bt && ENUM_BASE_TYPES.has(bt.value)) {
        baseType = bt.value as EnumBaseType;
        this.next();
      }
    } else {
      const tok = this.peek();
      if (tok && ENUM_BASE_TYPES.has(tok.value)) {
        baseType = tok.value as EnumBaseType;
        this.next();
      }
    }

    const attributes = this.parseAttributes();
    if (attributes.some((a) => a.name === "bit_flags")) {
      bitFlags = true;
    }
    if (!this.expect("{")) return;
    const members: EnumMember[] = [];
    while (!this.eof() && this.peek()?.value !== "}") {
      const nameTok = this.peek();
      if (!nameTok) break;
      if (nameTok.value === "," || nameTok.value === ";") {
        this.next();
        continue;
      }
      const memberName = nameTok.value;
      const line = nameTok.line;
      this.next();
      let value: number | undefined;
      if (this.peek()?.value === "=") {
        this.next();
        const valTok = this.peek();
        if (valTok) {
          const parsed = Number.parseInt(valTok.value, 10);
          if (!Number.isNaN(parsed)) {
            value = parsed;
          }
          this.next();
        }
      }
      members.push({ name: memberName, value, line });
      if (this.peek()?.value === ",") {
        this.next();
      }
    }
    this.expect("}");
    const def: EnumDef = {
      kind: "enum",
      name: name as string,
      namespace: namespace.length ? namespace : undefined,
      baseType,
      bitFlags,
      members,
      attributes,
      line: startTok?.line ?? 1,
    };
    this.registerType(name as string, def);
    this.types.push(def);
  }

  private parseUnion(): void {
    const startTok = this.peek();
    this.next();
    const nameParts = this.parseQualifiedName();
    if (!nameParts) return;
    const name = nameParts[nameParts.length - 1];
    const explicitNs = nameParts.slice(0, -1);
    const namespace = explicitNs.length ? explicitNs : this.activeNamespace;
    const attributes = this.parseAttributes();
    if (!this.expect("{")) return;
    const members: UnionMember[] = [];
    while (!this.eof() && this.peek()?.value !== "}") {
      const tok = this.peek();
      if (!tok) break;
      if (tok.value === "," || tok.value === ";") {
        this.next();
        continue;
      }
      members.push({ name: tok.value, line: tok.line });
      this.next();
      if (this.peek()?.value === ",") {
        this.next();
      }
    }
    this.expect("}");
    const def: UnionDef = {
      kind: "union",
      name: name as string,
      namespace: namespace.length ? namespace : undefined,
      members,
      attributes,
      line: startTok?.line ?? 1,
    };
    this.registerType(name as string, def);
    this.types.push(def);
  }

  private parseAttributes(): FieldAttribute[] {
    const out: FieldAttribute[] = [];
    if (this.peek()?.value !== "(") return out;
    this.next();
    while (!this.eof() && this.peek()?.value !== ")") {
      const tok = this.peek();
      if (!tok) break;
      if (tok.value === ",") {
        this.next();
        continue;
      }
      const name = tok.value;
      this.next();
      let value: string | undefined;
      if (this.peek()?.value === ":") {
        this.next();
        const valTok = this.peek();
        if (valTok) {
          value = valTok.value;
          this.next();
        }
      }
      out.push({ name, value });
    }
    this.expect(")");
    return out;
  }

  private parseQualifiedName(): string[] | null {
    const tok = this.peek();
    if (!tok || !this.isIdentifier(tok.value)) return null;
    const parts: string[] = [tok.value];
    this.next();
    while (this.peek()?.value === ".") {
      this.next();
      const next = this.peek();
      if (!next) break;
      parts.push(next.value);
      this.next();
    }
    return parts;
  }

  private registerType(name: string, def: TypeDef): void {
    if (this.knownNames.has(name)) {
      this.diagnostics.push({
        code: "duplicate-name",
        severity: "warning",
        message: `Duplicate type name "${name}"; last definition wins.`,
        line: def.line,
      });
    }
    this.knownNames.set(name, def);
  }

  private isIdentifier(value: string): boolean {
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(value);
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private peekAt(offset: number): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  private eof(): boolean {
    return this.pos >= this.tokens.length;
  }

  private skipStatement(): void {
    while (!this.eof()) {
      const tok = this.next();
      if (!tok) return;
      if (tok.value === ";") return;
      if (tok.value === "}") return;
    }
  }

  private expect(value: string): boolean {
    const tok = this.peek();
    if (tok && tok.value === value) {
      this.next();
      return true;
    }
    const at = tok ?? { line: this.tokens[this.tokens.length - 1]?.line ?? 1, column: 0 };
    this.diagnostics.push({
      code: "unterminated-block",
      severity: "error",
      message: `Expected "${value}" but found ${tok ? `"${tok.value}"` : "end of input"}.`,
      line: at.line,
      column: at.column,
    });
    return false;
  }
}

export function parseSchema(input: string): {
  schema: Schema;
  diagnostics: Diagnostic[];
} {
  const diagnostics: Diagnostic[] = [];
  const normalized = input.startsWith("\uFEFF") ? input.slice(1) : input;

  if (normalized.trim().length === 0) {
    diagnostics.push({
      code: "empty-input",
      severity: "warning",
      message: "Input is empty. Paste a FlatBuffers (.fbs) schema to generate JSON Schema.",
    });
    return {
      schema: { namespaces: [], includes: [], attributes: [], types: [] },
      diagnostics,
    };
  }

  const bytes = normalized.length;
  if (bytes > MAX_INPUT_BYTES) {
    diagnostics.push({
      code: "size-limit",
      severity: "error",
      message: `Input exceeds ${MAX_INPUT_BYTES} characters and was rejected.`,
    });
    return {
      schema: { namespaces: [], includes: [], attributes: [], types: [] },
      diagnostics,
    };
  }
  if (bytes > WARN_INPUT_BYTES) {
    diagnostics.push({
      code: "size-limit",
      severity: "warning",
      message: `Large input (${bytes} characters). Parsing may take a moment.`,
    });
  }

  const lexer = new Lexer(normalized);
  const { tokens, diagnostics: lexDiagnostics } = lexer.tokenize();
  const parser = new Parser(tokens, lexDiagnostics);
  const result = parser.parse();
  return {
    schema: result.schema,
    diagnostics: [...diagnostics, ...result.diagnostics],
  };
}