import type {
  NormalizedDelete,
  NormalizedInsert,
  NormalizedSelect,
  NormalizedStatement,
  NormalizedUpdate,
  NormalizedUpsert,
  Note,
  NormCondition,
  NormExpr,
  Reason,
} from "../types";

export interface DynamoEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface DynamoEmitError {
  ok: false;
  reasons: Reason[];
}

export type DynamoEmitOutput = DynamoEmitResult | DynamoEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => DynamoEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "DYNAMO_UNSUPPORTED",
    severity: "error",
    construct,
    target: "dynamodb",
    message,
    workaround,
  };
}

interface AttrState {
  names: Record<string, string>;
  values: Record<string, unknown>;
  nameCounter: number;
  valueCounter: number;
}

function newState(): AttrState {
  return { names: {}, values: {}, nameCounter: 0, valueCounter: 0 };
}

function nameToken(state: AttrState, field: string): string {
  for (const key of Object.keys(state.names)) {
    if (state.names[key] === field) return key;
  }
  const token = `#n${state.nameCounter}`;
  state.nameCounter += 1;
  state.names[token] = field;
  return token;
}

function attrValue(expr: NormExpr): Record<string, unknown> {
  switch (expr.kind) {
    case "string":
      return { S: expr.stringValue ?? "" };
    case "number":
      return { N: String(expr.numberValue ?? 0) };
    case "boolean":
      return { BOOL: expr.booleanValue ?? false };
    case "null":
      return { NULL: true };
    default:
      return { S: "" };
  }
}

function valueToken(state: AttrState, expr: NormExpr): string {
  const token = `:v${state.valueCounter}`;
  state.valueCounter += 1;
  state.values[token] = attrValue(expr);
  return token;
}

function conditionExpression(cond: NormCondition, state: AttrState): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = cond.left;
      if (left.kind !== "column" || left.column === undefined) return null;
      const name = nameToken(state, left.column.name);
      const value = valueToken(state, cond.right);
      const op =
        cond.operator === "=" ? "="
        : cond.operator === "!=" || cond.operator === "<>" ? "<>"
        : cond.operator;
      return `${name} ${op} ${value}`;
    }
    case "logical": {
      const left = conditionExpression(cond.left, state);
      const right = conditionExpression(cond.right, state);
      if (left === null || right === null) return null;
      return `(${left} ${cond.operator} ${right})`;
    }
    case "not": {
      const inner = conditionExpression(cond.expr, state);
      if (inner === null) return null;
      return `(NOT ${inner})`;
    }
    case "like": {
      const name = nameToken(state, cond.column.name);
      const value = valueToken(state, { kind: "string", stringValue: cond.pattern.replace(/%/g, "") });
      return `begins_with(${name}, ${value})`;
    }
    case "in": {
      const name = nameToken(state, cond.column.name);
      const tokens = cond.values.map((v) => valueToken(state, v));
      return `${name} IN (${tokens.join(", ")})`;
    }
    case "between": {
      const name = nameToken(state, cond.column.name);
      const low = valueToken(state, cond.low);
      const high = valueToken(state, cond.high);
      return `${name} BETWEEN ${low} AND ${high}`;
    }
    case "is-null": {
      const name = nameToken(state, cond.column.name);
      return cond.negated ? `attribute_exists(${name})` : `attribute_not_exists(${name})`;
    }
    default:
      return null;
  }
}

function tableName(select: NormalizedSelect): string {
  return select.from.base.table;
}

function projectionExpression(select: NormalizedSelect, state: AttrState): string | null {
  if (select.items.length === 1 && select.items[0]?.expr.kind === "star") return null;
  const parts: string[] = [];
  for (const item of select.items) {
    if (item.expr.kind === "column" && item.expr.column !== undefined) {
      parts.push(nameToken(state, item.expr.column.name));
    } else if (item.expr.kind === "aggregate") {
      return null;
    } else {
      return null;
    }
  }
  return parts.length > 0 ? parts.join(", ") : null;
}

function emitSelect(select: NormalizedSelect): DynamoEmitOutput {
  const state = newState();
  const request: Record<string, unknown> = { TableName: tableName(select) };
  const notes: Note[] = [];

  const proj = projectionExpression(select, state);
  if (proj !== null) request.ProjectionExpression = proj;

  if (select.where !== null) {
    const filter = conditionExpression(select.where, state);
    if (filter === null) {
      return { ok: false, reasons: [reason("where", "This WHERE clause cannot be expressed as a DynamoDB FilterExpression.")] };
    }
    request.FilterExpression = filter;
  }

  if (Object.keys(state.names).length > 0) request.ExpressionAttributeNames = state.names;
  if (Object.keys(state.values).length > 0) request.ExpressionAttributeValues = state.values;

  if (select.limit.limit !== null) request.Limit = select.limit.limit;

  if (select.orderBy.length > 0) {
    notes.push({
      code: "DYNAMO_NO_ORDER",
      severity: "warn",
      construct: "order-by",
      target: "dynamodb",
      message: "DynamoDB Scan/Query do not accept an ORDER BY clause; ordering must be applied client-side.",
    });
  }

  return { ok: true, output: JSON.stringify(request, null, 2), notes };
}

