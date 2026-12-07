import type { ReadonlyMcpProtocolVersion, ReadonlyMcpReserve } from './readonly-mcp.mjs';
import type { RecordReader, RecordResultMapping } from './record-snapshot.mjs';
export { projectRecordSnapshot } from './record-snapshot.mjs';
export type { ReadonlyMcpEffect, ReadonlyMcpGrant, ReadonlyMcpProtocolVersion, ReadonlyMcpReserve } from './readonly-mcp.mjs';
export interface AirtableBinding {
  readonly sourceId: string;
  readonly principalId: string;
  readonly baseId: string;
  readonly tableId: string;
  readonly fieldIds: readonly string[];
  readonly maxRows: number;
  readonly protocolVersion: ReadonlyMcpProtocolVersion;
  readonly resultMapping: RecordResultMapping;
  readonly reserve: ReadonlyMcpReserve;
}
export function createAirtableClient(binding: AirtableBinding, options?: { fetchImpl?: typeof fetch; timeoutMs?: number }): Readonly<RecordReader>;
