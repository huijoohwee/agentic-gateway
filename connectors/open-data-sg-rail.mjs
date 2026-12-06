// Offline-first static Singapore MRT/LRT station & interchange coordinate lookup (pure Web-standard ESM).

export const SG_RAIL_SNAPSHOT_META = Object.freeze({
  authority: false,
  costUsd: 0,
  jurisdiction: 'SG',
  publisher: 'Land Transport Authority (Public Open Data)',
  licence: 'Singapore Open Data Licence v1.0',
  snapshotDate: '2026-01-15',
  caveat: 'Indicative public station centroid coordinates for offline proximity lookup; verify live service status via LTA.',
});

export const SG_RAIL_LINES = Object.freeze([
  { code: 'NS', name: 'North-South Line', kind: 'MRT' },
  { code: 'EW', name: 'East-West Line', kind: 'MRT' },
  { code: 'CG', name: 'Changi Airport Branch', kind: 'MRT' },
  { code: 'NE', name: 'North East Line', kind: 'MRT' },
  { code: 'CC', name: 'Circle Line', kind: 'MRT' },
  { code: 'CE', name: 'Circle Line Extension', kind: 'MRT' },
  { code: 'DT', name: 'Downtown Line', kind: 'MRT' },
  { code: 'TE', name: 'Thomson-East Coast Line', kind: 'MRT' },
  { code: 'BP', name: 'Bukit Panjang LRT', kind: 'LRT' },
  { code: 'SK', name: 'Sengkang LRT', kind: 'LRT' },
  { code: 'PG', name: 'Punggol LRT', kind: 'LRT' },
]);

