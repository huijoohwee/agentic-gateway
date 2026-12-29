// Offline-first static Singapore MRT/LRT station & interchange coordinate lookup (pure Web-standard ESM).
import snapshot from './open-data-sg-rail-stations.json' with { type: 'json' };

export const SG_RAIL_SNAPSHOT_META = Object.freeze({
  authority: false,
  costUsd: 0,
  jurisdiction: 'SG',
  publisher: 'Land Transport Authority (Public Open Data)',
  licence: snapshot.credit.licence,
  snapshotDate: snapshot.credit.asOf,
  caveat: 'Indicative public station centroid coordinates for offline proximity lookup. Stations that opened after the snapshot date are missing; verify live service status via LTA.',
});

export const SG_RAIL_LINES = Object.freeze([
  { code: 'NS', name: 'North-South Line', kind: 'MRT' },
  { code: 'EW', name: 'East-West Line', kind: 'MRT' },
  { code: 'CG', name: 'Changi Airport Branch', kind: 'MRT' },
  { code: 'NE', name: 'North East Line', kind: 'MRT' },
  { code: 'CC', name: 'Circle Line', kind: 'MRT' },
  { code: 'DT', name: 'Downtown Line', kind: 'MRT' },
  { code: 'TE', name: 'Thomson-East Coast Line', kind: 'MRT' },
  { code: 'BP', name: 'Bukit Panjang LRT', kind: 'LRT' },
  { code: 'SK', name: 'Sengkang LRT', kind: 'LRT' },
  { code: 'PG', name: 'Punggol LRT', kind: 'LRT' },
]);

// Projected from Agentic Geo by tools/project-sg-rail.mjs. nameZh is null where no Chinese name is held.
export const SG_RAIL_STATIONS = Object.freeze(
  snapshot.stations.map(({ codes, lines, latitude, longitude, ...station }) => Object.freeze({
    id: codes[0],
    ...station,
    codes: Object.freeze(codes),
    lines: Object.freeze(lines),
    interchange: lines.length > 1,
    latitude,
    longitude,
    coordinates: Object.freeze([longitude, latitude]),
  })),
);

function railError(code, message) {
  return Object.assign(new Error(message), { code });
}

export function haversineMeters(pointA, pointB) {
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(pointB.latitude - pointA.latitude);
  const dLon = toRad(pointB.longitude - pointA.longitude);
  const lat1 = toRad(pointA.latitude);
  const lat2 = toRad(pointB.latitude);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const a = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return Math.round(2 * 6_371_008.8 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))));
}

export function getSgRailNetworkSummary() {
  const interchangeCount = SG_RAIL_STATIONS.filter(s => s.interchange).length;
  return {
    meta: SG_RAIL_SNAPSHOT_META,
    lineCount: SG_RAIL_LINES.length,
    stationCount: SG_RAIL_STATIONS.length,
    interchangeCount,
    lines: SG_RAIL_LINES,
  };
}

export function getSgRailStation(codeOrName) {
  if (typeof codeOrName !== 'string' || !codeOrName.trim()) {
    throw railError('RAIL_INVALID_QUERY', 'codeOrName must be a non-empty string');
  }
  const q = codeOrName.trim().toLowerCase();
  const found = SG_RAIL_STATIONS.find(
    s =>
      s.codes.some(c => c.toLowerCase() === q) ||
      s.name.toLowerCase() === q ||
      s.nameZh === codeOrName.trim(),
  );
  if (!found) {
    throw railError('RAIL_STATION_NOT_FOUND', `Unknown Singapore rail station: ${codeOrName}`);
  }
  return { meta: SG_RAIL_SNAPSHOT_META, station: found };
}

export function searchSgRailStations({ query = '', line = '', interchangeOnly = false, limit = 25 } = {}) {
  const cap = Number.isSafeInteger(limit) && limit >= 1 && limit <= 100 ? limit : 25;
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const lineUpper = typeof line === 'string' ? line.trim().toUpperCase() : '';
  if (lineUpper && !SG_RAIL_LINES.some(l => l.code === lineUpper)) {
    throw railError('RAIL_INVALID_LINE', `Unknown rail line code: ${line}`);
  }

  const matched = SG_RAIL_STATIONS.filter(s => {
    if (interchangeOnly && !s.interchange) return false;
    if (lineUpper && !s.lines.includes(lineUpper)) return false;
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.nameZh?.includes(q) ||
      s.planningArea.toLowerCase().includes(q) ||
      s.codes.some(c => c.toLowerCase().includes(q))
    );
  });

  return {
    meta: SG_RAIL_SNAPSHOT_META,
    totalCount: matched.length,
    returnedCount: Math.min(cap, matched.length),
    stations: matched.slice(0, cap),
  };
}

export function findNearestSgRailStations({ latitude, longitude, maxMeters = 5_000, limit = 5 }) {
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    latitude < 1.1 ||
    latitude > 1.6 ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude) ||
    longitude < 103.5 ||
    longitude > 104.1
  ) {
    throw railError('RAIL_OUT_OF_SG_BOUNDS', 'Coordinates must lie within Singapore WGS84 bounds (lat 1.1..1.6, lng 103.5..104.1)');
  }
  const cap = Number.isSafeInteger(limit) && limit >= 1 && limit <= 50 ? limit : 5;
  const radius = Number.isFinite(maxMeters) && maxMeters > 0 && maxMeters <= 50_000 ? maxMeters : 5_000;
  const origin = { latitude, longitude };

  const ranked = SG_RAIL_STATIONS
    .map(station => ({ station, distanceMeters: haversineMeters(origin, station) }))
    .filter(item => item.distanceMeters <= radius)
    .sort((a, b) => a.distanceMeters - b.distanceMeters || a.station.id.localeCompare(b.station.id))
    .slice(0, cap);

  return {
    meta: SG_RAIL_SNAPSHOT_META,
    origin: { latitude, longitude },
    maxMeters: radius,
    count: ranked.length,
    nearest: ranked,
  };
}
