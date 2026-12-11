// Type declarations for the TikTok for Business (TikTok Marketing API) read-only connector.

export type TiktokAdsToolName =
  | 'campaign/get'
  | 'adgroup/get'
  | 'ad/get'
  | 'audience/get'
  | 'report/integrated/get';

export type TiktokAdsAnnotations = Readonly<{
  readOnlyHint: true;
  destructiveHint: false;
  idempotentHint: true;
  openWorldHint: true;
}>;

export interface TiktokAdsToolDescriptor {
  tool: TiktokAdsToolName;
  path: string;
  method: 'GET';
  qpm: number;
  annotations: TiktokAdsAnnotations;
}

export interface TiktokAdsAdmittedCall {
  tool: TiktokAdsToolName;
  advertiserId: string;
  arguments: Record<string, string | number | null>;
}

export interface TiktokAdsBuiltRequest {
  provider: 'tiktok-ads';
  method: 'GET';
  url: string;
  tool: TiktokAdsToolName;
  advertiserId: string;
  arguments: Record<string, string | number | null>;
  headers: Readonly<{
    Accept: string;
    Authorization: Readonly<{ env: string; scheme: string }>;
  }>;
  credential: 'oauth-bearer';
}

export interface TiktokAdsProjectedResponse {
  provider: 'tiktok-ads';
  tool: TiktokAdsToolName;
  requestId: string | null;
  code: number;
  page: number;
  pageSize: number;
  totalCount: number;
  list: unknown[];
}

export interface TiktokAdsMcpDescriptor {
  provider: 'tiktok-ads';
  transport: 'mcp-server';
  restOrigin: string;
  apiVersion: string;
  authModes: readonly string[];
  oauthScope: string;
  tools: readonly TiktokAdsToolName[];
  annotations: TiktokAdsAnnotations;
}

export const TIKTOK_ADS_PROVIDER: 'tiktok-ads';
export const TIKTOK_ADS_API_VERSION: 'v1.3';
export const TIKTOK_ADS_BASE_URL: string;
export const TIKTOK_ADS_TOKEN_URL: string;
export const TIKTOK_ADS_OAUTH_SCOPE: 'tiktok-ads:read';

export const tiktokAdsTools: readonly TiktokAdsToolName[];
export const tiktokAdsMcpDescriptor: Readonly<TiktokAdsMcpDescriptor>;

export function describeTiktokAdsTool(tool: TiktokAdsToolName): TiktokAdsToolDescriptor;

export function admitTiktokAdsTool(
  tool: TiktokAdsToolName,
  rawArgs?: Record<string, unknown>,
  options?: { advertiserId?: string },
): TiktokAdsAdmittedCall;

export function buildTiktokAdsRequest(
  tool: TiktokAdsToolName,
  rawArgs?: Record<string, unknown>,
  options?: { advertiserId?: string },
): TiktokAdsBuiltRequest;

export function projectTiktokAdsResponse(
  tool: TiktokAdsToolName,
  responsePayload: string | Record<string, unknown>,
): TiktokAdsProjectedResponse;

export function acquireTiktokAdsToken(options: {
  appId: string;
  appSecret: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<string>;

export function clearTiktokAdsTokenCache(appId?: string): void;

export function callTiktokAdsReadonly(options: {
  tool: TiktokAdsToolName;
  arguments?: Record<string, unknown>;
  advertiserId: string;
  appId: string;
  appSecret: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<TiktokAdsProjectedResponse>;
