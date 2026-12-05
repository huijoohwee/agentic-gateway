export type MoomooSecuritiesHistoryTool = 'account_orders_history' | 'account_fills_history';

export const securitiesHistoryRoutes: Readonly<Record<MoomooSecuritiesHistoryTool, string>>;

export interface MoomooSecuritiesScope {
  acc_id: string;
  trd_market: string;
}

export interface MoomooSavedExchange {
  request: { method: string; path: string };
  wire: string;
}

export function buildMoomooOpenOrdersRequest(inputs: {
  acc_id: string;
  trd_market: string;
  page_flag?: string;
  page_size?: number;
}): { method: 'GET'; path: string };

export function buildMoomooSecuritiesHistoryRequest(
  tool: MoomooSecuritiesHistoryTool,
  inputs: {
    acc_id: string;
    trd_market: string;
    code?: string;
    start?: string | number;
    end?: string | number;
    page_flag?: string;
    page_size?: number;
  },
): { method: 'GET'; path: string };

export function projectMoomooSecuritiesHistoryResponse(
  tool: MoomooSecuritiesHistoryTool,
  inputs: Record<string, unknown>,
  wire: string,
): {
  rows: Array<Record<string, unknown>>;
  account_binding: 'request-path';
  market: string;
  symbol: string | null;
  time_basis: 'created_us' | 'updated_us';
  start_us: string;
  end_us: string;
  window_start_us: string | null;
  window_end_us: string | null;
  completed: boolean;
  next_page_flag: string | null;
};

export function projectMoomooOpenOrdersResponse(
  inputs: Record<string, unknown>,
  wire: string,
): {
  rows: Array<Record<string, unknown>>;
  account_binding: 'request-path';
  market: string;
  completed: boolean;
  next_page_flag: string | null;
};

export function createMoomooSecuritiesHistoryPages(
  tool: MoomooSecuritiesHistoryTool,
  scope: MoomooSecuritiesScope,
): Readonly<{
  append(exchange: MoomooSavedExchange): Record<string, unknown> & {
    page_count: number;
    started_at_continuation: boolean;
  };
}>;

export function createMoomooOpenOrdersBaseline(scope: MoomooSecuritiesScope): Readonly<{
  append(exchange: MoomooSavedExchange): {
    page_count: number;
    completed: boolean;
    next_page_flag: string | null;
  };
  result(): {
    account_binding: 'request-path';
    market: string;
    page_count: number;
    working_orders: Array<Record<string, unknown>>;
    terminal_orders: Array<Record<string, unknown>>;
  };
}>;

export function replayMoomooOpenOrdersBaseline(
  scope: MoomooSecuritiesScope,
  exchanges: readonly MoomooSavedExchange[],
): {
  account_binding: 'request-path';
  market: string;
  page_count: number;
  working_orders: Array<Record<string, unknown>>;
  terminal_orders: Array<Record<string, unknown>>;
};
