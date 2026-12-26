// Jurisdiction-neutral open-data catalog, curated sg-public profile, offline builders, and wire projectors.
import {
  buildProvenanceEnvelope,
  classifyOpenDataFreshness,
  detectEnvelopeError,
} from './open-data-http.mjs';

export const CORPORATE_ENTITY_CAVEAT =
  'Public corporate registry name and UEN match only; does not establish solvency, active licensing, beneficial ownership, creditworthiness, or regulatory endorsement.';

export const SG_OPEN_DATA_LICENCE = 'Singapore Open Data Licence v1.0';

export const OPEN_DATA_JURISDICTIONS = Object.freeze([
  {
    id: 'sg-public',
    countryCode: 'SG',
    name: 'Singapore Public Open Data',
    defaultLicence: SG_OPEN_DATA_LICENCE,
    sourceCount: 6,
  },
]);

export const OPEN_DATA_SOURCES = Object.freeze({
  data_gov_sg_v2: Object.freeze({
    id: 'data_gov_sg_v2',
    jurisdiction: 'sg-public',
    publisher: 'Open Government Products / data.gov.sg',
    origin: 'https://api-production.data.gov.sg',
    authTier: 'zero-auth',
    optionalEnv: 'DATA_GOV_SG_API_KEY',
    headerName: 'x-api-key',
    defaultTtlMs: 300_000,
    licence: SG_OPEN_DATA_LICENCE,
    operations: Object.freeze(['datasets', 'metadata', 'list_rows']),
  }),
  data_gov_sg_ckan: Object.freeze({
    id: 'data_gov_sg_ckan',
    jurisdiction: 'sg-public',
    publisher: 'data.gov.sg Datastore',
    origin: 'https://data.gov.sg',
    authTier: 'zero-auth',
    optionalEnv: 'DATA_GOV_SG_API_KEY',
    headerName: 'x-api-key',
    defaultTtlMs: 60_000,
    licence: SG_OPEN_DATA_LICENCE,
    operations: Object.freeze(['datastore_search']),
  }),
  data_gov_sg_realtime: Object.freeze({
    id: 'data_gov_sg_realtime',
    jurisdiction: 'sg-public',
    publisher: 'National Environment Agency (NEA) / MSS via data.gov.sg',
    origin: 'https://api-open.data.gov.sg',
    authTier: 'zero-auth',
    optionalEnv: 'DATA_GOV_SG_API_KEY',
    headerName: 'x-api-key',
    defaultTtlMs: 30_000,
    licence: SG_OPEN_DATA_LICENCE,
    operations: Object.freeze(['realtime_feed']),
  }),
  singstat_tabledata: Object.freeze({
    id: 'singstat_tabledata',
    jurisdiction: 'sg-public',
    publisher: 'Singapore Department of Statistics (SingStat)',
    origin: 'https://tablebuilder.singstat.gov.sg',
    authTier: 'zero-auth',
    optionalEnv: null,
    headerName: null,
    defaultTtlMs: 3_600_000,
    licence: SG_OPEN_DATA_LICENCE,
    operations: Object.freeze(['tabledata']),
  }),
  lta_datamall: Object.freeze({
    id: 'lta_datamall',
    jurisdiction: 'sg-public',
    publisher: 'Land Transport Authority (LTA DataMall)',
    origin: 'https://datamall2.mytransport.sg',
    authTier: 'free-api-key',
    requiredEnv: 'LTA_ACCOUNT_KEY',
    headerName: 'AccountKey',
    defaultTtlMs: 30_000,
    licence: SG_OPEN_DATA_LICENCE,
    operations: Object.freeze([
      'bus_arrival',
      'bus_stops',
      'traffic_incidents',
      'traffic_images',
      'carpark_availability',
      'taxi_availability',
    ]),
  }),
  onemap: Object.freeze({
    id: 'onemap',
    jurisdiction: 'sg-public',
    publisher: 'Singapore Land Authority (OneMap)',
    origin: 'https://www.onemap.gov.sg',
    authTier: 'mixed-free',
    requiredEnv: 'ONEMAP_API_TOKEN',
    headerName: 'Authorization',
    defaultTtlMs: 60_000,
    licence: SG_OPEN_DATA_LICENCE,
    operations: Object.freeze(['search', 'reverse_geocode', 'route', 'themes', 'retrieve_theme']),
  }),
});

