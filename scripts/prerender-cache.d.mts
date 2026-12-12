export declare const PRERENDER_CACHE_VERSION: number;

export interface PrerenderCacheEntry {
  hash: string;
}

export interface PrerenderCache {
  version: number;
  urls: Record<string, PrerenderCacheEntry>;
  pending: string[];
  cursor: number;
}

export interface SharedInputs {
  implHash: string;
  registryHash: string;
  contentHash: string;
  guideHash: string;
  variantManifestHash: string;
}

export interface UrlHashInputs extends SharedInputs {
  variantEntryHash?: string;
  url: string;
}

export declare function cachePath(root: string): string;
export declare function readCache(root: string): Promise<PrerenderCache>;
export declare function writeCache(root: string, cache: PrerenderCache): Promise<void>;
export declare function sha256(input: string): string;
export declare function hashFile(absPath: string): Promise<string>;
export declare function hashDirectory(absDir: string): Promise<string>;
export declare function hashVariantEntry(entry: unknown): string;
export declare function computeUrlHash(inputs: UrlHashInputs): string;
export declare function buildSharedInputs(
  root: string,
  contentRoot: string,
  toolId: string,
): Promise<SharedInputs>;