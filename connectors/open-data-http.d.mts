export const OPEN_DATA_HTTP_LIMITS: Readonly<{
  defaultTimeoutMs: 10000;
  maxTimeoutMs: 30000;
  defaultMaxBytes: 262144;
  maxAllowedBytes: 480000;
  defaultSpacingMs: 50;
  maxRetries: 2;
  baseBackoffMs: 200;
  defaultCacheEntries: 128;
  defaultCacheMaxBytes: 2097152;
}>;

export const FRESHNESS_THRESHOLDS_DAYS: Readonly<{
  freshMaxDays: 60;
  staleMaxDays: 365;
}>;

export type OpenDataFreshness = 'fresh' | 'stale' | 'frozen' | 'unknown';

export interface OpenDataProvenance {
  readonly authority: false;
  readonly costUsd: 0;
  readonly publisher: string;
  readonly sourceId: string;
  readonly sourceUrl: string;
  readonly licence: string;
  readonly retrievedAt: string;
  readonly observedPeriod: string | null;
  readonly unit: string | null;
  readonly freshness: OpenDataFreshness;
  readonly cached: boolean;
  readonly caveats: readonly string[];
}

export interface OpenDataCache {
  get<T = unknown>(key: string): T | null;
  set(key: string, value: unknown, ttlMs?: number): boolean;
  delete(key: string): void;
  clear(): void;
  stats(): { entries: number; totalBytes: number; maxEntries: number; maxBytes: number };
}

export interface OpenDataGetJsonRequest {
  origin: string;
  path: string;
  query?: Record<string, string | number | boolean | null | undefined> | URLSearchParams | null;
  headers?: Record<string, string> | null;
  authScopeSecret?: string;
  ttlMs?: number;
  maxBytes?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface OpenDataGetJsonResult<T = unknown> {
  data: T;
  byteLength: number;
  retrievedAt: string;
  sanitizedUrl: string;
  cached: boolean;
}

export interface OpenDataHttpClient {
  readonly allowedOrigins: readonly string[];
  readonly cache: OpenDataCache | null;
  getJson<T = unknown>(request: OpenDataGetJsonRequest): Promise<OpenDataGetJsonResult<T>>;
}

export function hashCacheScope(secretIdentity?: string): Promise<string>;

export function classifyOpenDataFreshness(
  observedAt: string | number | null | undefined,
  options?: { nowMs?: number; freshMaxDays?: number; staleMaxDays?: number },
): OpenDataFreshness;

export function detectEnvelopeError<T>(payload: T): T;

export function sanitizeSourceUrl(rawUrl: string): string;

export function buildProvenanceEnvelope(options?: {
  publisher?: string;
  sourceId?: string;
  sourceUrl?: string;
  licence?: string;
  retrievedAt?: string;
  observedPeriod?: string | null;
  unit?: string | null;
  freshness?: OpenDataFreshness;
  cached?: boolean;
  caveats?: readonly string[];
}): OpenDataProvenance;

export function createOpenDataCache(options?: {
  maxEntries?: number;
  maxBytes?: number;
  now?: () => number;
}): OpenDataCache;

/** At most `limit` requests in any `windowMs`. A call that would wait longer than `maxWaitMs` fails with `OPEN_DATA_RATE_LIMITED`. */
export interface OpenDataQuota {
  limit: number;
  windowMs: number;
  maxWaitMs?: number;
}

export function createSpacingGate(options?: {
  minIntervalMs?: number;
  quota?: Required<OpenDataQuota> | null;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Readonly<{ schedule(signal?: AbortSignal): Promise<void>; pause(): void }>;

export function createOpenDataHttpClient(options: {
  allowedOrigins: readonly string[];
  fetchImpl?: typeof fetch;
  cache?: OpenDataCache | null;
  spacingMs?: number;
  maxBytes?: number;
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  /** Sent as `User-Agent` unless a call names its own. Unset by default. */
  userAgent?: string | null;
  /** Request quotas keyed by allowlisted origin. */
  quotas?: Readonly<Record<string, OpenDataQuota>>;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): OpenDataHttpClient;