export const OPEN_DATA_ALLOWED_ORIGINS = Object.freeze(
  [...new Set(Object.values(OPEN_DATA_SOURCES).map(s => s.origin))],
);

const ds = (key, datasetId, domain, agency, title, frequency, unit) =>
  Object.freeze({ key, datasetId, jurisdiction: 'sg-public', domain, agency, title, frequency, unit });

export const SG_PUBLIC_DATASETS = Object.freeze([
  ds('hdb_resale_prices', 'd_8b84c4ee58e3cfc0ece0d773c8ca6abc', 'property', 'HDB', 'Resale Flat Prices (2017 Onwards)', 'monthly', 'SGD'),
  ds('hdb_carparks', 'd_23f946fa557947f93a8043bbef41dd09', 'mobility', 'HDB', 'HDB Carpark Information', 'periodic', 'lots'),
  ds('ura_property_index', 'd_97f8a2e995022d311c6c68cfda6d034c', 'property', 'URA', 'Private Residential Property Price Index', 'quarterly', 'index'),
  ds('lta_coe_bidding', 'd_69b3380ad7e51aff3a7dcc84eba52b8a', 'mobility', 'LTA', 'COE Bidding Results', 'semi-monthly', 'SGD'),
  ds('nea_hawker_centres', 'd_4a086da0a5553be1d89383cd90d07ecd', 'environment', 'NEA', 'Hawker Centres Directory', 'periodic', 'facility'),
  ds('moe_schools', 'd_688b934f82c1059ed0a6993d2a829089', 'civic', 'MOE', 'General Information of Schools', 'annual', 'school'),
  ds('ecda_childcare', 'd_5d668e3f544335f8028f546827b773b4', 'civic', 'ECDA', 'Childcare Centres Listing', 'monthly', 'centre'),
  ds('dos_cpi_monthly', 'd_dc53b3c469a4bc928f1b73e154c385a3', 'economy', 'DOS', 'Consumer Price Index (Monthly)', 'monthly', 'index'),
  ds('dos_retail_sales', 'd_6b46b235d97c10002bc0635d67cf2011', 'economy', 'DOS', 'Retail Sales Index', 'monthly', 'index'),
  ds('mas_interest_rates', 'd_9b036b9d12138c9c741016b1480a2395', 'finance', 'MAS', 'Domestic Interest Rates & SORA', 'monthly', 'percent'),
  ds('mas_exchange_rates', 'd_15507c92a2f79d7d40a8a3e1330e3672', 'finance', 'MAS', 'Exchange Rates (End of Period)', 'monthly', 'SGD_per_unit'),
  ds('moh_weekly_diseases', 'd_cab2ab5e1ef4bd37a8b099b8ef10c237', 'environment', 'MOH', 'Weekly Infectious Disease Bulletin', 'weekly', 'cases'),
  ds('acra_entities_master', 'd_3f960c10fed6145404ca7b821f263b87', 'business', 'ACRA', 'Entities Registered with ACRA', 'monthly', 'entity'),
]);

export const SG_REALTIME_FEEDS = Object.freeze([
  'two-hr-forecast',
  'twenty-four-hr-forecast',
  'four-day-outlook',
  'air-temperature',
  'rainfall',
  'relative-humidity',
  'wind-speed',
  'wind-direction',
  'psi',
  'pm25',
  'uv',
]);

