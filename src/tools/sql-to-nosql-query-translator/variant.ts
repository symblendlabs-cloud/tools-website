import { FORMAT_IDS, getFormat } from "./formats";
import type { FormatId, VariantRef } from "./types";

export interface VariantSpec {
  id: string;
  slug: string;
  source: FormatId;
  target: FormatId;
}

export interface ParsedVariantSlug {
  source: FormatId | null;
  target: FormatId | null;
  raw: string;
}

const SLUG_ALIASES: Readonly<Record<string, FormatId>> = {
  "azure-cosmos-db-sql-api": "azure-cosmos-sql",
  "azure-cosmos-sql-api": "azure-cosmos-sql",
  "cassandra": "cassandra-cql",
  "cql": "cassandra-cql",
  "couchbase": "couchbase-n1ql",
  "n1ql": "couchbase-n1ql",
  "couchdb": "couchdb-mango",
  "mango": "couchdb-mango",
  "cosmos": "azure-cosmos-sql",
  "cosmosdb": "azure-cosmos-sql",
  "es": "elasticsearch-dsl",
  "elasticsearch": "elasticsearch-dsl",
  "influx": "influxdb-flux",
  "influxdb": "influxdb-flux",
  "flux": "influxdb-flux",
  "mongo": "mongodb",
  "cypher": "neo4j-cypher",
  "neo4j": "neo4j-cypher",
  "aql": "arangodb-aql",
  "arangodb": "arangodb-aql",
  "spark": "spark-sql",
  "sqlserver": "mssql",
  "tsql": "mssql",
  "postgresql": "postgres",
  "mariadb": "mariadb",
};

function toFormatId(token: string): FormatId | null {
  const lowered = token.trim().toLowerCase();
  if (lowered === "") return null;
  if ((FORMAT_IDS as ReadonlyArray<string>).includes(lowered)) {
    return lowered as FormatId;
  }
  const alias = SLUG_ALIASES[lowered];
  return alias !== undefined ? alias : null;
}

export function variantSlug(source: FormatId, target: FormatId): string {
  return `${source}-to-${target}`;
}

export function variantId(source: FormatId, target: FormatId): string {
  return `${source}-to-${target}`;
}

export function variantRef(source: FormatId, target: FormatId): VariantRef {
  return { id: variantId(source, target), slug: variantSlug(source, target) };
}

export function parseVariantSlug(slug: string): ParsedVariantSlug {
  const raw = slug.trim().toLowerCase();
  const sep = raw.indexOf("-to-");
  if (sep === -1) {
    return { source: null, target: null, raw };
  }
  const sourceToken = raw.slice(0, sep);
  const targetToken = raw.slice(sep + 4);
  return {
    source: toFormatId(sourceToken),
    target: toFormatId(targetToken),
    raw,
  };
}

export function isVariantSlug(slug: string): boolean {
  const parsed = parseVariantSlug(slug);
  return parsed.source !== null && parsed.target !== null;
}

export function variantLabel(spec: VariantSpec): string {
  const source = getFormat(spec.source);
  const target = getFormat(spec.target);
  return `${source.label} to ${target.label}`;
}

export function relatedVariants(
  current: VariantSpec,
  all: ReadonlyArray<VariantSpec>,
): ReadonlyArray<VariantSpec> {
  const out: VariantSpec[] = [];
  const seen = new Set<string>([current.id]);
  for (const v of all) {
    if (seen.has(v.id)) continue;
    if (v.source === current.source || v.target === current.target) {
      out.push(v);
      seen.add(v.id);
    }
  }
  return out;
}

export function variantsForSource(
  source: FormatId,
  all: ReadonlyArray<VariantSpec>,
): ReadonlyArray<VariantSpec> {
  return all.filter((v) => v.source === source);
}

export function variantsForTarget(
  target: FormatId,
  all: ReadonlyArray<VariantSpec>,
): ReadonlyArray<VariantSpec> {
  return all.filter((v) => v.target === target);
}

export function allVariantSpecs(): ReadonlyArray<VariantSpec> {
  const out: VariantSpec[] = [];
  for (const source of FORMAT_IDS) {
    for (const target of FORMAT_IDS) {
      if (source === target) continue;
      out.push({
        id: variantId(source, target),
        slug: variantSlug(source, target),
        source,
        target,
      });
    }
  }
  return out;
}