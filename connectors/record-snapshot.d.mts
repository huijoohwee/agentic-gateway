export const RECORD_LIMITS: Readonly<{ maxRows: 2000; maxColumns: 64; maxBytes: 480000; maxStringBytes: 1024 }>;
export type RecordScalar = string | number | boolean | null;
export type RecordColumnKind = 'text' | 'number' | 'boolean';
export interface RecordColumn { readonly id: string; readonly name: string; readonly kind: RecordColumnKind }
export interface RecordResultMapping {
  readonly encoding: 'structured' | 'json-text';
  readonly rowsPath: readonly string[];
  readonly keyPath: readonly string[];
  readonly valuesPath: readonly string[];
  readonly hasMorePath: readonly string[] | null;
  readonly columns: ReadonlyArray<RecordColumn & { readonly source: string }>;
}
export interface RecordSource {
  readonly provider: string;
  readonly sourceId: string;
  readonly collectionId: string;
  readonly principalId: string;
}
export interface RecordQueryWindow {
  readonly contract: 'record-query-window/v1';
  readonly source: RecordSource;
  readonly fetchedAt: string;
  readonly completeness: 'query-window';
  readonly transactionallyConsistent: false;
  readonly hasMore: boolean | null;
  readonly textFormat: 'plain' | 'provider-markdown';
  readonly columns: readonly RecordColumn[];
  readonly rows: ReadonlyArray<Readonly<{ id: string; [column: string]: RecordScalar }>>;
}
export type RecordCell = Readonly<{ type: 'text'; value: string }> | Readonly<{ type: 'number'; value: number }>
  | Readonly<{ type: 'boolean'; value: boolean }> | null;
export interface RecordProjection {
  readonly table: Readonly<{ id: string; name: string; primaryKey: 'id'; columns: readonly RecordColumn[]; rows: RecordQueryWindow['rows'] }>;
  readonly cells: ReadonlyArray<ReadonlyArray<RecordCell>>;
  readonly view: Readonly<{ name: string; columns: ReadonlyArray<Readonly<{ name: string }>>;
    rows: ReadonlyArray<Readonly<{ cells: readonly RecordScalar[] }>> }>;
  readonly provenance: RecordSource & Pick<RecordQueryWindow, 'fetchedAt' | 'completeness' | 'transactionallyConsistent' | 'hasMore' | 'textFormat'>;
}
export interface RecordReader {
  read(request?: Readonly<{ refresh?: boolean }>, options?: Readonly<{ signal?: AbortSignal }>): Promise<RecordQueryWindow>;
  clear(): void;
}
export function validateRecordSnapshot(snapshot: RecordQueryWindow): RecordQueryWindow;
export function projectRecordSnapshot(snapshot: RecordQueryWindow, mapping: Readonly<{ id: string; name: string }>): RecordProjection;
