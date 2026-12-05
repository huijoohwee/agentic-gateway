export const STOCK_SCREEN_PATH: '/api/v1.0/quote/stock-screen';
export const STOCK_SCREEN_TOOL: 'quote_stock_screen';

export type StockScreenMarket = 'HK' | 'US' | 'CN' | 'SG' | 'CA' | 'AU' | 'JP' | 'MY';
export type StockScreenFactor =
  | 'last_price'
  | 'market_cap'
  | 'annual_pe'
  | 'pe_ttm'
  | 'price_to_book'
  | 'dividend_yield_pct'
  | 'listing_epoch_seconds';
export type StockScreenSortDirection = 'ascending' | 'descending' | 'absolute_ascending' | 'absolute_descending';

export interface StockScreenBound {
  value: string;
  includes: boolean;
}

export interface StockScreenInputs {
  market: StockScreenMarket;
  filters?: readonly { factor: StockScreenFactor; lower?: StockScreenBound; upper?: StockScreenBound }[];
  factors?: readonly StockScreenFactor[];
  sorts?: readonly { factor: StockScreenFactor; direction: StockScreenSortDirection }[];
  limit?: number;
  next_key?: string;
}

export function buildMoomooStockScreen(inputs: StockScreenInputs): {
  screen_queries: Array<Record<string, unknown>>;
  retrieve_queries?: Array<{ simple_property: { name: number } }>;
  sorts?: Array<{ direction: number; simple_property: { name: number } }>;
  limit?: number;
  next_key?: string;
};

export function projectMoomooStockScreen(
  inputs: StockScreenInputs,
  response: Record<string, unknown>,
): {
  rows: Array<{
    symbol: string;
    name: string;
    factors: Array<{ factor: StockScreenFactor; raw: string; value: string }>;
  }>;
  pagination: {
    total: number;
    completed: boolean;
    next_cursor: string | null;
  };
};
