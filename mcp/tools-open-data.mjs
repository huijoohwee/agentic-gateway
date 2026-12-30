// Tier-1 offline and Tier-2 $0 read-only Open-Data MCP tool specifications.
import {
  alignNumericSeries,
  calculateAmortisation,
  calculateRepaymentHeadroom,
  deriveCategoryShares,
  deriveSeriesChanges,
  pearsonCorrelation,
  renderSparkline,
  stressTestRates,
  summarizeNumericSeries,
} from '../connectors/open-data-analytics.mjs';
import {
  buildOpenDataRequest,
  CORPORATE_ENTITY_CAVEAT,
  describeOpenDataDataset,
  listOpenDataDatasets,
  listOpenDataSources,
  OPEN_DATA_ALLOWED_ORIGINS,
  projectOpenDataWire,
  SG_ACRA_SHARDS,
  SG_REALTIME_FEEDS,
  SG_SINGSTAT_TABLES,
} from '../connectors/open-data-catalog.mjs';
import { createOpenDataHttpClient } from '../connectors/open-data-http.mjs';
import {
  findNearestSgRailStations,
  getSgRailNetworkSummary,
  getSgRailStation,
  searchSgRailStations,
} from '../connectors/open-data-sg-rail.mjs';
import {
  MAX_WIRE_BYTES,
  TIER1_ANNOTATIONS,
  TIER2_READ_ANNOTATIONS,
  utf8Bytes,
} from './schemas.mjs';

const PROVIDERS = Object.freeze([
  'data_gov_sg_v2',
  'data_gov_sg_ckan',
  'data_gov_sg_realtime',
  'singstat_tabledata',
  'lta_datamall',
  'onemap',
]);

const USER_AGENT = 'agentic-gateway/0.1.0 (+https://github.com/huijoohwee/agentic-gateway)';

// OneMap now requires its token on every route, search included, sent as the raw Authorization value.
function buildToolRequest(input) {
  const built = buildOpenDataRequest(input);
  if (built.provider !== 'onemap') return built;
  return Object.freeze({
    ...built,
    authTier: 'free-api-key',
    credentialRequired: true,
    credentialEnv: 'ONEMAP_API_TOKEN',
    symbolicHeaders: Object.freeze({ Authorization: { env: 'ONEMAP_API_TOKEN', required: true } }),
  });
}

const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
const str = (maxLength, extra = {}) => ({ type: 'string', minLength: 1, maxLength, ...extra });
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const num = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const dynamicBag = { type: 'object', maxProperties: 24 };

const spec = (name, title, description, inputSchema, annotations, handler) =>
  ({ name, title, description, inputSchema, annotations, handler });

function missingCredentialError(envVar, providerLabel) {
  return Object.assign(
    new Error(`Missing required server environment variable ${envVar} for ${providerLabel}; configure ${envVar} on the MCP host`),
    { code: 'missing_credential', envVar },
  );
}

function boundWireProjection(result) {
  let current = result;
  while (Array.isArray(current.records) && current.records.length > 1 && utf8Bytes(JSON.stringify(current)) > MAX_WIRE_BYTES - 4096) {
    const half = Math.max(1, Math.floor(current.records.length / 2));
    const sliced = current.records.slice(0, half);
    current = {
      ...current,
      returnedCount: sliced.length,
      hasMore: true,
      records: sliced,
    };
  }
  return current;
}

