export type MoomooReferenceDataTool =
  | 'quote_search_quote'
  | 'quote_stock_basicinfo'
  | 'quote_historical_info';

export const referenceDataRoutes: Readonly<Record<MoomooReferenceDataTool, string>>;

export function buildMoomooReferenceDataRequest(
  tool: MoomooReferenceDataTool,
  inputs: Record<string, unknown>,
): { method: string; path: string; body?: { code_list: string[] } };

export function projectMoomooReferenceDataResponse(
  tool: MoomooReferenceDataTool,
  inputs: Record<string, unknown>,
  wire: string,
): { rows: Array<Record<string, unknown>> };

export function describeMoomooReferenceData(tool: MoomooReferenceDataTool): Record<string, unknown>;

export function buildMoomooReferenceDataArguments(
  tool: 'quote_stock_basicinfo',
  inputs: { code_list: readonly string[] },
): { code_list: string[] };
