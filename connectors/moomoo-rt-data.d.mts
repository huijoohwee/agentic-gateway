export type MoomooRtDataSection = 'NORMAL' | 'FULL' | 'PREMARKET' | 'AFTERHOURS' | 'HK_DARK' | 'OVERNIGHT';

export const rtDataRoutes: Readonly<{
  quote_rt_data: string;
}>;

export function buildMoomooRtDataArguments(
  tool: 'quote_rt_data',
  inputs: { symbol: string; request_section?: MoomooRtDataSection },
): { symbol: string; request_section?: MoomooRtDataSection };

export function buildMoomooRtDataRequest(
  tool: 'quote_rt_data',
  inputs: { symbol: string; request_section?: MoomooRtDataSection },
): { method: string; path: string };

export function projectMoomooRtDataResponse(
  tool: 'quote_rt_data',
  inputs: { symbol: string; request_section?: MoomooRtDataSection },
  wire: string,
): { rows: Array<Record<string, unknown>> };

export function describeMoomooRtData(): Record<string, unknown>;