export const SG_SINGSTAT_TABLES = Object.freeze([
  Object.freeze({ key: 'business_formations', tableId: 'M085851', title: 'Formation of Business Entities', frequency: 'monthly', unit: 'count' }),
  Object.freeze({ key: 'business_cessations', tableId: 'M085861', title: 'Cessation of Business Entities', frequency: 'monthly', unit: 'count' }),
  Object.freeze({ key: 'gdp_chained', tableId: 'M015721', title: 'Gross Domestic Product in Chained Dollars', frequency: 'quarterly', unit: 'SGD_million' }),
  Object.freeze({ key: 'cpi_all_items', tableId: 'M212881', title: 'Consumer Price Index (Base Year)', frequency: 'monthly', unit: 'index' }),
  Object.freeze({ key: 'retail_sales_index', tableId: 'M601871', title: 'Retail Sales Index at Current Prices', frequency: 'monthly', unit: 'index' }),
  Object.freeze({ key: 'household_income', tableId: 'M810361', title: 'Key Household Income Trends', frequency: 'annual', unit: 'SGD' }),
  Object.freeze({ key: 'resident_wages', tableId: 'M182941', title: 'Gross Monthly Income From Employment', frequency: 'annual', unit: 'SGD' }),
  Object.freeze({ key: 'labour_force', tableId: 'M182201', title: 'Labour Force Participation & Unemployment', frequency: 'annual', unit: 'percent' }),
  Object.freeze({ key: 'merchandise_trade', tableId: 'M451001', title: 'External Merchandise Trade', frequency: 'monthly', unit: 'SGD_thousand' }),
  Object.freeze({ key: 'population_vital', tableId: 'M810011', title: 'Population and Vital Statistics', frequency: 'annual', unit: 'persons' }),
]);

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
export const SG_ACRA_SHARDS = Object.freeze([
  ...LETTERS.map((letter, index) => Object.freeze({
    shard: index + 1,
    prefix: letter,
    label: `Entities starting with ${letter}`,
    masterDatasetId: 'd_3f960c10fed6145404ca7b821f263b87',
  })),
  Object.freeze({
    shard: 27,
    prefix: 'OTHERS',
    label: 'Entities starting with digits or symbols',
    masterDatasetId: 'd_3f960c10fed6145404ca7b821f263b87',
  }),
]);

const LTA_PATHS = Object.freeze({
  bus_arrival: '/ltaodataservice/v3/BusArrival',
  bus_stops: '/ltaodataservice/BusStops',
  traffic_incidents: '/ltaodataservice/TrafficIncidents',
  traffic_images: '/ltaodataservice/Traffic-Imagesv2',
  carpark_availability: '/ltaodataservice/CarParkAvailabilityv2',
  taxi_availability: '/ltaodataservice/Taxi-Availability',
});

const DATASET_ID_RE = /^(?:d_[a-f0-9]{32}|[a-f0-9-]{32,36})$/i;
const SINGSTAT_ID_RE = /^M\d{6}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})?)?$/;
const UEN_RE = /^[0-9A-Z]{8,10}$/;

function catalogError(code, message) {
  return Object.assign(new Error(message), { code });
}

function cleanQueryText(value, maxLen = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLen || /[\u0000-\u001f\u007f]/.test(value)) {
    throw catalogError('OPEN_DATA_INVALID_INPUT', `Expected clean text up to ${maxLen} chars`);
  }
  return value.trim();
}

function validateSgLatLng(latitude, longitude) {
  if (
    typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < 1.1 || latitude > 1.6 ||
    typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < 103.5 || longitude > 104.1
  ) {
    throw catalogError('OPEN_DATA_OUT_OF_BOUNDS', 'Coordinates must be within Singapore bounds (lat 1.1..1.6, lng 103.5..104.1)');
  }
  return `${latitude},${longitude}`;
}

