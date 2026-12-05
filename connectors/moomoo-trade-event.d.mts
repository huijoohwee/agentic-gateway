export const securitiesTradeTopics: readonly string[];
export const cryptoReportTopics: readonly number[];

export function readMoomooSecuritiesWire(wire: string): Record<string, unknown>;
export function projectMoomooSecuritiesOrder(row: Record<string, unknown>): Record<string, unknown>;
export function projectMoomooSecuritiesFill(row: Record<string, unknown>): Record<string, unknown>;

export function replayMoomooSecuritiesEvent(
  expectedAccountId: string,
  wire: string,
):
  | { family: 'securities'; topic: string; status: 'unsupported' }
  | {
      family: 'securities';
      topic: string;
      status: 'decoded';
      account_binding: 'matched-frame';
      event_id: string;
      event_time_us: string;
      order: Record<string, unknown>;
      fills: Array<Record<string, unknown>>;
    };

export function replayMoomooCryptoReport(
  bytes: Uint8Array | ArrayBuffer,
):
  | { family: 'crypto'; topic: number; status: 'unsupported' }
  | {
      family: 'crypto';
      topic: number;
      status: 'decoded';
      account_binding: 'absent-from-frame';
      event_id: string;
      event_time_us: null;
      order: Record<string, unknown>;
      outcome: 'placed' | 'placement-rejected' | 'cancelled' | 'cancellation-rejected' | 'filled' | 'partial-fill' | 'expired';
      result: number | null;
      has_error: boolean;
      fill: Record<string, unknown> | null;
    };
