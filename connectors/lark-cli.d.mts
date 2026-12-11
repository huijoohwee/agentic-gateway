import type { LarkBaseReadEffect } from './lark-base.mjs';
import type { LarkDatabaseEffect } from './lark-base-database.mjs';

export interface LarkCliIdentity {
  readonly profile: string | null;
  readonly appId: string | null;
  readonly identity: 'user' | 'bot';
  readonly available: true;
  readonly tokenStatus: string | null;
  readonly principalId: string | null;
  readonly userName: string | null;
}

export interface LarkCliFetchOptions {
  identity?: 'user' | 'bot';
  binary?: string;
  profile?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  execFileImpl?: typeof import('node:child_process').execFile;
}

export interface LarkCliReserveOptions extends LarkCliFetchOptions {
  principalId?: string;
  expiresInMs?: number;
  cacheMs?: number;
  now?: () => number;
  authorize?: (
    effect: Readonly<LarkBaseReadEffect | LarkDatabaseEffect>,
    session: Readonly<LarkCliIdentity>
  ) => void | Promise<void>;
}

export interface LarkCliGrant {
  effect: Readonly<LarkBaseReadEffect | LarkDatabaseEffect>;
  freeTier: true;
  providerHardCapUsd: 0;
  reservedCalls: 1;
  expiresAt: number;
  bearerToken: string;
}

export function readLarkCliIdentity(options?: LarkCliFetchOptions): Promise<LarkCliIdentity>;
export function createLarkCliFetch(options?: LarkCliFetchOptions): typeof fetch;
export function createLarkCliReserve(
  options?: LarkCliReserveOptions
): (
  effect: Readonly<LarkBaseReadEffect | LarkDatabaseEffect>
) => Promise<LarkCliGrant>;
