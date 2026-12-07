import type { ReadonlyMcpReserve } from './readonly-mcp.mjs';
import type { RecordReader, RecordResultMapping } from './record-snapshot.mjs';
export { projectRecordSnapshot } from './record-snapshot.mjs';
export type { ReadonlyMcpEffect, ReadonlyMcpGrant, ReadonlyMcpReserve } from './readonly-mcp.mjs';
export interface NotionBinding {
  readonly sourceId: string;
  readonly principalId: string;
  readonly dataSourceId: string;
  readonly maxRows: number;
  readonly resultMapping: RecordResultMapping;
  readonly reserve: ReadonlyMcpReserve;
}
export function createNotionClient(binding: NotionBinding, options?: { fetchImpl?: typeof fetch; timeoutMs?: number }): Readonly<RecordReader>;
