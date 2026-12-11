import type { LarkBaseCliBinding, LarkBaseCliOptions, LarkBaseSnapshot } from '../connectors/lark-base.mjs';
import type { LarkDatabaseCliBinding, LarkDatabaseCliOptions, LarkDatabaseResult } from '../connectors/lark-base-database.mjs';

export interface ExampleLarkCliHostConfig {
  readonly profile?: string;
  readonly cwd?: string;
  readonly base?: Readonly<LarkBaseCliBinding>;
  readonly database?: Readonly<LarkDatabaseCliBinding>;
}

export interface ExampleLarkCliHost {
  readonly config: ExampleLarkCliHostConfig;
  readonly baseClient?: Readonly<{
    read(request?: { refresh?: boolean }, options?: { signal?: AbortSignal }): Promise<LarkBaseSnapshot>;
    clear(): void;
  }>;
  readonly databaseClient?: Readonly<{
    read(request: { functionId: string; params: Record<string, unknown> }, options?: { signal?: AbortSignal }): Promise<LarkDatabaseResult>;
  }>;
}

export function buildExampleLarkCliHostConfig(input: Record<string, unknown>): ExampleLarkCliHostConfig;
export function buildExampleLarkCliHostConfigFromEnv(
  env?: NodeJS.ProcessEnv,
  options?: { prefix?: string },
): ExampleLarkCliHostConfig;
export function createExampleLarkCliHost(
  input: Record<string, unknown>,
  options?: LarkBaseCliOptions & LarkDatabaseCliOptions,
): ExampleLarkCliHost;
export function createExampleLarkCliHostFromEnv(
  env?: NodeJS.ProcessEnv,
  hostOptions?: LarkBaseCliOptions & LarkDatabaseCliOptions,
  envOptions?: { prefix?: string },
): ExampleLarkCliHost;