export function buildOpenDataTier1Specs() {
  return [
    spec(
      'gateway.open_data.catalog',
      'Inspect Public Open-Data Catalog',
      'Browse curated open-data portals, Singapore datasets, SingStat tables, real-time feeds, and ACRA shards offline.',
      obj({
        section: { type: 'string', enum: ['summary', 'sources', 'datasets', 'singstat', 'realtime_feeds', 'acra_shards'] },
        domain: { type: 'string', enum: ['property', 'mobility', 'environment', 'civic', 'economy', 'finance', 'business'] },
        query: str(120),
      }),
      TIER1_ANNOTATIONS,
      async args => {
        const section = args.section ?? 'summary';
        if (section === 'sources') {
          const listed = listOpenDataSources();
          const sources = listed.sources.map(source => source.id === 'onemap' ? { ...source, authTier: 'free-api-key' } : source);
          return { authority: false, ...listed, sources };
        }
        if (section === 'datasets') return { authority: false, ...listOpenDataDatasets({ domain: args.domain, query: args.query }) };
        if (section === 'singstat') return { authority: false, count: SG_SINGSTAT_TABLES.length, tables: SG_SINGSTAT_TABLES };
        if (section === 'realtime_feeds') return { authority: false, count: SG_REALTIME_FEEDS.length, feeds: SG_REALTIME_FEEDS };
        if (section === 'acra_shards') {
          return { authority: false, count: SG_ACRA_SHARDS.length, caveat: CORPORATE_ENTITY_CAVEAT, shards: SG_ACRA_SHARDS };
        }
        return {
          authority: false,
          sourceCount: Object.keys(listOpenDataSources().sources).length,
          datasetCount: listOpenDataDatasets({ domain: args.domain, query: args.query }).count,
          singstatTableCount: SG_SINGSTAT_TABLES.length,
          realtimeFeedCount: SG_REALTIME_FEEDS.length,
          acraShardCount: SG_ACRA_SHARDS.length,
        };
      },
    ),
    spec(
      'gateway.open_data.build_request',
      'Build Offline Open-Data HTTP Request',
      'Validate parameters and build an allowlisted read-only public open-data GET specification without network I/O.',
      obj({
        provider: { type: 'string', enum: [...PROVIDERS] },
        operation: str(48),
        params: dynamicBag,
      }, ['provider', 'operation']),
      TIER1_ANNOTATIONS,
      async args => ({
        authority: false,
        networkDispatched: false,
        request: buildToolRequest({ provider: args.provider, operation: args.operation, params: args.params ?? {} }),
      }),
    ),
    spec(
      'gateway.open_data.project_wire',
      'Project Saved Open-Data Wire JSON',
      'Validate and normalize a saved open-data JSON payload with provenance, freshness classification, and <=256 KiB pagination.',
      obj({
        provider: { type: 'string', enum: [...PROVIDERS] },
        operation: str(48),
        wire: str(240_000),
        limit: int(1, 100),
        offset: int(0, 50_000),
      }, ['provider', 'wire']),
      TIER1_ANNOTATIONS,
      async args => boundWireProjection(projectOpenDataWire({
        provider: args.provider,
        operation: args.operation ?? 'default',
        wire: args.wire,
        limit: args.limit ?? 50,
        offset: args.offset ?? 0,
      })),
    ),
    spec(
      'gateway.open_data.rail_stations',
      'Lookup Offline Singapore MRT/LRT Stations',
      'Query bundled MRT/LRT lines, stations, interchanges, or nearest stations by WGS84 coordinates offline.',
      obj({
        action: { type: 'string', enum: ['summary', 'search', 'detail', 'nearest'] },
        query: str(120),
        line: str(8),
        interchangeOnly: { type: 'boolean' },
        latitude: num(1.1, 1.6),
        longitude: num(103.5, 104.1),
        maxMeters: int(50, 50_000),
        limit: int(1, 50),
      }),
      TIER1_ANNOTATIONS,
      async args => {
        const action = args.action ?? 'search';
        if (action === 'summary') return getSgRailNetworkSummary();
        if (action === 'detail') return getSgRailStation(args.query ?? '');
        if (action === 'nearest') {
          return findNearestSgRailStations({
            latitude: args.latitude,
            longitude: args.longitude,
            maxMeters: args.maxMeters ?? 5_000,
            limit: args.limit ?? 5,
          });
        }
        return searchSgRailStations({
          query: args.query,
          line: args.line,
          interchangeOnly: Boolean(args.interchangeOnly),
          limit: args.limit ?? 25,
        });
      },
    ),
    spec(
      'gateway.open_data.series_analyze',
      'Analyze & Align Local Time Series',
      'Compute deterministic descriptive stats, sparklines, period alignment, YoY/share derivations, or Pearson correlation locally.',
      obj({
        mode: { type: 'string', enum: ['summary', 'derive', 'align', 'correlate', 'shares'] },
        values: { type: 'array', minItems: 1, maxItems: 5000, items: { type: 'number' } },
        valuesB: { type: 'array', minItems: 1, maxItems: 5000, items: { type: 'number' } },
        series: {
          type: 'array',
          minItems: 1,
          maxItems: 2000,
          items: obj({ period: str(32), value: { type: 'number' } }, ['period', 'value']),
        },
        seriesB: {
          type: 'array',
          minItems: 1,
          maxItems: 2000,
          items: obj({ period: str(32), value: { type: 'number' } }, ['period', 'value']),
        },
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 200,
          items: obj({ label: str(120), value: num(0, 1e15) }, ['label', 'value']),
        },
        frequency: { type: 'string', enum: ['monthly', 'quarterly', 'annual'] },
        aggregation: { type: 'string', enum: ['mean', 'sum'] },
      }, ['mode']),
      TIER1_ANNOTATIONS,
      async args => {
        if (args.mode === 'summary') {
          const summary = summarizeNumericSeries(args.values);
          return { summary, sparkline: renderSparkline(args.values) };
        }
        if (args.mode === 'derive') {
          return deriveSeriesChanges(args.series, {
            frequency: args.frequency ?? 'monthly',
            aggregation: args.aggregation ?? 'mean',
          });
        }
        if (args.mode === 'align') {
          const aligned = alignNumericSeries(args.series, args.seriesB, {
            frequency: args.frequency ?? 'monthly',
            aggregation: args.aggregation ?? 'mean',
          });
          const correlation = aligned.count >= 2
            ? pearsonCorrelation(aligned.aligned.map(r => r.a), aligned.aligned.map(r => r.b))
            : null;
          return { ...aligned, correlation };
        }
        if (args.mode === 'correlate') {
          return pearsonCorrelation(args.values, args.valuesB);
        }
        return deriveCategoryShares(args.items);
      },
    ),
    spec(
      'gateway.open_data.finance_calculator',
      'Run Deterministic Financing & Headroom Scenarios',
      'Compute offline loan amortisation, multi-rate stress tests, or MSR/TDSR debt-service headroom with non-advice caveats.',
      obj({
        mode: { type: 'string', enum: ['amortisation', 'stress_test', 'headroom'] },
        principal: num(1, 1e12),
        annualRatePct: num(0, 100),
        ratesPct: { type: 'array', minItems: 1, maxItems: 24, items: num(0, 100) },
        years: num(0.5, 50),
        paymentsPerYear: int(1, 365),
        grossMonthlyIncome: num(1, 1e9),
        existingMonthlyDebt: num(0, 1e9),
        proposedMonthlyPayment: num(0, 1e9),
        msrCapPct: num(1, 100),
        tdsrCapPct: num(1, 100),
      }, ['mode']),
      TIER1_ANNOTATIONS,
      async args => {
        if (args.mode === 'amortisation') {
          return calculateAmortisation({
            principal: args.principal,
            annualRatePct: args.annualRatePct,
            years: args.years,
            paymentsPerYear: args.paymentsPerYear ?? 12,
          });
        }
        if (args.mode === 'stress_test') {
          return stressTestRates({
            principal: args.principal,
            years: args.years,
            ratesPct: args.ratesPct,
            paymentsPerYear: args.paymentsPerYear ?? 12,
          });
        }
        return calculateRepaymentHeadroom({
          grossMonthlyIncome: args.grossMonthlyIncome,
          existingMonthlyDebt: args.existingMonthlyDebt ?? 0,
          proposedMonthlyPayment: args.proposedMonthlyPayment ?? 0,
          msrCapPct: args.msrCapPct ?? 30,
          tdsrCapPct: args.tdsrCapPct ?? 55,
        });
      },
    ),
  ];
}

