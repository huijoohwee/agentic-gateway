export type MoomooIndicatorTool = 'rest_indicator_backtest' | 'rest_indicator_polarity';
export type MoomooIndicatorPeriod = 'DAY_1' | 'HOUR_1' | 'MINUTE_1';
export type MoomooIndicatorPolarity =
  | 'SEVERELY_OVER_BOUGHT'
  | 'OVER_BOUGHT'
  | 'NEUTRAL'
  | 'OVER_SOLD'
  | 'SEVERELY_OVER_SOLD';

export const indicatorRoutes: Readonly<Record<MoomooIndicatorTool, string>>;

export function buildMoomooIndicatorRequest(
  tool: MoomooIndicatorTool,
  inputs: {
    symbol: string;
    indicator_id?: number;
    polarity?: MoomooIndicatorPolarity;
    period?: MoomooIndicatorPeriod;
  },
): { method: string; path: string };

export function projectMoomooIndicatorResponse(
  tool: MoomooIndicatorTool,
  inputs: Record<string, unknown>,
  wire: string,
): { rows: Array<Record<string, unknown>> };

export function describeMoomooIndicators(tool: MoomooIndicatorTool): Record<string, unknown>;
