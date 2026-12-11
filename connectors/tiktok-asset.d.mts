export type TiktokAssetToolName = 'video/search' | 'video/info';
export const TIKTOK_ASSET_PROVIDER: 'tiktok-asset';
export const TIKTOK_ASSET_API_VERSION: 'v1.3';
export const TIKTOK_ASSET_BASE_URL: string;
export const TIKTOK_ASSET_OAUTH_SCOPE: 'tiktok-ads:read';
export const tiktokAssetTools: readonly TiktokAssetToolName[];
export function describeTiktokAssetTool(tool: TiktokAssetToolName): { tool: TiktokAssetToolName; path: string; method: 'GET'; annotations: Readonly<Record<string, boolean>> };
export function buildTiktokAssetRequest(tool: TiktokAssetToolName, rawArgs?: Record<string, unknown>, options?: { advertiserId?: string }): {
  provider: 'tiktok-asset'; tool: TiktokAssetToolName; method: 'GET'; advertiserId: string; url: string; headers: Readonly<Record<string, unknown>>;
};
export function projectTiktokAssetResponse(tool: TiktokAssetToolName, payload: string | Record<string, unknown>): {
  provider: 'tiktok-asset'; tool: TiktokAssetToolName; list: unknown[]; page: number; pageSize: number; totalCount: number;
};
export function callTiktokAssetReadonly(options: {
  tool: TiktokAssetToolName; arguments?: Record<string, unknown>; advertiserId: string; bearerToken: string; fetchImpl?: typeof fetch; signal?: AbortSignal;
}): Promise<{ provider: 'tiktok-asset'; tool: TiktokAssetToolName; list: unknown[] }>;