export function buildOpenDataTier2Specs(ctx) {
  let sharedClient = null;
  function getHttpClient() {
    if (ctx.openDataHttpClient) return ctx.openDataHttpClient;
    // data.gov.sg counts requests in 10-second windows. A key doubles the allowance.
    const scale = dataGovHeaders().headers ? 2 : 1;
    const quota = limit => ({ limit: limit * scale, windowMs: 10_500, maxWaitMs: 12_000 });
    sharedClient ??= createOpenDataHttpClient({
      allowedOrigins: OPEN_DATA_ALLOWED_ORIGINS,
      userAgent: USER_AGENT,
      quotas: { 'https://api-open.data.gov.sg': quota(6), 'https://data.gov.sg': quota(4) },
      ...(ctx.fetchImpl ? { fetchImpl: ctx.fetchImpl } : {}),
    });
    return sharedClient;
  }

  function dataGovHeaders() {
    const key = typeof ctx.env?.DATA_GOV_SG_API_KEY === 'string' ? ctx.env.DATA_GOV_SG_API_KEY.trim() : '';
    return key ? { headers: { 'x-api-key': key }, authScopeSecret: `data_gov_sg:${key}` } : { headers: null, authScopeSecret: '' };
  }

  async function executeBuiltRequest(built, auth, sliceOpts, signal) {
    const res = await getHttpClient().getJson({
      origin: built.origin,
      path: built.path,
      query: built.query,
      headers: auth.headers,
      authScopeSecret: auth.authScopeSecret,
      ttlMs: built.ttlMs,
      signal,
    });
    return boundWireProjection(projectOpenDataWire({
      provider: built.provider,
      operation: built.operation,
      wire: res.data,
      limit: sliceOpts.limit ?? 25,
      offset: sliceOpts.offset ?? 0,
      offsetApplied: built.query.offset !== undefined,
      columnLimit: sliceOpts.columnLimit,
      retrievedAt: res.retrievedAt,
      cached: res.cached,
      extraCaveats: built.caveats,
    }));
  }

  return [
    spec(
      'gateway.open_data.portal_query',
      'Query Zero-Auth data.gov.sg Datasets & Rows',
      'Fetch read-only data.gov.sg v2 catalogue/metadata/rows or CKAN datastore_search across curated public datasets ($0).',
      obj({
        mode: { type: 'string', enum: ['catalogue', 'metadata', 'rows', 'datastore_search'] },
        dataset: str(80),
        query: str(160),
        filters: dynamicBag,
        sort: str(80),
        page: int(1, 1000),
        limit: int(1, 100),
        offset: int(0, 50_000),
      }),
      TIER2_READ_ANNOTATIONS,
      async (args, signal) => {
        const mode = args.mode ?? (args.dataset ? 'datastore_search' : 'catalogue');
        const built = mode === 'datastore_search'
          ? buildOpenDataRequest({
              provider: 'data_gov_sg_ckan',
              operation: 'datastore_search',
              params: {
                dataset: args.dataset,
                q: args.query,
                filters: args.filters,
                sort: args.sort,
                limit: args.limit ?? 25,
                offset: args.offset ?? 0,
              },
            })
          : buildOpenDataRequest({
              provider: 'data_gov_sg_v2',
              operation: mode === 'catalogue' ? 'datasets' : mode === 'metadata' ? 'metadata' : 'list_rows',
              params: { dataset: args.dataset, page: args.page },
            });
        return executeBuiltRequest(built, dataGovHeaders(), { limit: args.limit ?? 25, offset: args.offset ?? 0 }, signal);
      },
    ),
    spec(
      'gateway.open_data.corporate_lookup',
      'Search Public ACRA Corporate Registry Records',
      'Query public ACRA UEN/entity registration records with mandatory non-solvency and non-endorsement caveats ($0).',
      obj({
        action: { type: 'string', enum: ['shards', 'search', 'uen_lookup'] },
        query: str(160),
        uen: str(16),
        resourceId: str(64),
        limit: int(1, 50),
        offset: int(0, 10_000),
      }),
      TIER2_READ_ANNOTATIONS,
      async (args, signal) => {
        const action = args.action ?? (args.uen ? 'uen_lookup' : 'search');
        if (action === 'shards') {
          return { authority: false, count: SG_ACRA_SHARDS.length, caveat: CORPORATE_ENTITY_CAVEAT, shards: SG_ACRA_SHARDS };
        }
        const dataset = args.resourceId ?? describeOpenDataDataset('acra_entities_master').datasetId;
        const built = buildOpenDataRequest({
          provider: 'data_gov_sg_ckan',
          operation: 'datastore_search',
          params: {
            dataset,
            corporateShard: true,
            ...(action === 'uen_lookup' ? { uen: args.uen } : { q: args.query }),
            limit: args.limit ?? 20,
            offset: args.offset ?? 0,
          },
        });
        return executeBuiltRequest(built, dataGovHeaders(), { limit: args.limit ?? 20, offset: args.offset ?? 0 }, signal);
      },
    ),
    spec(
      'gateway.open_data.realtime_environment',
      'Fetch Real-Time NEA/MSS Weather & Air Quality',
      'Read live Singapore weather forecasts, rainfall, temperature, wind, humidity, PSI, PM2.5, or UV index ($0).',
      obj({
        feed: { type: 'string', enum: [...SG_REALTIME_FEEDS] },
        date: str(40),
        limit: int(1, 100),
      }, ['feed']),
      TIER2_READ_ANNOTATIONS,
      async (args, signal) => {
        const built = buildOpenDataRequest({
          provider: 'data_gov_sg_realtime',
          operation: 'realtime_feed',
          params: { feed: args.feed, ...(args.date ? { date: args.date } : {}) },
        });
        return executeBuiltRequest(built, dataGovHeaders(), { limit: args.limit ?? 50, offset: 0 }, signal);
      },
    ),
    spec(
      'gateway.open_data.singstat_query',
      'Query SingStat National Statistical Tables',
      'Read zero-auth SingStat TableBuilder series across business formations, GDP, CPI, income, wages, trade, and demographics ($0).',
      obj({
        table: str(64),
        search: str(120),
        seriesNoOrRowNo: str(32),
        periods: int(1, 120),
        limit: int(1, 100),
        offset: int(0, 5000),
      }, ['table']),
      TIER2_READ_ANNOTATIONS,
      async (args, signal) => {
        const built = buildOpenDataRequest({
          provider: 'singstat_tabledata',
          operation: 'tabledata',
          params: {
            table: args.table,
            ...(args.search ? { search: args.search } : {}),
            ...(args.seriesNoOrRowNo ? { seriesNoOrRowNo: args.seriesNoOrRowNo } : {}),
          },
        });
        return executeBuiltRequest(
          built,
          { headers: null, authScopeSecret: '' },
          { limit: args.limit ?? 25, offset: args.offset ?? 0, columnLimit: args.periods ?? 24 },
          signal,
        );
      },
    ),
    { requiredEnv: 'LTA_ACCOUNT_KEY', ...spec(
      'gateway.open_data.lta_query',
      'Query LTA DataMall Live Land Transport',
      'Fetch live bus arrivals, bus stops, traffic incidents/images, carpark availability, or taxi coordinates (requires LTA_ACCOUNT_KEY env).',
      obj({
        operation: {
          type: 'string',
          enum: ['bus_arrival', 'bus_stops', 'traffic_incidents', 'traffic_images', 'carpark_availability', 'taxi_availability'],
        },
        busStopCode: str(5, { pattern: '^\\d{5}$' }),
        serviceNumber: str(16),
        skip: int(0, 50_000),
        limit: int(1, 100),
      }, ['operation']),
      TIER2_READ_ANNOTATIONS,
      async (args, signal) => {
        const built = buildOpenDataRequest({
          provider: 'lta_datamall',
          operation: args.operation,
          params: {
            ...(args.busStopCode ? { busStopCode: args.busStopCode } : {}),
            ...(args.serviceNumber ? { serviceNumber: args.serviceNumber } : {}),
            ...(args.skip !== undefined ? { skip: args.skip } : {}),
          },
        });
        const key = typeof ctx.env?.LTA_ACCOUNT_KEY === 'string' ? ctx.env.LTA_ACCOUNT_KEY.trim() : '';
        if (!key) throw missingCredentialError('LTA_ACCOUNT_KEY', 'LTA DataMall');
        return executeBuiltRequest(
          built,
          { headers: { AccountKey: key }, authScopeSecret: `lta:${key}` },
          { limit: args.limit ?? 50, offset: 0 },
          signal,
        );
      },
    ) },
    { requiredEnv: 'ONEMAP_API_TOKEN', ...spec(
      'gateway.open_data.onemap_query',
      'Query OneMap Search, Reverse Geocoding, Routing & Themes',
      'Run OneMap address search, reverse geocoding, multimodal routing, and civic theme queries (requires ONEMAP_API_TOKEN env).',
      obj({
        operation: { type: 'string', enum: ['search', 'reverse_geocode', 'route', 'themes', 'retrieve_theme'] },
        query: str(200),
        page: int(1, 100),
        includeGeometry: { type: 'boolean' },
        latitude: num(1.1, 1.6),
        longitude: num(103.5, 104.1),
        bufferMeters: int(0, 500),
        startLatitude: num(1.1, 1.6),
        startLongitude: num(103.5, 104.1),
        endLatitude: num(1.1, 1.6),
        endLongitude: num(103.5, 104.1),
        routeType: { type: 'string', enum: ['walk', 'drive', 'cycle', 'pt'] },
        themeName: str(80),
        limit: int(1, 100),
      }, ['operation']),
      TIER2_READ_ANNOTATIONS,
      async (args, signal) => {
        const built = buildToolRequest({
          provider: 'onemap',
          operation: args.operation,
          params: args,
        });
        const token = typeof ctx.env?.ONEMAP_API_TOKEN === 'string' ? ctx.env.ONEMAP_API_TOKEN.trim() : '';
        if (!token) throw missingCredentialError('ONEMAP_API_TOKEN', `OneMap ${args.operation}`);
        const auth = { headers: { Authorization: token }, authScopeSecret: `onemap:${token}` };
        return executeBuiltRequest(built, auth, { limit: args.limit ?? 25, offset: 0 }, signal);
      },
    ) },
  ];
}
