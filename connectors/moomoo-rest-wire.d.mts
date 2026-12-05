export const root: '/api/v1.0/quote/';
export function check(condition: unknown, code?: string): asserts condition;
export function only(input: unknown, keys: readonly string[]): void;
export function integer(value: unknown, min: number, max: number, code?: string): number;
export function string(value: unknown): string;
export class WireNumber {
  source: string;
  constructor(source: string);
}
export function readWire(
  wire: string,
  exactKeys?: ReadonlySet<string>,
  options?: { maxBytes?: number; rawStrings?: boolean },
): unknown;
export function decimal(value: unknown): string;
export function measure(row: Record<string, unknown>, key: string): string | null;
export function marketDate(value: unknown, error?: string): string;
export function completePage(pagination: unknown): void;
export function opaqueCursor(value: unknown, limit: number): boolean;
export function cursorPagination(
  page: { completed: boolean; page_flag: string; total: number },
  requested: string,
  limit: number,
): { completed: boolean; next_cursor: string | null; total: number };
