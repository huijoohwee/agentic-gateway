import type { LarkCliIdentity } from './lark-cli.mjs';

export const LARK_SHEETS_LIMITS: Readonly<{
  maxBytes: number; maxRequestBytes: number; maxRows: number; maxColumns: number;
  maxCells: number; timeoutMs: number;
}>;

export interface LarkSheetsReadEffect {
  readonly provider: 'lark';
  readonly sourceId: string;
  readonly spreadsheetToken: string;
  readonly sheetId: string;
  readonly range: string;
  readonly identity: 'user';
  readonly principalId: string;
  readonly operation: 'sheet-values';
  readonly endpoint: string;
  readonly method: 'GET';
  readonly bodyJson: null;
}

export interface LarkSheetsBinding {
  sourceId: string;
  spreadsheetToken: string;
  sheetId: string;
  range: string;
  identity: 'user';
  principalId: string;
  reserve(effect: Readonly<LarkSheetsReadEffect>): {
    effect: Readonly<LarkSheetsReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  } | Promise<{
    effect: Readonly<LarkSheetsReadEffect>; freeTier: true; providerHardCapUsd: 0;
    reservedCalls: 1; expiresAt: number; bearerToken: string;
  }>;
}

export interface LarkSheetsCliBinding {
  sourceId: string;
  spreadsheetToken: string;
  sheetId: string;
  range: string;
  principalId: string;
}

export interface LarkSheetsCliOptions {
  timeoutMs?: number;
  binary?: string;
  profile?: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  expiresInMs?: number;
  cacheMs?: number;
  now?: () => number;
  execFileImpl?: typeof import('node:child_process').execFile;
  authorize?: (effect: Readonly<LarkSheetsReadEffect>, session: Readonly<LarkCliIdentity>) => void | Promise<void>;
}

export interface LarkSheetsSource {
  readonly provider: 'lark-sheets';
  readonly sourceId: string;
  readonly spreadsheetToken: string;
  readonly sheetId: string;
  readonly range: string;
  readonly identity: 'user';
  readonly principalId: string;
}

export interface LarkSheetsSnapshot {
  readonly contract: 'sheet-values/v1';
  readonly source: LarkSheetsSource;
  readonly fetchedAt: string;
  readonly completeness: 'query-window';
  readonly transactionallyConsistent: false;
  readonly spreadsheetToken: string;
  readonly sheetId: string;
  readonly range: string;
  readonly rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null>>;
  readonly losses: ReadonlyArray<never>;
}

export function createLarkSheetsClient(binding: LarkSheetsBinding, options?: { fetchImpl?: typeof fetch; timeoutMs?: number }): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkSheetsSnapshot>;
  clear(): void;
}>;

export function createLarkSheetsCliClient(binding: LarkSheetsCliBinding, options?: LarkSheetsCliOptions): Readonly<{
  read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkSheetsSnapshot>;
  clear(): void;
}>;
