import type { LarkDatabaseResult } from './lark-base-database.mjs';
export { projectLarkBaseSnapshot } from './lark-base.mjs';

export const LARK_DATABASE_PROJECTION_LIMITS: Readonly<{
  maxColumns: 64;
  maxRows: 2000;
  maxBytes: 480000;
  maxStringBytes: 1024;
}>;

export type LarkDatabaseColumnKind = 'text' | 'number' | 'boolean';
export type LarkDatabaseScalar = string | number | boolean | null;
/** Explicit cell objects prevent Sheets formula/type inference; null is an empty cell. */
export type LarkDatabaseCell =
  | Readonly<{ type: 'text'; value: string }>
  | Readonly<{ type: 'number'; value: number }>
  | Readonly<{ type: 'boolean'; value: boolean }>
  | null;

export interface LarkDatabaseMapping {
  readonly id: string;
  readonly name: string;
  /** Selected source field containing unique non-empty string IDs; never coerced or synthesized. */
  readonly key: string;
  readonly columns: ReadonlyArray<Readonly<{
    id: string;
    name: string;
    source: string;
    kind: LarkDatabaseColumnKind;
  }>>;
}

export interface LarkDatabaseProjection {
  readonly table: Readonly<{
    id: string;
    name: string;
    primaryKey: 'id';
    columns: ReadonlyArray<Readonly<{ id: string; name: string; kind: LarkDatabaseColumnKind }>>;
    rows: ReadonlyArray<Readonly<{ id: string; [columnId: string]: LarkDatabaseScalar }>>;
  }>;
  /** Header-inclusive typed matrix, containing only mapped columns (no implicit ID column). */
  readonly cells: ReadonlyArray<ReadonlyArray<LarkDatabaseCell>>;
  /** Raw scalar view accepted by serializeRecordView; do not use it as a Sheets input matrix. */
  readonly view: Readonly<{
    name: string;
    columns: ReadonlyArray<Readonly<{ name: string }>>;
    rows: ReadonlyArray<Readonly<{ cells: ReadonlyArray<LarkDatabaseScalar> }>>;
  }>;
  readonly provenance: Readonly<{
    sourceId: string;
    functionId: string;
    fetchedAt: string;
    completeness: 'query-window';
  }>;
}

export function projectLarkDatabaseResult(
  result: LarkDatabaseResult,
  mapping: LarkDatabaseMapping,
): LarkDatabaseProjection;
