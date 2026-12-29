export interface SgRailSnapshotMeta {
  readonly authority: false;
  readonly costUsd: 0;
  readonly jurisdiction: 'SG';
  readonly publisher: string;
  readonly licence: string;
  readonly snapshotDate: string;
  readonly caveat: string;
}

export interface SgRailLine {
  readonly code: string;
  readonly name: string;
  readonly kind: 'MRT' | 'LRT';
}

export interface SgRailStation {
  readonly id: string;
  readonly codes: readonly string[];
  readonly lines: readonly string[];
  readonly name: string;
  /** Null where no Chinese name is held. */
  readonly nameZh: string | null;
  readonly planningArea: string;
  readonly interchange: boolean;
  readonly latitude: number;
  readonly longitude: number;
  readonly coordinates: readonly [number, number];
}

export const SG_RAIL_SNAPSHOT_META: SgRailSnapshotMeta;
export const SG_RAIL_LINES: readonly SgRailLine[];
export const SG_RAIL_STATIONS: readonly SgRailStation[];

export function haversineMeters(
  pointA: { latitude: number; longitude: number },
  pointB: { latitude: number; longitude: number },
): number;

export function getSgRailNetworkSummary(): {
  meta: SgRailSnapshotMeta;
  lineCount: number;
  stationCount: number;
  interchangeCount: number;
  lines: readonly SgRailLine[];
};

export function getSgRailStation(codeOrName: string): {
  meta: SgRailSnapshotMeta;
  station: SgRailStation;
};

export function searchSgRailStations(options?: {
  query?: string;
  line?: string;
  interchangeOnly?: boolean;
  limit?: number;
}): {
  meta: SgRailSnapshotMeta;
  totalCount: number;
  returnedCount: number;
  stations: SgRailStation[];
};

export function findNearestSgRailStations(input: {
  latitude: number;
  longitude: number;
  maxMeters?: number;
  limit?: number;
}): {
  meta: SgRailSnapshotMeta;
  origin: { latitude: number; longitude: number };
  maxMeters: number;
  count: number;
  nearest: Array<{ station: SgRailStation; distanceMeters: number }>;
};
