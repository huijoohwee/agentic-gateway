import type { LarkDatabaseProjection } from './lark-base-database-projection.mjs';
import type { LarkCliIdentity } from './lark-cli.mjs';

export const LARK_BASE_LIMITS: Readonly<{
  maxRows: 2000; maxFields: 1000; maxColumns: 64; maxPages: 10; maxRequests: 24;
  maxBytes: 480000; maxRequestBytes: 16000; maxStringBytes: 1024; timeoutMs: 30000;
}>;
export interface LarkBaseReadEffect {
  readonly provider: 'lark';
  readonly sourceId: string;
  readonly baseToken: string;
  readonly tableId: string;
  readonly viewId: string | null;
  readonly identity: 'user';
  readonly principalId: string;
  readonly operation: 'fields' | 'records';
  readonly endpoint: string;
  readonly method: 'GET' | 'POST';
  readonly bodyJson: string | null;
}
export interface LarkBaseBinding {
  sourceId: string;
  baseToken: string;
  tableId: string;
  viewId?: string;
  identity: 'user';
  principalId: string;
  fieldIds?: readonly string[];
  fieldNames?: readonly string[];
  reserve(effect: Readonly<LarkBaseReadEffect>): {
    effect: Readonly<LarkBaseReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  } | Promise<{
    effect: Readonly<LarkBaseReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  }>;
}
export interface LarkBaseCliBinding {
  sourceId: string;
  baseToken: string;
  tableId: string;
  viewId?: string;
  principalId: string;
  fieldIds?: readonly string[];
  fieldNames?: readonly string[];
}
export interface LarkBaseCliOptions {
  timeoutMs?: number;
  binary?: string;
  profile?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  expiresInMs?: number;
  cacheMs?: number;
  now?: () => number;
  execFileImpl?: typeof import('node:child_process').execFile;
  authorize?: (effect: Readonly<LarkBaseReadEffect>, session: Readonly<LarkCliIdentity>) => void | Promise<void>;
}
export interface LarkBaseSource {
  readonly provider: 'lark-base';
  readonly sourceId: string;
  readonly tableId: string;
  readonly viewId: string | null;
  readonly identity: 'user';
  readonly principalId: string;
}
export type LarkBaseLoss = Readonly<{ fieldId: string; kind: 'rich-text-display' }>;
export interface LarkBaseSnapshot {
  readonly contract: 'record-snapshot/v1';
  readonly source: LarkBaseSource;
  readonly fetchedAt: string;
  readonly completeness: 'query-window';
  readonly transactionallyConsistent: false;
  readonly columns: ReadonlyArray<Readonly<{ id: string; name: string; kind: 'text' | 'number' | 'boolean' }>>;
  readonly rows: ReadonlyArray<Readonly<{ id: string; [fieldId: string]: string | number | boolean | null }>>;
  readonly rawRecords: ReadonlyArray<Readonly<{ id: string; fields: Readonly<Record<string, unknown>> }>>;
  readonly losses: ReadonlyArray<LarkBaseLoss>;
}
export interface LarkBaseProjection extends Omit<LarkDatabaseProjection, 'provenance'> {
  readonly provenance: Readonly<LarkBaseSource & {
    fetchedAt: string; completeness: 'query-window'; transactionallyConsistent: false;
    losses: ReadonlyArray<LarkBaseLoss>;
  }>;
}
export function createLarkBaseClient(binding: LarkBaseBinding, options?: { fetchImpl?: typeof fetch; timeoutMs?: number }): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkBaseSnapshot>;
  clear(): void;
}>;
export function createLarkBaseCliClient(binding: LarkBaseCliBinding, options?: LarkBaseCliOptions): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkBaseSnapshot>;
  clear(): void;
}>;
export function projectLarkBaseSnapshot(snapshot: LarkBaseSnapshot, mapping: { id: string; name: string }): LarkBaseProjection;
