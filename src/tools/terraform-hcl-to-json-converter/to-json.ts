import type { Attribute, Block, HclValue } from "./types";

export function valueToJson(value: HclValue): unknown {
  switch (value.kind) {
    case "string":
      return value.value;
    case "number":
      return value.value;
    case "boolean":
      return value.value;
    case "null":
      return null;
    case "list":
      return value.items.map((item) => valueToJson(item));
    case "map": {
      const obj: Record<string, unknown> = {};
      for (const entry of value.entries) {
        obj[entry.key] = valueToJson(entry.value);
      }
      return obj;
    }
    case "reference":
      return "${" + value.text + "}";
    default:
      return null;
  }
}

function attributesToJson(attributes: Attribute[]): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const attribute of attributes) {
    obj[attribute.name] = valueToJson(attribute.value);
  }
  return obj;
}

function childBlocksToJson(blocks: Block[]): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const block of blocks) {
    const value = blockToJson(block);
    const existing = obj[block.type];
    if (existing === undefined) {
      obj[block.type] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      obj[block.type] = [existing, value];
    }
  }
  return obj;
}

function blockToJson(block: Block): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attributesToJson(block.attributes))) {
    obj[key] = value;
  }
  for (const [key, value] of Object.entries(childBlocksToJson(block.blocks))) {
    obj[key] = value;
  }
  return obj;
}

function labelsKey(labels: string[]): string {
  return labels.join(".");
}

export function astToJson(blocks: Block[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const block of blocks) {
    if (block.type === "__root__") {
      Object.assign(result, attributesToJson(block.attributes));
      continue;
    }
    const key = labelsKey(block.labels);
    const body = blockToJson(block);
    const container = result[block.type];

    if (container === undefined) {
      result[block.type] = key.length > 0 ? { [key]: body } : body;
      continue;
    }

    if (key.length === 0) {
      if (typeof container === "object" && container !== null && !Array.isArray(container)) {
        Object.assign(container as Record<string, unknown>, body);
      }
      continue;
    }

    if (typeof container === "object" && container !== null && !Array.isArray(container)) {
      (container as Record<string, unknown>)[key] = body;
    }
  }

  return result;
}

export function toJsonText(blocks: Block[]): string {
  return JSON.stringify(astToJson(blocks), null, 2);
}