export const marketSnapshotRoutes: Readonly<{
  quote_market_snapshot: string;
}>;

export function buildMoomooMarketSnapshotArguments(
  tool: 'quote_market_snapshot',
  inputs: { code_list: readonly string[] },
): { code_list: string[] };

export function buildMoomooMarketSnapshotRequest(
  tool: 'quote_market_snapshot',
  inputs: { code_list: readonly string[] },
): { method: string; path: string; body: { code_list: string[] } };

export function projectMoomooMarketSnapshotResponse(
  tool: 'quote_market_snapshot',
  inputs: { code_list: readonly string[] },
  wire: string,
): { rows: Array<Record<string, unknown>> };

export function describeMoomooMarketSnapshot(): Record<string, unknown>;