function itemFromColumns(columns: string[], values: NormExpr[]): Record<string, unknown> {
  const item: Record<string, unknown> = {};
  columns.forEach((col, idx) => {
    const value = values[idx];
    if (value !== undefined) item[col] = attrValue(value);
  });
  return item;
}

function emitInsert(insert: NormalizedInsert): DynamoEmitOutput {
  const values = insert.values[0];
  if (values === undefined || insert.values.length !== 1) {
    return {
      ok: false,
      reasons: [reason("insert", "DynamoDB PutItem writes a single item at a time; multi-row INSERT is not translatable.", "Issue one PutItem per row.")],
    };
  }
  const request = {
    TableName: insert.table.table,
    Item: itemFromColumns(insert.columns, values),
  };
  return { ok: true, output: JSON.stringify(request, null, 2), notes: [] };
}

function emitUpsert(upsert: NormalizedUpsert): DynamoEmitOutput {
  const state = newState();
  const item = itemFromColumns(upsert.columns, upsert.values);
  const conditions: string[] = [];
  for (const key of upsert.conflictTarget) {
    conditions.push(`attribute_not_exists(${nameToken(state, key)})`);
  }
  const request: Record<string, unknown> = {
    TableName: upsert.table.table,
    Item: item,
  };
  if (conditions.length > 0) request.ConditionExpression = conditions.join(" AND ");
  if (Object.keys(state.names).length > 0) request.ExpressionAttributeNames = state.names;
  return { ok: true, output: JSON.stringify(request, null, 2), notes: [] };
}

function emitUpdate(update: NormalizedUpdate): DynamoEmitOutput {
  const state = newState();
  const sets: string[] = [];
  for (const a of update.assignments) {
    const name = nameToken(state, a.column.name);
    const value = valueToken(state, a.value);
    sets.push(`${name} = ${value}`);
  }
  const request: Record<string, unknown> = {
    TableName: update.table.table,
    UpdateExpression: `SET ${sets.join(", ")}`,
  };
  if (update.where !== null) {
    const cond = conditionExpression(update.where, state);
    if (cond === null) {
      return { ok: false, reasons: [reason("where", "This UPDATE WHERE clause cannot be expressed as a DynamoDB ConditionExpression.")] };
    }
    request.ConditionExpression = cond;
  }
  if (Object.keys(state.names).length > 0) request.ExpressionAttributeNames = state.names;
  if (Object.keys(state.values).length > 0) request.ExpressionAttributeValues = state.values;
  return { ok: true, output: JSON.stringify(request, null, 2), notes: [] };
}

function emitDelete(del: NormalizedDelete): DynamoEmitOutput {
  const state = newState();
  const request: Record<string, unknown> = { TableName: del.table.table };
  if (del.where !== null) {
    const cond = conditionExpression(del.where, state);
    if (cond === null) {
      return { ok: false, reasons: [reason("where", "This DELETE WHERE clause cannot be expressed as a DynamoDB ConditionExpression.")] };
    }
    request.ConditionExpression = cond;
  }
  if (Object.keys(state.names).length > 0) request.ExpressionAttributeNames = state.names;
  if (Object.keys(state.values).length > 0) request.ExpressionAttributeValues = state.values;
  return { ok: true, output: JSON.stringify(request, null, 2), notes: [] };
}

export function translate(statement: NormalizedStatement): DynamoEmitOutput {
  switch (statement.kind) {
    case "select":
      return emitSelect(statement.select);
    case "insert":
      return emitInsert(statement.insert);
    case "upsert":
      return emitUpsert(statement.upsert);
    case "update":
      return emitUpdate(statement.update);
    case "delete":
      return emitDelete(statement.delete);
    case "truncate":
      return {
        ok: false,
        reasons: [reason("truncate", "DynamoDB has no TRUNCATE. Delete items individually or recreate the table.", "Use DeleteItem per key or DeleteTable + CreateTable.")],
      };
    case "create-table":
    case "alter-table":
    case "drop-table":
    case "create-index":
    case "drop-index":
    case "create-view":
    case "drop-view":
      return {
        ok: false,
        reasons: [reason(statement.kind, `DynamoDB DDL (${statement.kind}) is defined via CloudFormation/CDK, not a query language.`, "Manage table structure with infrastructure-as-code.")],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `DynamoDB does not support ${statement.kind} statements.`)] };
  }
}