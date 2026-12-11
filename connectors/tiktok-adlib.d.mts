export type TiktokAdlibToolName = 'ad/query' | 'ad/detail';
export const TIKTOK_ADLIB_PROVIDER: 'tiktok-adlib';
export const TIKTOK_ADLIB_BASE_URL: string;
export const TIKTOK_ADLIB_OAUTH_SCOPE: 'research.adlib.basic';
export const tiktokAdlibTools: readonly TiktokAdlibToolName[];
export function describeTiktokAdlibTool(tool: TiktokAdlibToolName): { tool: TiktokAdlibToolName; path: string; method: 'POST'; annotations: Readonly<Record<string, boolean>> };
export function buildTiktokAdlibRequest(tool: TiktokAdlibToolName, rawArgs?: Record<string, unknown>): {
  provider: 'tiktok-adlib'; tool: TiktokAdlibToolName; method: 'POST'; url: string; body: Record<string, unknown>;
  headers: Readonly<Record<string, unknown>>;
};
export function projectTiktokAdlibResponse(tool: TiktokAdlibToolName, payload: string | Record<string, unknown>): {
  provider: 'tiktok-adlib'; tool: TiktokAdlibToolName; list: unknown[]; detail?: Record<string, unknown>; searchId?: string | null; requestId: string | null;
};
export function callTiktokAdlibReadonly(options: {
  tool: TiktokAdlibToolName; arguments?: Record<string, unknown>; bearerToken: string; fetchImpl?: typeof fetch; signal?: AbortSignal;
}): Promise<{ provider: 'tiktok-adlib'; tool: TiktokAdlibToolName; list: unknown[] }>;
