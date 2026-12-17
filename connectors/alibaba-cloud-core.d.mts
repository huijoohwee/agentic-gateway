export declare const ALIBABA_CLOUD_CORE_PROVIDER: 'alibaba-cloud-core';
export declare const ALIBABA_CLOUD_CORE_DEFAULT_BINARY: 'aliyun';
export declare const ALIBABA_CLOUD_CORE_HOST_ENV: Readonly<{
  binary: 'AGENTIC_GATEWAY_ALIYUN_CLI';
  profile: 'AGENTIC_GATEWAY_ALIYUN_PROFILE';
}>;

export declare const alibabaCloudCoreTools: readonly string[];

export interface AlibabaCloudCoreParameter {
  readonly name: string;
  readonly required: boolean;
  readonly kind: 'region' | 'int';
}

export interface AlibabaCloudCoreToolDescription {
  readonly provider: 'alibaba-cloud-core';
  readonly tool: string;
  readonly product: string;
  readonly api: string;
  readonly readOnly: true;
  readonly parameters: readonly AlibabaCloudCoreParameter[];
  readonly crossAccount: string;
}

export interface AlibabaCloudCoreAccountBinding {
  readonly accountId: string;
  readonly profile: string;
}

export interface AlibabaCloudCoreCommand {
  readonly provider: 'alibaba-cloud-core';
  readonly tool: string;
  readonly binary: string;
  readonly argv: readonly string[];
  readonly accountBinding: AlibabaCloudCoreAccountBinding | null;
}

export interface AlibabaCloudCoreCommandOptions {
  profile?: string;
  accountId?: string;
}

export interface AlibabaCloudCoreAccount {
  readonly AccountId: string;
  readonly DisplayName: string;
}

export interface AlibabaCloudCoreResolvedAccount {
  readonly accountId: string;
  readonly displayName: string;
}

export interface AlibabaCloudCoreCostLog {
  readonly durationMs: number;
  readonly stdoutBytes?: number;
  readonly exitCode?: number;
  readonly dispatched: boolean;
}

export interface AlibabaCloudCoreCallOptions {
  tool: string;
  arguments?: Record<string, unknown>;
  profile?: string;
  accountId?: string;
  confirmCall?: boolean;
  binary?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  execFileImpl?: typeof import('node:child_process').execFile;
  signal?: AbortSignal;
}

export interface AlibabaCloudCoreCallResult {
  readonly provider: 'alibaba-cloud-core';
  readonly tool: string;
  readonly accountBinding: AlibabaCloudCoreAccountBinding | null;
  readonly data: unknown;
  readonly costLog: AlibabaCloudCoreCostLog;
}

export declare function describeAlibabaCloudCoreTool(tool: string): AlibabaCloudCoreToolDescription;
export declare function buildAlibabaCloudCoreCommand(
  tool: string,
  rawArgs?: Record<string, unknown>,
  options?: AlibabaCloudCoreCommandOptions
): AlibabaCloudCoreCommand;
export declare function resolveAlibabaCloudAccountAlias(
  alias: string,
  accounts: readonly AlibabaCloudCoreAccount[]
): AlibabaCloudCoreResolvedAccount;
export declare function callAlibabaCloudCoreTool(options: AlibabaCloudCoreCallOptions): Promise<AlibabaCloudCoreCallResult>;