// Compact tuple rows: [codesCsv, nameEn, nameZh, planningArea, latitude, longitude]
const RAW_STATIONS = [
  ['NS1,EW24', 'Jurong East', '裕廊东', 'Jurong East', 1.33315, 103.74229],
  ['NS4,BP1', 'Choa Chu Kang', '蔡厝港', 'Choa Chu Kang', 1.38536, 103.74437],
  ['NS9,TE2', 'Woodlands', '兀兰', 'Woodlands', 1.43688, 103.78607],
  ['NS13', 'Yishun', '义顺', 'Yishun', 1.42944, 103.83501],
  ['NS16', 'Ang Mo Kio', '宏茂桥', 'Ang Mo Kio', 1.36993, 103.84956],
  ['NS17,CC15', 'Bishan', '碧山', 'Bishan', 1.35084, 103.84814],
  ['NS19', 'Toa Payoh', '大巴窑', 'Toa Payoh', 1.33263, 103.8475],
  ['NS20', 'Novena', '诺维娜', 'Novena', 1.32044, 103.84383],
  ['NS21,DT11', 'Newton', '纽顿', 'Newton', 1.31387, 103.83798],
  ['NS22,TE14', 'Orchard', '乌节', 'Orchard', 1.30443, 103.83214],
  ['NS23', 'Somerset', '索美塞', 'Orchard', 1.30026, 103.83909],
  ['NS24,NE6,CC1', 'Dhoby Ghaut', '多美歌', 'Museum', 1.29884, 103.84618],
  ['NS25,EW13', 'City Hall', '政府大厦', 'Downtown Core', 1.29294, 103.85259],
  ['NS26,EW14', 'Raffles Place', '莱佛士坊', 'Downtown Core', 1.28413, 103.85146],
  ['NS27,CE2,TE20', 'Marina Bay', '滨海湾', 'Downtown Core', 1.27643, 103.85459],
  ['EW1', 'Pasir Ris', '巴西立', 'Pasir Ris', 1.37301, 103.94927],
  ['EW2,DT32', 'Tampines', '淡滨尼', 'Tampines', 1.3533, 103.94515],
  ['EW4,CG', 'Tanah Merah', '丹那美拉', 'Bedok', 1.32719, 103.94635],
  ['EW5', 'Bedok', '勿洛', 'Bedok', 1.32398, 103.93001],
  ['EW7', 'Eunos', '友诺士', 'Geylang', 1.31978, 103.90325],
  ['EW8,CC9', 'Paya Lebar', '巴耶利峇', 'Geylang', 1.31772, 103.89238],
  ['EW9', 'Aljunied', '阿裕尼', 'Geylang', 1.31643, 103.88291],
  ['EW10', 'Kallang', '加冷', 'Kallang', 1.31149, 103.87139],
  ['EW11', 'Lavender', '劳明达', 'Kallang', 1.30738, 103.86277],
  ['EW12,DT14', 'Bugis', '武吉士', 'Downtown Core', 1.30046, 103.85571],
  ['EW15', 'Tanjong Pagar', '丹戎巴葛', 'Downtown Core', 1.27656, 103.8459],
  ['EW16,NE3,TE17', 'Outram Park', '欧南园', 'Outram', 1.28023, 103.83949],
  ['EW17', 'Tiong Bahru', '中峇鲁', 'Bukit Merah', 1.2861, 103.82702],
  ['EW19', 'Queenstown', '女皇镇', 'Queenstown', 1.29488, 103.80608],
  ['EW21,CC22', 'Buona Vista', '波那维斯达', 'Queenstown', 1.30722, 103.79025],
  ['EW23', 'Clementi', '金文泰', 'Clementi', 1.3152, 103.76519],
  ['EW27', 'Boon Lay', '文礼', 'Jurong West', 1.3386, 103.70606],
  ['EW33', 'Tuas Link', '大士连路', 'Tuas', 1.34088, 103.63699],
  ['CG1,DT35', 'Expo', '博览', 'Tampines', 1.33455, 103.96155],
  ['CG2', 'Changi Airport', '樟宜机场', 'Changi', 1.35748, 103.98788],
  ['NE1,CC29', 'HarbourFront', '港湾', 'Bukit Merah', 1.2654, 103.82153],
  ['NE4,DT19', 'Chinatown', '牛车水', 'Outram', 1.28436, 103.84343],
  ['NE5', 'Clarke Quay', '克拉码头', 'Singapore River', 1.28839, 103.84655],
  ['NE7,DT12', 'Little India', '小印度', 'Rochor', 1.3068, 103.84964],
  ['NE8', 'Farrer Park', '花拉公园', 'Rochor', 1.31231, 103.85419],
  ['NE12,CC13', 'Serangoon', '实龙岗', 'Serangoon', 1.34971, 103.8736],
  ['NE14', 'Hougang', '后港', 'Hougang', 1.37129, 103.89238],
  ['NE16,SK', 'Sengkang', '盛港', 'Sengkang', 1.39169, 103.89548],
  ['NE17,PG', 'Punggol', '榜鹅', 'Punggol', 1.40455, 103.90207],
  ['CC3', 'Esplanade', '滨海中心', 'Downtown Core', 1.29366, 103.85508],
  ['CC4,DT15', 'Promenade', '宝门廊', 'Downtown Core', 1.29309, 103.86089],
  ['CC7', 'Mountbatten', '蒙巴登', 'Kallang', 1.3062, 103.88253],
  ['CC10,DT26', 'MacPherson', '麦波申', 'Geylang', 1.32615, 103.8893],
  ['CC17,TE9', 'Caldecott', '加利谷', 'Toa Payoh', 1.33767, 103.83953],
  ['CC19,DT9', 'Botanic Gardens', '植物园', 'Tanglin', 1.3224, 103.81539],
  ['CC23', 'one-north', '纬壹', 'Queenstown', 1.29976, 103.78746],
  ['CE1,DT16', 'Bayfront', '海湾舫', 'Downtown Core', 1.28187, 103.85908],
  ['DT1,BP6', 'Bukit Panjang', '武吉班让', 'Bukit Panjang', 1.379, 103.76154],
  ['DT5', 'Beauty World', '美世界', 'Bukit Timah', 1.34122, 103.7758],
  ['DT17', 'Downtown', '市中心', 'Downtown Core', 1.27945, 103.85284],
  ['DT18', 'Telok Ayer', '直落亚逸', 'Downtown Core', 1.28207, 103.84865],
  ['TE11,DT10', 'Stevens', '史蒂芬', 'Tanglin', 1.32007, 103.82602],
  ['TE18', 'Maxwell', '麦士威', 'Downtown Core', 1.28054, 103.84388],
  ['TE19', 'Shenton Way', '珊顿道', 'Downtown Core', 1.27772, 103.85037],
  ['TE22', 'Gardens by the Bay', '滨海湾花园', 'Marina South', 1.27849, 103.86746],
  ['TE26', 'Marine Parade', '马林百列', 'Marine Parade', 1.30262, 103.90498],
  ['TE29', 'Bayshore', '碧湾', 'Bedok', 1.31312, 103.94225],
];

function extractLinePrefix(code) {
  const match = /^([A-Z]{2})/.exec(code);
  return match ? match[1] : code;
}

export const SG_RAIL_STATIONS = Object.freeze(
  RAW_STATIONS.map(([codesCsv, name, nameZh, planningArea, latitude, longitude]) => {
    const codes = Object.freeze(codesCsv.split(','));
    const lines = Object.freeze([...new Set(codes.map(extractLinePrefix))]);
    return Object.freeze({
      id: codes[0],
      codes,
      lines,
      name,
      nameZh,
      planningArea,
      interchange: lines.length > 1,
      latitude,
      longitude,
      coordinates: Object.freeze([longitude, latitude]),
    });
  }),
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
      s.nameZh.includes(q) ||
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
  const cap = Number.isSafeInteger(limit) && limit >= 1 && limit <= 25 ? limit : 5;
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
