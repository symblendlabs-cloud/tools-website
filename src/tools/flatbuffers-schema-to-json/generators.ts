import type {
  EnumDef,
  Field,
  FieldType,
  JsonSchemaDoc,
  JsonSchemaNode,
  Schema,
  ScalarType,
  StructDef,
  TableDef,
  TypeDef,
  UnionDef,
} from "./types";

const JSON_SCHEMA_DRAFT = "https://json-schema.org/draft/2020-12/schema";

function scalarToJsonSchema(scalar: ScalarType): JsonSchemaNode {
  switch (scalar) {
    case "bool":
      return { type: "boolean" };
    case "byte":
    case "ubyte":
    case "short":
    case "ushort":
    case "int":
    case "uint":
    case "long":
    case "ulong":
      return { type: "integer" };
    case "float":
    case "double":
      return { type: "number" };
    case "string":
    default:
      return { type: "string" };
  }
}

function refName(name: string, namespace?: string[]): string {
  if (namespace && namespace.length) {
    return `#/$defs/${namespace.join("_")}_${name}`;
  }
  return `#/$defs/${name}`;
}

function defKey(name: string, namespace?: string[]): string {
  if (namespace && namespace.length) {
    return `${namespace.join("_")}_${name}`;
  }
  return name;
}

function fieldTypeToJsonSchema(type: FieldType): JsonSchemaNode {
  switch (type.kind) {
    case "scalar":
      return scalarToJsonSchema(type.scalar);
    case "named":
      return { $ref: refName(type.name, type.namespace) };
    case "vector":
      return { type: "array", items: fieldTypeToJsonSchema(type.element) };
    case "array": {
      const items = fieldTypeToJsonSchema(type.element);
      return { type: "array", items };
    }
    default:
      return { type: "string" };
  }
}

function buildObjectNode(def: TableDef | StructDef): JsonSchemaNode {
  const properties: Record<string, JsonSchemaNode> = {};
  const required: string[] = [];
  for (const field of def.fields) {
    properties[field.name] = fieldTypeToJsonSchema(field.type);
    if (field.attributes.some((a) => a.name === "required")) {
      required.push(field.name);
    }
  }
  const node: JsonSchemaNode = {
    type: "object",
    properties,
    additionalProperties: false,
  };
  if (required.length) {
    (node as { required?: string[] }).required = required;
  }
  return node;
}

function buildEnumNode(def: EnumDef): JsonSchemaNode {
  const names = def.members.map((m) => m.name);
  return { type: "string", enum: names };
}

function buildUnionNode(def: UnionDef): JsonSchemaNode {
  const options: JsonSchemaNode[] = def.members
    .filter((m) => m.name !== "NONE")
    .map((m) => ({ $ref: refName(m.name) }));
  if (options.length === 0) {
    return { type: "string" };
  }
  return { oneOf: options };
}

function buildDefNode(def: TypeDef): JsonSchemaNode {
  if (def.kind === "enum") return buildEnumNode(def);
  if (def.kind === "union") return buildUnionNode(def);
  return buildObjectNode(def);
}

export function generateJsonSchema(schema: Schema): JsonSchemaDoc {
  const $defs: Record<string, JsonSchemaNode> = {};
  for (const def of schema.types) {
    $defs[defKey(def.name, def.namespace)] = buildDefNode(def);
  }

  const doc: JsonSchemaDoc = {
    $schema: JSON_SCHEMA_DRAFT,
    $defs,
  };

  if (schema.rootType) {
    const rootKey = defKey(schema.rootType.name, schema.rootType.namespace);
    if ($defs[rootKey]) {
      doc.$ref = `#/$defs/${rootKey}`;
      doc.title = schema.rootType.name;
    }
  }

  return doc;
}

function sampleScalar(scalar: ScalarType): unknown {
  switch (scalar) {
    case "bool":
      return true;
    case "byte":
    case "ubyte":
    case "short":
    case "ushort":
    case "int":
    case "uint":
    case "long":
    case "ulong":
      return 0;
    case "float":
    case "double":
      return 0;
    case "string":
    default:
      return "";
  }
}

function sampleFieldType(
  type: FieldType,
  schema: Schema,
  depth: number,
): unknown {
  if (depth > 8) return null;
  switch (type.kind) {
    case "scalar":
      return sampleScalar(type.scalar);
    case "named": {
      const def = resolveType(schema, type.name, type.namespace);
      return def ? sampleType(def, schema, depth + 1) : null;
    }
    case "vector":
      return [sampleFieldType(type.element, schema, depth + 1)];
    case "array":
      return [sampleFieldType(type.element, schema, depth + 1)];
    default:
      return null;
  }
}

function resolveType(
  schema: Schema,
  name: string,
  namespace?: string[],
): TypeDef | undefined {
  if (namespace && namespace.length) {
    const found = schema.types.find(
      (t) =>
        t.name === name &&
        t.namespace &&
        t.namespace.join(".") === namespace.join("."),
    );
    if (found) return found;
  }
  return schema.types.find((t) => t.name === name);
}

function sampleType(def: TypeDef, schema: Schema, depth: number): unknown {
  if (def.kind === "enum") {
    return def.members[0]?.name ?? "";
  }
  if (def.kind === "union") {
    const member = def.members.find((m) => m.name !== "NONE");
    return member ? member.name : "NONE";
  }
  const obj: Record<string, unknown> = {};
  for (const field of def.fields) {
    obj[field.name] = sampleFieldType(field.type, schema, depth);
  }
  return obj;
}

export function generateJsonSample(schema: Schema): unknown {
  if (schema.rootType) {
    const def = resolveType(
      schema,
      schema.rootType.name,
      schema.rootType.namespace,
    );
    if (def) {
      return sampleType(def, schema, 0);
    }
  }
  const firstTable = schema.types.find((t) => t.kind === "table");
  if (firstTable) {
    return sampleType(firstTable, schema, 0);
  }
  const firstStruct = schema.types.find((t) => t.kind === "struct");
  if (firstStruct) {
    return sampleType(firstStruct, schema, 0);
  }
  return null;
}