export function listOpenDataSources({ jurisdiction, authTier } = {}) {
  const list = Object.values(OPEN_DATA_SOURCES).filter(
    item => (!jurisdiction || item.jurisdiction === jurisdiction) && (!authTier || item.authTier === authTier),
  );
  return { count: list.length, jurisdictions: OPEN_DATA_JURISDICTIONS, sources: list };
}

export function listOpenDataDatasets({ domain, query } = {}) {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const items = SG_PUBLIC_DATASETS.filter(item =>
    (!domain || item.domain === domain) &&
    (!q || item.key.includes(q) || item.title.toLowerCase().includes(q) || item.agency.toLowerCase().includes(q)),
  );
  return { count: items.length, datasets: items };
}

export function describeOpenDataDataset(keyOrId) {
  const needle = cleanQueryText(keyOrId, 80);
  const found = SG_PUBLIC_DATASETS.find(d => d.key === needle || d.datasetId === needle);
  if (!found) {
    if (DATASET_ID_RE.test(needle)) {
      return {
        key: null,
        datasetId: needle,
        jurisdiction: 'sg-public',
        domain: 'custom',
        agency: 'data.gov.sg',
        title: `Dataset ${needle}`,
        frequency: 'unknown',
        unit: null,
      };
    }
    throw catalogError('OPEN_DATA_UNKNOWN_DATASET', `Unknown dataset key or ID: ${keyOrId}`);
  }
  return found;
}

export function resolveSingStatTable(keyOrTableId) {
  const needle = cleanQueryText(keyOrTableId, 64);
  const curated = SG_SINGSTAT_TABLES.find(t => t.key === needle || t.tableId === needle);
  if (curated) return curated;
  if (SINGSTAT_ID_RE.test(needle)) {
    return { key: null, tableId: needle, title: `SingStat Table ${needle}`, frequency: 'unknown', unit: null };
  }
  throw catalogError('OPEN_DATA_UNKNOWN_TABLE', `Unknown SingStat table: ${keyOrTableId}`);
}

