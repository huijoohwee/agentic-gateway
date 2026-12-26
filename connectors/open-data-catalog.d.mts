import type { OpenDataProvenance } from './open-data-http.mjs';

export const CORPORATE_ENTITY_CAVEAT: string;
export const SG_OPEN_DATA_LICENCE: 'Singapore Open Data Licence v1.0';

export interface OpenDataJurisdiction {
  readonly id: string;
  readonly countryCode: string;
  readonly name: string;
  readonly defaultLicence: string;
  readonly sourceCount: number;
}

export interface OpenDataSourceDescriptor {
  readonly id: string;
  readonly jurisdiction: string;
  readonly publisher: string;
  readonly origin: string;
  readonly authTier: string;
  readonly optionalEnv?: string | null;
  readonly requiredEnv?: string;
  readonly headerName: string | null;
  readonly defaultTtlMs: number;
  readonly licence: string;
  readonly operations: readonly string[];
}

export interface SgPublicDatasetDescriptor {
  readonly key: string | null;
  readonly datasetId: string;
  readonly jurisdiction: string;
  readonly domain: string;
  readonly agency: string;
  readonly title: string;
  readonly frequency: string;
  readonly unit: string | null;
}

export interface SingStatTableDescriptor {
  readonly key: string | null;
  readonly tableId: string;
  readonly title: string;
  readonly frequency: string;
  readonly unit: string | null;
}

export interface AcraShardDescriptor {
  readonly shard: number;
  readonly prefix: string;
  readonly label: string;
  readonly masterDatasetId: string;
}

export interface BuiltOpenDataRequest {
  readonly provider: string;
  readonly operation: string;
  readonly method: 'GET';
  readonly origin: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string | number>>;
  readonly url: string;
  readonly authTier: 'zero-auth' | 'free-api-key';
  readonly credentialRequired: boolean;
  readonly credentialEnv: string | null;
  readonly symbolicHeaders: Readonly<Record<string, unknown>>;
  readonly ttlMs: number;
  readonly publisher: string;
  readonly licence: string;
  readonly caveats: readonly string[];
}

export interface ProjectedOpenDataResult {
  provider: string;
  operation: string;
  totalCount: number;
  returnedCount: number;
  offset: number;
  hasMore: boolean;
  provenance: OpenDataProvenance;
  records: unknown[];
}

export const OPEN_DATA_JURISDICTIONS: readonly OpenDataJurisdiction[];
export const OPEN_DATA_SOURCES: Readonly<Record<string, OpenDataSourceDescriptor>>;
export const OPEN_DATA_ALLOWED_ORIGINS: readonly string[];
export const SG_PUBLIC_DATASETS: readonly SgPublicDatasetDescriptor[];
export const SG_REALTIME_FEEDS: readonly string[];
export const SG_SINGSTAT_TABLES: readonly SingStatTableDescriptor[];
export const SG_ACRA_SHARDS: readonly AcraShardDescriptor[];

export function listOpenDataSources(filter?: {
  jurisdiction?: string;
  authTier?: string;
}): {
  count: number;
  jurisdictions: readonly OpenDataJurisdiction[];
  sources: OpenDataSourceDescriptor[];
};

export function listOpenDataDatasets(filter?: {
  domain?: string;
  query?: string;
}): {
  count: number;
  datasets: SgPublicDatasetDescriptor[];
};

export function describeOpenDataDataset(keyOrId: string): SgPublicDatasetDescriptor;
export function resolveSingStatTable(keyOrTableId: string): SingStatTableDescriptor;

export function buildOpenDataRequest(spec: {
  provider: string;
  operation: string;
  params?: Record<string, unknown>;
}): BuiltOpenDataRequest;

export function projectOpenDataWire(input: {
  provider: string;
  operation?: string;
  wire: string | Record<string, unknown>;
  limit?: number;
  offset?: number;
  /** The wire already starts at `offset`, as in a live query. Without it, `offset` pages through the wire. */
  offsetApplied?: boolean;
  /** Most recent periods kept in each SingStat series. Defaults to `limit`. */
  columnLimit?: number;
  retrievedAt?: string;
  cached?: boolean;
  nowMs?: number;
  extraCaveats?: readonly string[];
}): ProjectedOpenDataResult;
