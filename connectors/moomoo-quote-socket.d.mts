export const MOOMOO_QUOTE_SOCKET: 'wss://webapi-quote.moomoo.com/ws';

export interface MoomooQuoteCaptureGrant {
  right: 'quote:read';
  entitled: true;
  providerHardCapUsd: 0;
  reservedSessions: 1;
  reservedKeys: 1;
  reservedControlCalls: 3;
  symbol: string;
  type: 'quote' | 'order_book' | 'ticker' | 'kline';
  period?: string;
  adjust?: string;
  expiresAt: number;
  frameLimit: number;
  captureMs: number;
  controlTimeoutMs: number;
}

export interface MoomooQuoteCaptureResult {
  subscription: Record<string, unknown>;
  frames: Array<Record<string, unknown>>;
  receivedMessages: number;
  wireBytes: number;
}

export function bindMoomooQuoteCapture(options: {
  grant: MoomooQuoteCaptureGrant;
  accessToken: () => string;
  openSocket?: (url: string) => WebSocket;
}): (options?: { signal?: AbortSignal }) => Promise<MoomooQuoteCaptureResult>;
