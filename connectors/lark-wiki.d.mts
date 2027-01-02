import type { LarkCliIdentity } from './lark-cli.mjs';

export const LARK_WIKI_LIMITS: Readonly<{
  maxBytes: number; maxContentBytes: number; timeoutMs: number;
}>;

export interface LarkWikiReadEffect {
  readonly provider: 'lark';
  readonly sourceId: string;
  readonly spaceId: string;
  readonly nodeToken: string;
  readonly identity: 'user';
  readonly principalId: string;
  readonly operation: 'wiki-node' | 'doc-raw-content';
  readonly endpoint: string;
  readonly method: 'GET';
  readonly bodyJson: null;
}

export interface LarkWikiBinding {
  sourceId: string;
  spaceId: string;
  nodeToken: string;
  identity: 'user';
  principalId: string;
  reserve(effect: Readonly<LarkWikiReadEffect>): {
    effect: Readonly<LarkWikiReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  } | Promise<{
    effect: Readonly<LarkWikiReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  }>;
}

export interface LarkWikiCliBinding {
  sourceId: string;
  spaceId: string;
  nodeToken: string;
  principalId: string;
}

export interface LarkWikiCliOptions {
  timeoutMs?: number;
  binary?: string;
  profile?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  expiresInMs?: number;
  cacheMs?: number;
  now?: () => number;
  execFileImpl?: typeof import('node:child_process').execFile;
  authorize?: (effect: Readonly<LarkWikiReadEffect>, session: Readonly<LarkCliIdentity>) => void | Promise<void>;
}

export interface LarkWikiSource {
  readonly provider: 'lark-wiki';
  readonly sourceId: string;
  readonly spaceId: string;
  readonly nodeToken: string;
  readonly identity: 'user';
  readonly principalId: string;
}

export interface LarkWikiSnapshot {
  readonly contract: 'wiki-node/v1';
  readonly source: LarkWikiSource;
  readonly fetchedAt: string;
  readonly completeness: 'query-window';
  readonly transactionallyConsistent: false;
  readonly spaceId: string;
  readonly nodeToken: string;
  readonly objType: string;
  readonly objToken: string;
  readonly title: string;
  readonly content: string;
  readonly losses: ReadonlyArray<never>;
}

export function createLarkWikiClient(binding: LarkWikiBinding, options?: { fetchImpl?: typeof fetch; timeoutMs?: number }): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkWikiSnapshot>;
  clear(): void;
}>;

export function createLarkWikiCliClient(binding: LarkWikiCliBinding, options?: LarkWikiCliOptions): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkWikiSnapshot>;
  clear(): void;
}>;
