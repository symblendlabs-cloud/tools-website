import type { CapabilityEntry, CapabilityStatus, FormatId } from "./types";
import { FORMAT_IDS, formatKind } from "./formats";

export type Construct =
  | "select"
  | "distinct"
  | "aggregate"
  | "group-by"
  | "having"
  | "order-by"
  | "limit"
  | "offset"
  | "where-comparison"
  | "where-like"
  | "where-in"
  | "where-between"
  | "where-null"
  | "where-logical"
  | "join-inner"
  | "join-left"
  | "join-right"
  | "join-full"
  | "join-cross"
  | "join-natural"
  | "subquery"
  | "insert"
  | "upsert"
  | "update"
  | "delete"
  | "truncate"
  | "create-table"
  | "alter-table"
  | "drop-table"
  | "create-index"
  | "drop-index"
  | "create-view"
  | "drop-view";

export interface CapabilityCell {
  status: CapabilityStatus;
  code: string;
  reason: string;
  workaround?: string;
}

export type CapabilityMatrix = Readonly<
  Record<Construct, Readonly<Record<FormatId, CapabilityCell>>>
>;

function translated(): CapabilityCell {
  return { status: "translated", code: "OK", reason: "Fully translatable." };
}

function reported(code: string, reason: string, workaround?: string): CapabilityCell {
  return { status: "reported", code, reason, ...(workaround !== undefined ? { workaround } : {}) };
}

function refused(code: string, reason: string, workaround?: string): CapabilityCell {
  return { status: "refused", code, reason, ...(workaround !== undefined ? { workaround } : {}) };
}

interface Overrides {
  reported?: string;
  refused?: string;
}

function buildRow(
  overrides: Readonly<Partial<Record<FormatId, Overrides>>>,
  reportedReason: string,
  refusedReason: string,
): Readonly<Record<FormatId, CapabilityCell>> {
  const out: Partial<Record<FormatId, CapabilityCell>> = {};
  for (const id of FORMAT_IDS) {
    const ov = overrides[id];
    if (ov?.refused !== undefined) {
      out[id] = refused(ov.refused, refusedReason);
    } else if (ov?.reported !== undefined) {
      out[id] = reported(ov.reported, reportedReason);
    } else {
      out[id] = translated();
    }
  }
  return out as Record<FormatId, CapabilityCell>;
}

const NOSQL_IDS: ReadonlyArray<FormatId> = FORMAT_IDS.filter(
  (id) => formatKind(id) === "nosql",
);

function allExceptSql(overrides: Overrides): Partial<Record<FormatId, Overrides>> {
  const out: Partial<Record<FormatId, Overrides>> = {};
  for (const id of FORMAT_IDS) {
    if (formatKind(id) === "nosql") out[id] = overrides;
  }
  return out;
}

function refusedFor(ids: ReadonlyArray<FormatId>): Partial<Record<FormatId, Overrides>> {
  const out: Partial<Record<FormatId, Overrides>> = {};
  for (const id of ids) out[id] = { refused: "REFUSED" };
  return out;
}

function reportedFor(ids: ReadonlyArray<FormatId>): Partial<Record<FormatId, Overrides>> {
  const out: Partial<Record<FormatId, Overrides>> = {};
  for (const id of ids) out[id] = { reported: "REPORTED" };
  return out;
}

const AGG_REFUSED: ReadonlyArray<FormatId> = ["dynamodb", "redis"];
const ORDER_REFUSED: ReadonlyArray<FormatId> = [];
const ORDER_REPORTED: ReadonlyArray<FormatId> = ["dynamodb", "cassandra-cql"];
const OFFSET_REFUSED: ReadonlyArray<FormatId> = ["dynamodb", "firestore"];
const LIKE_REFUSED: ReadonlyArray<FormatId> = ["dynamodb", "cassandra-cql"];

const WRITE_REFUSED: ReadonlyArray<FormatId> = [
  "dynamodb",
  "elasticsearch-dsl",
  "couchdb-mango",
  "influxdb-flux",
  "redis",
];

const DDL_REFUSED: ReadonlyArray<FormatId> = [
  "dynamodb",
  "firestore",
  "couchbase-n1ql",
  "elasticsearch-dsl",
  "couchdb-mango",
  "azure-cosmos-sql",
  "arangodb-aql",
  "neo4j-cypher",
  "influxdb-flux",
  "redis",
];

