export interface MoomooProjectedSnapshot {
  provider: 'moomoo';
  evidence: 'replay' | 'sdk-response';
  symbol: string;
  price: string;
  bid: string | null;
  ask: string | null;
  pricePrecision: 'provider-double';
  currency: null;
  marketTimeUtc: string | null;
  delayClass: 'unknown';
  suspended: boolean;
}

export interface MoomooSnapshotGrant {
  symbol: string;
  entitled: true;
  costUsd: 0;
  maxCalls: 1;
  expiresAt: number;
}

export interface MoomooQuoteClient {
  GetSecuritySnapshot(request: { c2s: { securityList: Array<{ market: number; code: string }> } }): Promise<unknown>;
}

export function replayMoomooSnapshot(symbol: string, response: unknown): MoomooProjectedSnapshot;
export function bindMoomooSnapshot(
  client: MoomooQuoteClient,
  grant: MoomooSnapshotGrant,
): () => Promise<MoomooProjectedSnapshot>;

export interface MoomooBookLevel {
  price: string;
  volume: number;
  orderCount: number;
}

export interface MoomooProjectedOrderBook {
  provider: 'moomoo';
  evidence: string;
  symbol: string;
  bids: MoomooBookLevel[];
  asks: MoomooBookLevel[];
  pricePrecision: 'provider-double';
  currency: null;
  delayClass: 'unknown';
  marketTimeUtc: string | null;
}

export interface MoomooProjectedTicker {
  provider: 'moomoo';
  evidence: string;
  symbol: string;
  ticks: Array<{
    marketTimeUtc: string | null;
    direction: 'BUY' | 'SELL' | 'NEUTRAL';
    price: string;
    volume: number;
    turnover: string;
  }>;
  pricePrecision: 'provider-double';
  currency: null;
  delayClass: 'unknown';
}

export interface MoomooProjectedKline {
  provider: 'moomoo';
  evidence: string;
  symbol: string;
  period: string;
  adjust: string;
  bars: Array<{
    marketTimeUtc: string | null;
    open: string;
    high: string;
    low: string;
    close: string;
    volume: number;
    turnover: string;
  }>;
  pricePrecision: 'provider-double';
  currency: null;
  delayClass: 'unknown';
}

export interface MoomooProjectedQuote {
  provider: 'moomoo';
  evidence: string;
  symbol: string;
  marketTimeUtc: string | null;
  last: string;
  open: string | null;
  high: string | null;
  low: string | null;
  previousClose: string | null;
  volume: number | null;
  turnover: string | null;
  suspended: boolean | null;
  status: string | null;
  pricePrecision: 'provider-double';
  currency: null;
  delayClass: 'unknown';
}

export interface MoomooProjectedBrokerQueue {
  provider: 'moomoo';
  evidence: string;
  symbol: string;
  marketTimeUtc: string | null;
  bids: Array<{ rank: number; brokerId: string; brokerName: string | null }> | null;
  asks: Array<{ rank: number; brokerId: string; brokerName: string | null }> | null;
}

export interface MoomooProjectedMarketState {
  provider: 'moomoo';
  evidence: string;
  market: string;
  statusCode: number;
  statusName: string | null;
  tradeDate: string | null;
}

export type MoomooPushProjection =
  | MoomooProjectedQuote
  | MoomooProjectedOrderBook
  | MoomooProjectedTicker
  | MoomooProjectedKline
  | MoomooProjectedBrokerQueue
  | MoomooProjectedMarketState;

export function replayMoomooOrderBook(symbol: string, response: unknown): MoomooProjectedOrderBook;
export function replayMoomooTicker(symbol: string, response: unknown): MoomooProjectedTicker;
export function replayMoomooKline(symbol: string, response: unknown): MoomooProjectedKline;
export function replayMoomooQuote(symbol: string, response: unknown): MoomooProjectedQuote;
export function replayMoomooBrokerQueue(symbol: string, frame: unknown): MoomooProjectedBrokerQueue;
export function replayMoomooMarketState(market: string, frame: unknown): MoomooProjectedMarketState;
export function replayMoomooPush(target: string, frame: unknown): MoomooPushProjection | null;
