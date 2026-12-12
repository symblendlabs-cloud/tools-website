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

export interface FirestoreEmitResult {
  ok: true;
  output: string;
  notes: Note[];
}

export interface FirestoreEmitError {
  ok: false;
  reasons: Reason[];
}

export type FirestoreEmitOutput = FirestoreEmitResult | FirestoreEmitError;

export interface TargetModule {
  translate: (statement: NormalizedStatement) => FirestoreEmitOutput;
}

function reason(construct: string, message: string, workaround?: string): Reason {
  return {
    code: "FIRESTORE_UNSUPPORTED",
    severity: "error",
    construct,
    target: "firestore",
    message,
    workaround,
  };
}

function jsValue(expr: NormExpr): string | null {
  switch (expr.kind) {
    case "string":
      return JSON.stringify(expr.stringValue ?? "");
    case "number":
      return String(expr.numberValue ?? 0);
    case "boolean":
      return expr.booleanValue === true ? "true" : "false";
    case "null":
      return "null";
    default:
      return null;
  }
}

const OP_MAP: Readonly<Record<string, string>> = {
  "=": "==",
  "!=": "!=",
  "<": "<",
  "<=": "<=",
  ">": ">",
  ">=": ">=",
  "<>": "!=",
};

function whereChain(cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison": {
      const left = cond.left;
      if (left.kind !== "column" || left.column === undefined) return null;
      const op = OP_MAP[cond.operator];
      const value = jsValue(cond.right);
      if (op === undefined || value === null) return null;
      return `.where(${JSON.stringify(left.column.name)}, ${JSON.stringify(op)}, ${value})`;
    }
    case "in": {
      const values = cond.values.map(jsValue);
      if (values.some((v) => v === null)) return null;
      return `.where(${JSON.stringify(cond.column.name)}, "in", [${values.join(", ")}])`;
    }
    default:
      return null;
  }
}

function combineWhere(left: string, right: string): string | null {
  if (left === "" || right === "") return null;
  return left + right;
}

function chainFromCondition(cond: NormCondition): string | null {
  switch (cond.kind) {
    case "comparison":
    case "in":
      return whereChain(cond);
    case "logical": {
      if (cond.operator !== "AND") return null;
      const left = chainFromCondition(cond.left);
      const right = chainFromCondition(cond.right);
      if (left === null || right === null) return null;
      return combineWhere(left, right);
    }
    default:
      return null;
  }
}

function emitSelect(select: NormalizedSelect): FirestoreEmitOutput {
  const collection = select.from.base.table;
  const notes: Note[] = [];
  let chain = `collection(${JSON.stringify(collection)})`;

  if (select.where !== null) {
    const w = chainFromCondition(select.where);
    if (w === null) {
      return { ok: false, reasons: [reason("where", "Firestore queries only support AND-chains of ==, <, <=, >, >=, and in. This WHERE clause is not expressible.")] };
    }
    chain += w;
  }

  const colItems = select.items.filter(
    (i) => !(i.expr.kind === "star"),
  );
  if (colItems.length > 0) {
    const fields = colItems
      .filter((i) => i.expr.kind === "column" && i.expr.column !== undefined)
      .map((i) => i.expr.column?.name ?? "")
      .filter((n) => n !== "");
    if (fields.length !== colItems.length) {
      return { ok: false, reasons: [reason("select-list", "Firestore select() accepts only column projections.")] };
    }
    chain += `.select([${fields.map((f) => JSON.stringify(f)).join(", ")}])`;
  }

  if (select.orderBy.length > 0) {
    for (const o of select.orderBy) {
      chain += `.orderBy(${JSON.stringify(o.column.name)}, ${JSON.stringify(o.direction.toLowerCase())})`;
    }
  }

  if (select.limit.limit !== null) chain += `.limit(${select.limit.limit})`;

  if (select.limit.offset !== null) {
    notes.push({
      code: "FIRESTORE_NO_OFFSET",
      severity: "warn",
      construct: "offset",
      target: "firestore",
      message: "Firestore does not support offset(); use startAfter() with a cursor document.",
    });
  }

  if (select.groupBy.length > 0 || select.items.some((i) => i.expr.kind === "aggregate")) {
    notes.push({
      code: "FIRESTORE_AGG_NOT_EMITTED",
      severity: "warn",
      construct: "aggregate",
      target: "firestore",
      message: "Aggregations are not emitted; use Firestore count()/sum()/avg() aggregation queries separately.",
    });
  }

  return { ok: true, output: `${chain};`, notes };
}