export const CAPABILITY: CapabilityMatrix = {
  select: buildRow({}, "", ""),
  distinct: buildRow(
    allExceptSql({ reported: "DISTINCT_NOT_NATIVE" }),
    "DISTINCT is not a first-class concept in this target; the emitter translates it approximately.",
    "",
  ),
  aggregate: buildRow(
    refusedFor(AGG_REFUSED),
    "Aggregations require a separate API in this target.",
    "This target cannot express aggregations in its primary query interface.",
  ),
  "group-by": buildRow(
    refusedFor(AGG_REFUSED),
    "GROUP BY maps to a target-specific aggregation stage.",
    "This target has no group-by stage in its primary query interface.",
  ),
  having: buildRow(
    refusedFor(AGG_REFUSED),
    "HAVING maps to a target-specific post-aggregation filter.",
    "This target has no post-aggregation filter.",
  ),
  "order-by": buildRow(
    {
      ...refusedFor(ORDER_REFUSED),
      ...reportedFor(ORDER_REPORTED),
    },
    "This target does not accept ORDER BY on the query; ordering is applied client-side or requires a clustering key.",
    "This target cannot order results in the query.",
  ),
  limit: buildRow({}, "", ""),
  offset: buildRow(
    refusedFor(OFFSET_REFUSED),
    "This target has no offset; use a cursor or paging token.",
    "This target cannot offset results.",
  ),
  "where-comparison": buildRow({}, "", ""),
  "where-like": buildRow(
    refusedFor(LIKE_REFUSED),
    "LIKE maps to a target-specific prefix or regex match.",
    "This target cannot express LIKE in its WHERE clause.",
  ),
  "where-in": buildRow({}, "", ""),
  "where-between": buildRow({}, "", ""),
  "where-null": buildRow({}, "", ""),
  "where-logical": buildRow({}, "", ""),
  "join-inner": buildRow(
    refusedFor(NOSQL_IDS),
    "",
    "This target has no SQL-style JOIN. Use $lookup, denormalization, or application-side joins.",
  ),
  "join-left": buildRow(refusedFor(NOSQL_IDS), "", "This target has no LEFT JOIN."),
  "join-right": buildRow(refusedFor(NOSQL_IDS), "", "This target has no RIGHT JOIN."),
  "join-full": buildRow(refusedFor(NOSQL_IDS), "", "This target has no FULL JOIN."),
  "join-cross": buildRow(refusedFor(NOSQL_IDS), "", "This target has no CROSS JOIN."),
  "join-natural": buildRow(refusedFor(NOSQL_IDS), "", "This target has no NATURAL JOIN."),
  subquery: buildRow(refusedFor(NOSQL_IDS), "", "This target cannot express SQL subqueries."),
  insert: buildRow(
    refusedFor(WRITE_REFUSED),
    "This target writes through a different API.",
    "This target is read-only in this tool.",
  ),
  upsert: buildRow(
    refusedFor(["dynamodb", "elasticsearch-dsl", "couchdb-mango", "influxdb-flux", "redis"]),
    "UPSERT maps to a target-specific merge operation.",
    "This target has no UPSERT semantics in its query interface.",
  ),
  update: buildRow(
    refusedFor(WRITE_REFUSED),
    "This target updates through a different API.",
    "This target is read-only in this tool.",
  ),
  delete: buildRow(
    refusedFor(WRITE_REFUSED),
    "This target deletes through a different API.",
    "This target is read-only in this tool.",
  ),
  truncate: buildRow(
    refusedFor([
      "dynamodb",
      "couchbase-n1ql",
      "elasticsearch-dsl",
      "firestore",
      "couchdb-mango",
      "azure-cosmos-sql",
      "arangodb-aql",
      "neo4j-cypher",
      "influxdb-flux",
      "redis",
    ]),
    "TRUNCATE maps to a target-specific full-collection delete.",
    "This target has no TRUNCATE.",
  ),
  "create-table": buildRow(refusedFor(DDL_REFUSED), "", "This target defines schema outside its query language."),
  "alter-table": buildRow(refusedFor(DDL_REFUSED), "", "This target defines schema outside its query language."),
  "drop-table": buildRow(refusedFor(DDL_REFUSED), "", "This target defines schema outside its query language."),
  "create-index": buildRow(refusedFor(DDL_REFUSED), "", "This target defines indexes outside its query language."),
  "drop-index": buildRow(refusedFor(DDL_REFUSED), "", "This target defines indexes outside its query language."),
  "create-view": buildRow(refusedFor(DDL_REFUSED), "", "This target has no view concept in its query language."),
  "drop-view": buildRow(refusedFor(DDL_REFUSED), "", "This target has no view concept in its query language."),
};

export function getCapabilityEntry(construct: Construct, format: FormatId): CapabilityEntry {
  const cell = CAPABILITY[construct][format];
  return {
    construct,
    status: cell.status,
    reasonCode: cell.code,
    note: cell.reason,
  };
}

export function allConstructs(): ReadonlyArray<Construct> {
  return Object.keys(CAPABILITY) as Construct[];
}