import type { LarkCliIdentity } from './lark-cli.mjs';

export const LARK_DOC_LIMITS: Readonly<{
  maxBytes: number; maxContentBytes: number; timeoutMs: number;
}>;

export interface LarkDocReadEffect {
  readonly provider: 'lark';
  readonly sourceId: string;
  readonly documentId: string;
  readonly identity: 'user';
  readonly principalId: string;
  readonly operation: 'doc-raw-content';
  readonly endpoint: string;
  readonly method: 'GET';
  readonly bodyJson: null;
}

export interface LarkDocBinding {
  sourceId: string;
  documentId: string;
  identity: 'user';
  principalId: string;
  reserve(effect: Readonly<LarkDocReadEffect>): {
    effect: Readonly<LarkDocReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  } | Promise<{
    effect: Readonly<LarkDocReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  }>;
}

export interface LarkDocCliBinding {
  sourceId: string;
  documentId: string;
  principalId: string;
}

export interface LarkDocCliOptions {
  timeoutMs?: number;
  binary?: string;
  profile?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  expiresInMs?: number;
  cacheMs?: number;
  now?: () => number;
  execFileImpl?: typeof import('node:child_process').execFile;
  authorize?: (effect: Readonly<LarkDocReadEffect>, session: Readonly<LarkCliIdentity>) => void | Promise<void>;
}

export interface LarkDocSource {
  readonly provider: 'lark-doc';
  readonly sourceId: string;
  readonly documentId: string;
  readonly identity: 'user';
  readonly principalId: string;
}

export interface LarkDocSnapshot {
  readonly contract: 'doc-content/v1';
  readonly source: LarkDocSource;
  readonly fetchedAt: string;
  readonly completeness: 'query-window';
  readonly transactionallyConsistent: false;
  readonly documentId: string;
  readonly content: string;
  readonly losses: ReadonlyArray<never>;
}

export function createLarkDocClient(binding: LarkDocBinding, options?: { fetchImpl?: typeof fetch; timeoutMs?: number }): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkDocSnapshot>;
  clear(): void;
}>;

export function createLarkDocCliClient(binding: LarkDocCliBinding, options?: LarkDocCliOptions): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkDocSnapshot>;
  clear(): void;
}>;
