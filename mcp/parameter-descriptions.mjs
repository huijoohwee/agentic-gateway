// Parameter descriptions for the public open-data profile, kept beside the registry so the tool files stay small.
const LIMIT = 'Most records to return.';
const OFFSET = 'Records to skip, for paging.';
const PERIOD = 'Calendar period, such as 2026-05, 2026-Q2 or 2026.';

export const PARAMETER_DESCRIPTIONS = Object.freeze({
  'gateway.profiles.discover': {
    hostFacts: 'Facts true of the calling host. Omit to list every profile with what it still needs.',
    route: 'Only show profiles that offer this route.',
  },
  'gateway.tools.recommend': {
    query: 'The question or task, in plain words.',
    maxResults: 'Most tools to recommend. Default 6.',
  },
  'gateway.transfer.serialize_records': {
    name: 'Name of the table.',
    format: 'Output format.',
    orientation: 'rows keeps one record per line; columns swaps rows and columns. Default rows.',
    columns: 'Column headings, in order.',
    'columns[].name': 'Heading text.',
    rows: 'Records, in order.',
    'rows[].cells': 'One value per column, in column order.',
  },
  'gateway.open_data.catalog': {
    section: 'Part of the catalog to show. Default summary.',
    domain: 'Only datasets in this subject area. Used by the summary and datasets sections.',
    query: 'Only datasets matching this text. Used by the summary and datasets sections.',
  },
  'gateway.open_data.build_request': {
    provider: 'Data source to build the request for.',
    operation: 'Operation the source supports; the catalog sources section lists them.',
    params: 'Inputs for the operation, named as in the matching query tool, such as { "feed": "psi" }.',
  },
  'gateway.open_data.project_wire': {
    provider: 'Source that produced the saved payload.',
    operation: 'Operation that produced the saved payload.',
    wire: 'The saved response body, as JSON text.',
    limit: `${LIMIT} Default 50. For SingStat, also the most periods kept in each series.`,
    offset: 'Records in the saved payload to skip, for paging.',
  },
  'gateway.open_data.rail_stations': {
    action: 'summary describes the network, search filters stations, detail reads one, nearest needs coordinates. Default search.',
    query: 'Station name in English, a station code such as EW12, or a Chinese name for the larger stations.',
    line: 'Line code: NS, EW, CG, NE, CC, DT, TE, BP, SK or PG. Used by search.',
    interchangeOnly: 'true returns only interchange stations. Used by search.',
    latitude: 'WGS84 latitude in Singapore. Required by nearest.',
    longitude: 'WGS84 longitude in Singapore. Required by nearest.',
    maxMeters: 'Search radius in metres for nearest. Default 5000.',
    limit: 'Most stations to return. Default 5 for nearest, 25 for search.',
  },
  'gateway.open_data.series_analyze': {
    mode: 'summary and correlate read values; derive and align read series; shares reads items.',
    values: 'Numbers in time order, for summary or correlate.',
    valuesB: 'Second list of the same length, for correlate.',
    series: 'Dated observations, for derive or align.',
    'series[].period': PERIOD,
    'series[].value': 'Observed value.',
    seriesB: 'Second dated series, for align.',
    'seriesB[].period': PERIOD,
    'seriesB[].value': 'Observed value.',
    items: 'Categories whose shares of the total are wanted, for shares.',
    'items[].label': 'Category name.',
    'items[].value': 'Category amount.',
    frequency: 'Period length to compare at, for derive or align. Default monthly.',
    aggregation: 'How to combine values inside one period. Default mean.',
  },
  'gateway.open_data.finance_calculator': {
    mode: 'amortisation prices one loan, stress_test compares rates, headroom checks income against debt limits.',
    principal: 'Loan amount. Used by amortisation and stress_test.',
    annualRatePct: 'Yearly interest rate in percent, for amortisation.',
    ratesPct: 'Yearly interest rates in percent to compare, for stress_test.',
    years: 'Loan length in years. Used by amortisation and stress_test.',
    paymentsPerYear: 'Payments in a year. Default 12.',
    grossMonthlyIncome: 'Monthly income before deductions, for headroom.',
    existingMonthlyDebt: 'Monthly debt payments already committed, for headroom. Default 0.',
    proposedMonthlyPayment: 'Monthly payment being considered, for headroom. Default 0.',
    msrCapPct: 'Mortgage servicing ratio limit in percent. Default 30; check the current rule.',
    tdsrCapPct: 'Total debt servicing ratio limit in percent. Default 55; check the current rule.',
  },
  'gateway.open_data.portal_query': {
    mode: 'catalogue lists datasets, metadata describes one, rows and datastore_search read records. Default datastore_search with a dataset, otherwise catalogue.',
    dataset: 'Dataset key from the catalog, or a data.gov.sg dataset ID. Required except by catalogue.',
    query: 'Text to find in the records. Used by datastore_search.',
    filters: 'Exact matches as column-to-value pairs. Used by datastore_search.',
    sort: 'Column and direction, such as "month desc". Used by datastore_search.',
    page: 'Page of the dataset list. Used by catalogue.',
    limit: `${LIMIT} Default 25.`,
    offset: 'Records to skip. datastore_search can page through a whole dataset; rows only through the first page.',
  },
  'gateway.open_data.corporate_lookup': {
    action: 'uen_lookup reads one entity, search matches names, shards lists how the registry is split by name. Default follows uen.',
    query: 'Entity name or part of it, for search.',
    uen: 'Unique Entity Number, for uen_lookup.',
    resourceId: 'data.gov.sg dataset ID to read instead of the master registry file.',
    limit: `${LIMIT} Default 20.`,
    offset: OFFSET,
  },
  'gateway.open_data.realtime_environment': {
    feed: 'Weather or air-quality feed to read.',
    date: 'Past date as YYYY-MM-DD, or an ISO timestamp. Omit for the latest reading.',
    limit: `${LIMIT} Default 50.`,
  },
  'gateway.open_data.singstat_query': {
    table: 'Table key from the catalog singstat section, or a SingStat table ID.',
    search: 'Only series whose name matches this text.',
    seriesNoOrRowNo: 'Only this SingStat series or row number.',
    periods: 'Most recent periods to keep in each series. Default 24.',
    limit: 'Most series to return. Default 25.',
    offset: 'Series to skip, for paging.',
  },
  'gateway.open_data.lta_query': {
    operation: 'Transport data to read. bus_arrival needs busStopCode.',
    busStopCode: 'Five-digit bus stop code, for bus_arrival.',
    serviceNumber: 'Only this bus service, for bus_arrival.',
    skip: 'Stops to skip in multiples of 500, for bus_stops.',
    limit: `${LIMIT} Default 50.`,
  },
  'gateway.open_data.onemap_query': {
    operation: 'search finds addresses without a key; the other operations need a OneMap token on the server.',
    query: 'Address, building or postal code, for search.',
    page: 'Result page, for search. Default 1.',
    includeGeometry: 'false leaves coordinates out of search results. Default true.',
    latitude: 'WGS84 latitude, for reverse_geocode.',
    longitude: 'WGS84 longitude, for reverse_geocode.',
    bufferMeters: 'Radius in metres, for reverse_geocode. Default 40.',
    startLatitude: 'Start latitude, for route.',
    startLongitude: 'Start longitude, for route.',
    endLatitude: 'End latitude, for route.',
    endLongitude: 'End longitude, for route.',
    routeType: 'Way of travelling, for route; pt is public transport. Default walk.',
    themeName: 'Theme query name from the themes operation, for retrieve_theme.',
    limit: `${LIMIT} Default 25.`,
  },
});

function describe(schema, texts, prefix) {
  if (!schema?.properties) return schema;
  const properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => {
    const path = prefix + key;
    const nested = value.items?.properties
      ? { ...value, items: describe(value.items, texts, `${path}[].`) }
      : describe(value, texts, `${path}.`);
    return [key, texts[path] ? { ...nested, description: texts[path] } : nested];
  }));
  return { ...schema, properties };
}

export function describeParameters(toolName, inputSchema) {
  const texts = PARAMETER_DESCRIPTIONS[toolName];
  return texts ? describe(inputSchema, texts, '') : inputSchema;
}