export function buildOpenDataRequest({ provider, operation, params = {} } = {}) {
  const source = OPEN_DATA_SOURCES[provider];
  if (!source) throw catalogError('OPEN_DATA_UNKNOWN_PROVIDER', `Unknown open-data provider: ${String(provider)}`);
  if (!source.operations.includes(operation)) {
    throw catalogError('OPEN_DATA_UNKNOWN_OPERATION', `Unsupported operation "${String(operation)}" on ${provider}`);
  }

  let path = '/';
  const query = {};
  const caveats = [];
  let credentialRequired = false;
  let credentialEnv = source.optionalEnv ?? null;
  let symbolicHeaders = source.optionalEnv
    ? { [source.headerName]: { env: source.optionalEnv, optional: true } }
    : {};

  if (provider === 'data_gov_sg_v2') {
    if (operation === 'datasets') {
      path = '/v2/public/api/datasets';
      if (params.page !== undefined) {
        if (!Number.isSafeInteger(params.page) || params.page < 1 || params.page > 1000) {
          throw catalogError('OPEN_DATA_INVALID_INPUT', 'page must be an integer 1..1000');
        }
        query.page = params.page;
      }
    } else {
      const dsMeta = describeOpenDataDataset(params.dataset ?? params.datasetId ?? '');
      if (dsMeta.key === 'acra_entities_master') caveats.push(CORPORATE_ENTITY_CAVEAT);
      path = operation === 'metadata'
        ? `/v2/public/api/datasets/${dsMeta.datasetId}/metadata`
        : `/v2/public/api/datasets/${dsMeta.datasetId}/list-rows`;
    }
  } else if (provider === 'data_gov_sg_ckan') {
    path = '/api/action/datastore_search';
    const dsMeta = describeOpenDataDataset(params.dataset ?? params.resourceId ?? '');
    if (dsMeta.key === 'acra_entities_master' || params.corporateShard) caveats.push(CORPORATE_ENTITY_CAVEAT);
    query.resource_id = dsMeta.datasetId;
    const limit = params.limit === undefined ? 25 : params.limit;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw catalogError('OPEN_DATA_INVALID_INPUT', 'limit must be an integer 1..100');
    }
    query.limit = limit;
    if (params.offset !== undefined) {
      if (!Number.isSafeInteger(params.offset) || params.offset < 0 || params.offset > 100_000) {
        throw catalogError('OPEN_DATA_INVALID_INPUT', 'offset must be an integer 0..100000');
      }
      query.offset = params.offset;
    }
    const text = params.q ?? params.query;
    if (text !== undefined && text !== '') query.q = cleanQueryText(text, 160);
    if (params.uen !== undefined) {
      const uen = cleanQueryText(params.uen, 16).toUpperCase();
      if (!UEN_RE.test(uen)) throw catalogError('OPEN_DATA_INVALID_UEN', 'UEN must match /^[0-9A-Z]{8,10}$/');
      query.filters = JSON.stringify({ uen });
      if (!caveats.includes(CORPORATE_ENTITY_CAVEAT)) caveats.push(CORPORATE_ENTITY_CAVEAT);
    } else if (params.filters && typeof params.filters === 'object' && !Array.isArray(params.filters)) {
      query.filters = JSON.stringify(params.filters);
    }
    if (params.sort !== undefined) query.sort = cleanQueryText(params.sort, 80);
  } else if (provider === 'data_gov_sg_realtime') {
    const feed = params.feed;
    if (!SG_REALTIME_FEEDS.includes(feed)) {
      throw catalogError('OPEN_DATA_INVALID_FEED', `Unsupported real-time feed: ${String(feed)}`);
    }
    path = `/v2/real-time/api/${feed}`;
    if (params.date !== undefined) {
      const d = cleanQueryText(params.date, 40);
      if (!ISO_DATE_RE.test(d)) throw catalogError('OPEN_DATA_INVALID_DATE', 'date must be ISO YYYY-MM-DD or timestamp');
      query.date = d;
    }
  } else if (provider === 'singstat_tabledata') {
    const tbl = resolveSingStatTable(params.table ?? params.tableId ?? '');
    path = `/api/table/tabledata/${tbl.tableId}`;
    if (params.seriesNoOrRowNo !== undefined) query.seriesNoOrRowNo = cleanQueryText(params.seriesNoOrRowNo, 32);
    if (params.search !== undefined) query.search = cleanQueryText(params.search, 120);
  } else if (provider === 'lta_datamall') {
    path = LTA_PATHS[operation];
    credentialRequired = true;
    credentialEnv = 'LTA_ACCOUNT_KEY';
    symbolicHeaders = { AccountKey: { env: 'LTA_ACCOUNT_KEY', required: true } };
    if (operation === 'bus_arrival') {
      const stop = String(params.busStopCode ?? '');
      if (!/^\d{5}$/.test(stop)) throw catalogError('OPEN_DATA_INVALID_BUS_STOP', 'busStopCode must be a 5-digit string');
      query.BusStopCode = stop;
      if (params.serviceNumber !== undefined) query.ServiceNo = cleanQueryText(params.serviceNumber, 16);
    } else if (operation === 'bus_stops' && params.skip !== undefined) {
      if (!Number.isSafeInteger(params.skip) || params.skip < 0 || params.skip % 500 !== 0 || params.skip > 50_000) {
        throw catalogError('OPEN_DATA_INVALID_SKIP', 'skip must be a non-negative multiple of 500');
      }
      query.$skip = params.skip;
    }
  } else if (provider === 'onemap') {
    if (operation === 'search') {
      path = '/api/common/elastic/search';
      query.searchVal = cleanQueryText(params.query ?? params.searchVal ?? '', 200);
      query.returnGeom = params.includeGeometry === false ? 'N' : 'Y';
      query.getAddrDetails = 'Y';
      const pageNum = params.page ?? 1;
      if (!Number.isSafeInteger(pageNum) || pageNum < 1 || pageNum > 100) {
        throw catalogError('OPEN_DATA_INVALID_INPUT', 'page must be an integer 1..100');
      }
      query.pageNum = pageNum;
    } else {
      credentialRequired = true;
      credentialEnv = 'ONEMAP_API_TOKEN';
      symbolicHeaders = { Authorization: { env: 'ONEMAP_API_TOKEN', scheme: 'Bearer', required: true } };
      if (operation === 'reverse_geocode') {
        path = '/api/public/revgeocode';
        query.location = validateSgLatLng(params.latitude, params.longitude);
        const buf = params.bufferMeters ?? 40;
        if (!Number.isSafeInteger(buf) || buf < 0 || buf > 500) {
          throw catalogError('OPEN_DATA_INVALID_BUFFER', 'bufferMeters must be 0..500');
        }
        query.buffer = buf;
        query.addressType = params.addressType === 'HDB' ? 'HDB' : 'All';
      } else if (operation === 'route') {
        path = '/api/public/routingsvc/route';
        query.start = validateSgLatLng(params.startLatitude, params.startLongitude);
        query.end = validateSgLatLng(params.endLatitude, params.endLongitude);
        const mode = params.routeType ?? 'walk';
        if (!['walk', 'drive', 'cycle', 'pt'].includes(mode)) {
          throw catalogError('OPEN_DATA_INVALID_ROUTE_MODE', 'routeType must be walk, drive, cycle, or pt');
        }
        query.route_type = mode;
      } else if (operation === 'themes') {
        path = '/api/public/themesvc/getAllThemesInfo';
        query.moreInfo = 'Y';
      } else if (operation === 'retrieve_theme') {
        path = '/api/public/themesvc/retrieveTheme';
        query.queryName = cleanQueryText(params.themeName ?? '', 80);
      }
    }
  }

  const urlObj = new URL(path, source.origin);
  for (const [k, v] of Object.entries(query)) urlObj.searchParams.set(k, String(v));

  return Object.freeze({
    provider,
    operation,
    method: 'GET',
    origin: source.origin,
    path,
    query: Object.freeze(query),
    url: urlObj.href,
    authTier: credentialRequired ? 'free-api-key' : 'zero-auth',
    credentialRequired,
    credentialEnv,
    symbolicHeaders: Object.freeze(symbolicHeaders),
    ttlMs: source.defaultTtlMs,
    publisher: source.publisher,
    licence: source.licence,
    caveats: Object.freeze(caveats),
  });
}