function emitInsert(insert: NormalizedInsert): FirestoreEmitOutput {
  const collection = insert.table.table;
  const docs = insert.values.map((row) => {
    const doc: Record<string, unknown> = {};
    row.forEach((value, idx) => {
      const col = insert.columns[idx];
      if (col !== undefined) doc[col] = value.kind === "string" ? value.stringValue ?? "" : value.kind === "number" ? value.numberValue ?? 0 : value.kind === "boolean" ? value.booleanValue ?? false : null;
    });
    return doc;
  });
  if (docs.length === 1) {
    return { ok: true, output: `db.collection(${JSON.stringify(collection)}).add(${JSON.stringify(docs[0])});`, notes: [] };
  }
  const lines = docs.map((d) => `db.collection(${JSON.stringify(collection)}).add(${JSON.stringify(d)});`);
  return { ok: true, output: lines.join("\n"), notes: [] };
}

function emitUpsert(upsert: NormalizedUpsert): FirestoreEmitOutput {
  const collection = upsert.table.table;
  const doc: Record<string, unknown> = {};
  upsert.columns.forEach((col, idx) => {
    const value = upsert.values[idx];
    if (value !== undefined) {
      doc[col] = value.kind === "string" ? value.stringValue ?? "" : value.kind === "number" ? value.numberValue ?? 0 : value.kind === "boolean" ? value.booleanValue ?? false : null;
    }
  });
  const docId = upsert.conflictTarget.length > 0 ? `${upsert.conflictTarget[0]}` : "1";
  const out = `db.collection(${JSON.stringify(collection)}).doc(${JSON.stringify(docId)}).set(${JSON.stringify(doc)}, { merge: true });`;
  return { ok: true, output: out, notes: [] };
}

function emitUpdate(update: NormalizedUpdate): FirestoreEmitOutput {
  const collection = update.table.table;
  const patch: Record<string, unknown> = {};
  for (const a of update.assignments) {
    patch[a.column.name] =
      a.value.kind === "string" ? a.value.stringValue ?? ""
      : a.value.kind === "number" ? a.value.numberValue ?? 0
      : a.value.kind === "boolean" ? a.value.booleanValue ?? false
      : null;
  }
  if (update.where !== null) {
    const w = chainFromCondition(update.where);
    if (w === null) {
      return { ok: false, reasons: [reason("where", "Firestore update requires a document reference; complex WHERE clauses are not supported.")] };
    }
  }
  const out = `db.collection(${JSON.stringify(collection)}).doc(<docId>).update(${JSON.stringify(patch)});`;
  return {
    ok: true,
    output: out,
    notes: [
      {
        code: "FIRESTORE_DOC_ID",
        severity: "warn",
        construct: "update",
        target: "firestore",
        message: "Firestore updates target a single document; replace <docId> with the actual document id.",
      },
    ],
  };
}

function emitDelete(del: NormalizedDelete): FirestoreEmitOutput {
  const collection = del.table.table;
  return {
    ok: true,
    output: `db.collection(${JSON.stringify(collection)}).doc(<docId>).delete();`,
    notes: [
      {
        code: "FIRESTORE_DOC_ID",
        severity: "warn",
        construct: "delete",
        target: "firestore",
        message: "Firestore deletes target a single document; replace <docId> with the actual document id.",
      },
    ],
  };
}

export function translate(statement: NormalizedStatement): FirestoreEmitOutput {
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
    case "create-table":
    case "alter-table":
    case "drop-table":
    case "create-index":
    case "drop-index":
    case "create-view":
    case "drop-view":
      return {
        ok: false,
        reasons: [reason(statement.kind, `Firestore is schema-less and has no ${statement.kind} statements.`, "Manage indexes via firestore.indexes.json.")],
      };
    default:
      return { ok: false, reasons: [reason(statement.kind, `Firestore does not support ${statement.kind} statements.`)] };
  }
}