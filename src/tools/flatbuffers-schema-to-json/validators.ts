import type { Diagnostic, Field, Schema, TypeDef } from "./types";

const SCALAR_NAMES: ReadonlySet<string> = new Set([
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

const KNOWN_ATTRS: ReadonlySet<string> = new Set([
  "required",
  "deprecated",
  "key",
  "id",
  "force_align",
  "hash",
  "bit_flags",
  "original_order",
  "nested_flatbuffer",
  "flexbuffer",
  "csharp_partial",
  "cpp_type",
  "cpp_ptr_type",
  "shared",
]);

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === "error");
}

function collectTypeNames(schema: Schema): Set<string> {
  const names = new Set<string>();
  for (const t of schema.types) {
    names.add(t.name);
  }
  return names;
}

function validateField(
  field: Field,
  typeNames: Set<string>,
  diagnostics: Diagnostic[],
  seenNames: Set<string>,
  structKind: boolean,
): void {
  if (seenNames.has(field.name)) {
    diagnostics.push({
      code: "duplicate-name",
      severity: "warning",
      message: `Duplicate field name "${field.name}" in the same type; last definition wins.`,
      line: field.line,
    });
  }
  seenNames.add(field.name);

  validateFieldType(field, typeNames, diagnostics);

  if (structKind && field.type.kind === "named") {
    // structs may only contain scalars, enums, or other structs; still warn on table refs at usage time.
  }

  for (const attr of field.attributes) {
    if (!KNOWN_ATTRS.has(attr.name)) {
      diagnostics.push({
        code: "bad-attribute",
        severity: "warning",
        message: `Unknown attribute "${attr.name}" on field "${field.name}".`,
        line: field.line,
      });
    }
    if (attr.name === "id" && attr.value !== undefined) {
      const parsed = Number.parseInt(attr.value, 10);
      if (Number.isNaN(parsed) || parsed < 0) {
        diagnostics.push({
          code: "bad-attribute",
          severity: "warning",
          message: `Attribute "id" on field "${field.name}" must be a non-negative integer.`,
          line: field.line,
        });
      }
    }
  }
}

function validateFieldType(
  field: Field,
  typeNames: Set<string>,
  diagnostics: Diagnostic[],
): void {
  const walk = (kind: Field["type"]["kind"], name?: string): void => {
    if (kind === "scalar") return;
    if (kind === "named") {
      if (name && !typeNames.has(name)) {
        diagnostics.push({
          code: "unknown-type",
          severity: "error",
          message: `Field "${field.name}" references unknown type "${name}".`,
          line: field.line,
        });
      }
      return;
    }
    if (kind === "vector") {
      const element = (field.type as { element: Field["type"] }).element;
      walk(element.kind, element.kind === "named" ? element.name : undefined);
      return;
    }
    if (kind === "array") {
      const element = (field.type as { element: Field["type"] }).element;
      walk(element.kind, element.kind === "named" ? element.name : undefined);
    }
  };
  walk(field.type.kind, field.type.kind === "named" ? field.type.name : undefined);

  if (field.type.kind === "scalar" && !SCALAR_NAMES.has(field.type.scalar)) {
    diagnostics.push({
      code: "unknown-type",
      severity: "error",
      message: `Field "${field.name}" uses unsupported scalar "${field.type.scalar}".`,
      line: field.line,
    });
  }
}

function validateType(
  def: TypeDef,
  typeNames: Set<string>,
  diagnostics: Diagnostic[],
): void {
  const seenNames = new Set<string>();

  if (def.kind === "enum") {
    const memberNames = new Set<string>();
    for (const member of def.members) {
      if (memberNames.has(member.name)) {
        diagnostics.push({
          code: "duplicate-name",
          severity: "warning",
          message: `Duplicate enum member "${member.name}" in "${def.name}".`,
          line: member.line,
        });
      }
      memberNames.add(member.name);
    }
    return;
  }

  if (def.kind === "union") {
    const memberNames = new Set<string>();
    for (const member of def.members) {
      if (!typeNames.has(member.name) && member.name !== "NONE") {
        diagnostics.push({
          code: "unknown-type",
          severity: "error",
          message: `Union "${def.name}" references unknown member "${member.name}".`,
          line: member.line,
        });
      }
      if (memberNames.has(member.name)) {
        diagnostics.push({
          code: "duplicate-name",
          severity: "warning",
          message: `Duplicate union member "${member.name}" in "${def.name}".`,
          line: member.line,
        });
      }
      memberNames.add(member.name);
    }
    for (const attr of def.attributes) {
      if (!KNOWN_ATTRS.has(attr.name)) {
        diagnostics.push({
          code: "bad-attribute",
          severity: "warning",
          message: `Unknown attribute "${attr.name}" on union "${def.name}".`,
          line: def.line,
        });
      }
    }
    return;
  }

  // table or struct
  for (const field of def.fields) {
    validateField(
      field,
      typeNames,
      diagnostics,
      seenNames,
      def.kind === "struct",
    );
  }

  for (const attr of def.attributes) {
    if (!KNOWN_ATTRS.has(attr.name)) {
      diagnostics.push({
        code: "bad-attribute",
        severity: "warning",
        message: `Unknown attribute "${attr.name}" on ${def.kind} "${def.name}".`,
        line: def.line,
      });
    }
  }
}

export function validateSchema(schema: Schema, diagnostics: Diagnostic[]): Diagnostic[] {
  const out: Diagnostic[] = [...diagnostics];

  const typeNames = collectTypeNames(schema);

  const seen = new Set<string>();
  for (const def of schema.types) {
    if (seen.has(def.name)) {
      out.push({
        code: "duplicate-name",
        severity: "warning",
        message: `Duplicate type "${def.name}"; last definition wins.`,
        line: def.line,
      });
    }
    seen.add(def.name);
  }

  for (const def of schema.types) {
    validateType(def, typeNames, out);
  }

  if (!schema.rootType && schema.types.length > 0) {
    out.push({
      code: "missing-root-type",
      severity: "warning",
      message:
        "No root_type declared. Output will include all types in $defs with no top-level $ref.",
    });
  }

  if (schema.rootType) {
    const root = schema.rootType.name;
    if (!typeNames.has(root)) {
      out.push({
        code: "unknown-type",
        severity: "error",
        message: `root_type "${root}" does not match any declared type.`,
      });
    }
  }

  return out;
}