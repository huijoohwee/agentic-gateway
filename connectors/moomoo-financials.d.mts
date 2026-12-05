export type MoomooFinancialsTool =
  | 'quote_financials_revenue_breakdown'
  | 'quote_financials_estimate'
  | 'quote_financials_earnings_price_history'
  | 'quote_financials_earnings_price_move'
  | 'quote_financials_earnings_card'
  | 'quote_financials_jp_performance_progress'
  | 'quote_financials_jp_performance_revised';

export const financialsRoutes: Readonly<Record<MoomooFinancialsTool, string>>;
export const estimateNumbers: Set<string>;
export const revenueBreakdownNumbers: Set<string>;
export const earningsCardNumbers: Set<string>;
export const jpPerformanceNumbers: Set<string>;
export const jpPerformanceRevisedNumbers: Set<string>;
export const earningsPriceHistoryNumbers: Set<string>;
export const earningsPriceMoveNumbers: Set<string>;

export interface MoomooRestGetRequest {
  method: 'GET';
  path: string;
}

export function financialNumberKeys(tool: MoomooFinancialsTool): Set<string>;

export function revenueBreakdownRequest(
  inputs: { symbol: string; date?: number; financial_type?: number; currency_code?: string },
  path: string,
  validateSymbol: (value: string) => string,
): MoomooRestGetRequest;

export function estimateRequest(
  inputs: {
    symbol: string;
    estimate_type?: 'EPS_GAAP' | 'REVENUE' | 'EBIT' | 'NET_INCOME_GAAP';
    period_type?: 'AUTO' | 'QUARTERLY' | 'SEMI_ANNUAL' | 'ANNUAL';
    hist_count?: number;
    fut_count?: number;
  },
  path: string,
  validateSymbol: (value: string) => string,
): MoomooRestGetRequest;

export function earningsPriceHistoryRequest(
  inputs: { symbol: string },
  path: string,
  validateSymbol: (value: string) => string,
): MoomooRestGetRequest;

export function earningsPriceMoveRequest(
  inputs: { symbol: string; count?: number; overview_count?: number },
  path: string,
  validateSymbol: (value: string) => string,
): MoomooRestGetRequest;

export function earningsCardRequest(
  inputs: { symbol: string; currency_code?: string },
  path: string,
  validateSymbol: (value: string) => string,
): MoomooRestGetRequest;

export function jpPerformanceRequest(
  inputs: { symbol: string },
  path: string,
  validateSymbol: (value: string) => string,
): MoomooRestGetRequest;

export function revenueBreakdownPage(
  inputs: Record<string, unknown>,
  response: Record<string, unknown>,
): { rows: Array<Record<string, unknown>> };

export function estimatePage(
  inputs: Record<string, unknown>,
  response: Record<string, unknown>,
): { rows: Array<Record<string, unknown>> };

export function earningsPriceHistoryPage(
  inputs: Record<string, unknown>,
  response: Record<string, unknown>,
): { rows: Array<Record<string, unknown>> };

export function earningsPriceMovePage(
  inputs: Record<string, unknown>,
  response: Record<string, unknown>,
): { rows: Array<Record<string, unknown>>; summary: Record<string, unknown> };

export function earningsCardPage(
  inputs: Record<string, unknown>,
  response: Record<string, unknown>,
): { rows: Array<Record<string, unknown>> };

export function jpPerformanceProgressPage(
  inputs: Record<string, unknown>,
  response: Record<string, unknown>,
): { rows: Array<Record<string, unknown>> };

export function jpPerformanceRevisedPage(
  inputs: Record<string, unknown>,
  response: Record<string, unknown>,
): { rows: Array<Record<string, unknown>> };

export function describeMoomooFinancials(tool: MoomooFinancialsTool): Record<string, unknown>;
