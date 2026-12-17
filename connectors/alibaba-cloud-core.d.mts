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
  readonly kind: 'region' | 'int' | 'instanceId' | 'instanceType';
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

export declare const alibabaCloudCoreChargeableTools: readonly string[];

export interface AlibabaCloudCoreChargeableToolDescription {
  readonly provider: 'alibaba-cloud-core';
  readonly tool: string;
  readonly product: string;
  readonly api: string;
  readonly readOnly: false;
  readonly chargeable: true;
  readonly parameters: readonly AlibabaCloudCoreParameter[];
  readonly gate: string;
}

export interface AlibabaCloudCoreQuoteCommand {
  readonly provider: 'alibaba-cloud-core';
  readonly tool: string;
  readonly binary: string;
  readonly argv: readonly string[];
  readonly executionArgv: readonly string[];
  readonly argvDigest: string;
  readonly accountBinding: AlibabaCloudCoreAccountBinding | null;
}

export interface AlibabaCloudCoreQuoteOptions extends AlibabaCloudCoreCommandOptions {
  estimateContext?: Record<string, string>;
}

export type AlibabaCloudCoreCostNature = 'PAY_NOW' | 'FUTURE' | 'REFUND' | 'FREE' | 'NOT_QUOTABLE';

export interface AlibabaCloudCoreCostAmount {
  readonly value: number;
  readonly currency: string;
  readonly pricingUnit: string | null;
}

export interface AlibabaCloudCoreCostAssumption {
  readonly key: string;
  readonly value: string | number;
  readonly source: 'operator';
}

export interface AlibabaCloudCoreQuoteSource {
  readonly kind: 'provider-quote' | 'operator-recorded';
  readonly requestId: string | null;
  readonly pricingMode: 'delta' | 'single' | null;
  readonly rawDigest: string;
}

export interface AlibabaCloudCoreCostEstimateFields {
  schemaVersion: '1';
  operation: { product: string; api: string; argvDigest: string };
  region?: string | null;
  profileName?: string | null;
  nature: AlibabaCloudCoreCostNature;
  amount?: { value: number; currency: string; pricingUnit?: string | null } | null;
  assumptions?: readonly { key: string; value: string | number; source: string }[];
  quoteSource: { kind: string; requestId?: string | null; pricingMode?: string | null; rawDigest: string };
  recordedAt: string;
  expiresAt: string;
  connectorRevision: string;
}

export interface AlibabaCloudCoreCostEstimateRecord {
  readonly schemaVersion: '1';
  readonly operation: { readonly product: string; readonly api: string; readonly argvDigest: string };
  readonly region: string | null;
  readonly profileName: string | null;
  readonly nature: AlibabaCloudCoreCostNature;
  readonly amount: AlibabaCloudCoreCostAmount | null;
  readonly assumptions: readonly AlibabaCloudCoreCostAssumption[];
  readonly quoteSource: AlibabaCloudCoreQuoteSource;
  readonly recordedAt: string;
  readonly expiresAt: string;
  readonly connectorRevision: string;
  readonly estimateDigest: string;
}

export interface AlibabaCloudCoreConfirmation {
  readonly estimateDigest: string;
  readonly confirmedAt: string;
  readonly expiresAt: string;
}

export interface AlibabaCloudCoreChargeableCallOptions extends AlibabaCloudCoreCallOptions {
  estimateRecord?: AlibabaCloudCoreCostEstimateRecord;
  confirmation?: AlibabaCloudCoreConfirmation;
  connectorRevision?: string;
  now?: () => number;
}

export interface AlibabaCloudCoreChargeableCallResult extends AlibabaCloudCoreCallResult {
  readonly orderId: string | null;
  readonly estimateDigest: string;
  readonly argvDigest: string;
}

export declare function describeAlibabaCloudCoreChargeableTool(tool: string): AlibabaCloudCoreChargeableToolDescription;
export declare function buildAlibabaCloudCoreQuoteCommand(
  tool: string,
  rawArgs?: Record<string, unknown>,
  options?: AlibabaCloudCoreQuoteOptions
): AlibabaCloudCoreQuoteCommand;
export declare function createAlibabaCloudCoreCostEstimateRecord(
  fields: AlibabaCloudCoreCostEstimateFields
): AlibabaCloudCoreCostEstimateRecord;
export declare function callAlibabaCloudCoreChargeableTool(
  options: AlibabaCloudCoreChargeableCallOptions
): Promise<AlibabaCloudCoreChargeableCallResult>;