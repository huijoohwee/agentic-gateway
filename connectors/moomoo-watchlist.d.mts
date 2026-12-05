export type MoomooWatchlistTool = 'quote_user_security_group' | 'quote_user_security';

export const watchlistRestRoutes: Readonly<Record<MoomooWatchlistTool, string>>;

export function buildMoomooWatchlistRequest(
  tool: MoomooWatchlistTool,
  inputs: { group_type?: 'ALL' | 'SYSTEM' | 'CUSTOM'; group_name?: string },
): { method: string; path: string };

export function projectMoomooWatchlistResponse(
  tool: MoomooWatchlistTool,
  inputs: { group_type?: 'ALL' | 'SYSTEM' | 'CUSTOM'; group_name?: string },
  wire: string,
): {
  rows: Array<Record<string, unknown>>;
  requested: { group_type?: string; group_name?: string };
};