export function projectOpenDataWire({
  provider,
  operation = 'default',
  wire,
  limit = 50,
  offset = 0,
  offsetApplied = false,
  columnLimit,
  retrievedAt = new Date().toISOString(),
  cached = false,
  nowMs = Date.now(),
  extraCaveats = [],
} = {}) {
  const source = OPEN_DATA_SOURCES[provider];
  if (!source) throw catalogError('OPEN_DATA_UNKNOWN_PROVIDER', `Unknown open-data provider: ${String(provider)}`);
  const cap = Number.isSafeInteger(limit) && limit >= 1 && limit <= 100 ? limit : 50;
  const start = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
  const columnCap = Number.isSafeInteger(columnLimit) && columnLimit >= 1 ? columnLimit : cap;

  let parsed = wire;
  if (typeof wire === 'string') {
    try { parsed = JSON.parse(wire); } catch {
      throw catalogError('OPEN_DATA_INVALID_JSON', 'Wire payload must be valid JSON');
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    throw catalogError('OPEN_DATA_INVALID_JSON', 'Wire payload must be a JSON object');
  }
  detectEnvelopeError(parsed);

  let records = [];
  let totalCount = 0;
  let reachable = null;
  let observedPeriod = null;
  let unit = null;
  let sourceId = `${provider}:${operation}`;

  if (provider === 'data_gov_sg_ckan') {
    const res = parsed.result ?? {};
    const allRows = Array.isArray(res.records) ? res.records : [];
    // A live query already skipped the offset upstream; a saved payload is paged here.
    records = offsetApplied ? allRows.slice(0, cap) : allRows.slice(start, start + cap);
    totalCount = Number.isInteger(res.total) ? res.total : allRows.length;
    if (!offsetApplied) reachable = allRows.length;
    sourceId = String(res.resource_id ?? sourceId);
    const sampleRow = records[0] ?? {};
    observedPeriod = sampleRow.month ?? sampleRow.quarter ?? sampleRow.year ?? null;
  } else if (provider === 'data_gov_sg_v2') {
    const data = parsed.data ?? parsed;
    if (Array.isArray(data.datasets)) {
      totalCount = data.datasets.length;
      records = data.datasets.slice(start, start + cap);
    } else if (Array.isArray(data.rows)) {
      totalCount = Number.isInteger(data.total) ? data.total : data.rows.length;
      records = data.rows.slice(start, start + cap);
      reachable = data.rows.length;
    } else {
      records = [data];
      totalCount = 1;
      observedPeriod = data.lastUpdatedAt ?? null;
    }
  } else if (provider === 'data_gov_sg_realtime') {
    const data = parsed.data ?? parsed;
    const items = Array.isArray(data.items) ? data.items : Array.isArray(data.records) ? data.records : [data];
    totalCount = items.length;
    records = items.slice(start, start + cap);
    observedPeriod = items[0]?.timestamp ?? items[0]?.update_timestamp ?? items[0]?.date ?? null;
  } else if (provider === 'singstat_tabledata') {
    const data = parsed.Data ?? parsed.data ?? parsed;
    sourceId = String(data.id ?? sourceId);
    unit = data.uom ?? null;
    const rows = Array.isArray(data.row) ? data.row : [];
    totalCount = rows.length;
    records = rows.slice(start, start + cap).map(r => ({
      rowNo: r.rowNo ?? null,
      rowText: r.rowText ?? null,
      uom: r.uom ?? unit,
      columns: Array.isArray(r.columns) ? r.columns.slice(-columnCap) : [],
    }));
    const lastCols = rows[0]?.columns;
    if (Array.isArray(lastCols) && lastCols.length > 0) {
      observedPeriod = lastCols[lastCols.length - 1]?.key ?? null;
    }
  } else if (provider === 'lta_datamall') {
    const items = Array.isArray(parsed.Services)
      ? parsed.Services
      : Array.isArray(parsed.value)
        ? parsed.value
        : [parsed];
    totalCount = items.length;
    records = items.slice(start, start + cap);
    observedPeriod = retrievedAt;
  } else if (provider === 'onemap') {
    const items = Array.isArray(parsed.results)
      ? parsed.results
      : Array.isArray(parsed.GeocodeInfo)
        ? parsed.GeocodeInfo
        : Array.isArray(parsed.SrchResults)
          ? parsed.SrchResults
          : [parsed];
    totalCount = Number.isInteger(parsed.found) ? parsed.found : items.length;
    records = items.slice(start, start + cap);
  }

  const freshness = classifyOpenDataFreshness(observedPeriod, { nowMs });
  const provenance = buildProvenanceEnvelope({
    publisher: source.publisher,
    sourceId,
    sourceUrl: source.origin,
    licence: source.licence,
    retrievedAt,
    observedPeriod: observedPeriod === null ? null : String(observedPeriod),
    unit,
    freshness,
    cached,
    caveats: extraCaveats,
  });

  return {
    provider,
    operation,
    totalCount,
    returnedCount: records.length,
    offset: start,
    hasMore: records.length > 0 && start + records.length < (reachable ?? totalCount),
    provenance,
    records,
  };
}
