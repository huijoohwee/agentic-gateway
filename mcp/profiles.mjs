// Server-side MCP tool profile subsetting and deterministic zero-LLM tool recommendation.
import { deepFreeze, invalidParams } from './schemas.mjs';

export const GATEWAY_TOOL_PROFILES = deepFreeze([
  {
    id: 'all',
    title: 'All Registered Tools',
    description: 'Full Gateway MCP tool inventory across offline Tier-1 and enabled Tier-2 surfaces.',
  },
  {
    id: 'core',
    title: 'Core Gateway & Discovery',
    description: 'Capability profile discovery, pinned workspace references, presets, tabular serialization, and tool routing.',
  },
  {
    id: 'open-data',
    title: 'Public Open-Data Suite',
    description: 'Open-data catalogs, request builders, wire projectors, series analytics, finance scenarios, rail lookup, and live public APIs.',
  },
  {
    id: 'environment',
    title: 'Weather, Air Quality & Civic Environment',
    description: 'Real-time weather forecasts, rainfall, temperature, PSI, PM2.5, UV, civic open datasets, and series analytics.',
  },
  {
    id: 'economy',
    title: 'Macro, Statistics, Corporate & Commerce',
    description: 'SingStat macroeconomic/demographic tables, public corporate UEN shards, MAS rates, finance scenarios, and market/payment specs.',
  },
  {
    id: 'commerce',
    title: 'Commerce Protocol Interoperability',
    description: 'Offline, version-pinned UCP and ACP checkout descriptors and Stripe Directory route inspection with human handoff.',
  },
  {
    id: 'mobility',
    title: 'Transit, Rail & Land Transport',
    description: 'Offline MRT/LRT rail station index, LTA DataMall bus/traffic/carpark/taxi queries, COE datasets, OneMap routing, and Google Maps.',
  },
  {
    id: 'spatial',
    title: 'Geocoding, Addressing & Spatial Lookup',
    description: 'OneMap search/reverse-geocode/themes, nearest rail stations, and Google Maps place/route contracts.',
  },
  {
    id: 'presets',
    title: 'Prompt Presets & Pinned References',
    description: 'Prompt preset metadata, SHA-256-verified workspace guidelines, schemas, dictionaries, and portable skills.',
  },
  {
    id: 'tables',
    title: 'Local Tables & Read-Only SQL',
    description: 'Schema discovery, data profiling and read-only SQL over tables the operator supplies with --tables, plus series analytics and export.',
  },
]);

export const GATEWAY_PROFILE_IDS = deepFreeze(GATEWAY_TOOL_PROFILES.map(item => item.id));
const VALID_PROFILES = new Set(GATEWAY_PROFILE_IDS);

const ALWAYS_INCLUDED = new Set([
  'gateway.profiles.discover',
  'gateway.profiles.list',
  'gateway.tools.recommend',
]);

const PROFILE_PREFIXES = Object.freeze({ 'open-data': 'gateway.open_data.', tables: 'gateway.tables.' });

const PROFILE_RULES = Object.freeze({
  core: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.references.list',
    'gateway.references.get',
    'gateway.presets.list',
    'gateway.transfer.serialize_records',
    'gateway.github_mcp.describe',
    'gateway.hosted_mcp.call_readonly',
    'gateway.github_mcp.call_readonly',
    'gateway.audio.transcribe_local',
    'gateway.audio.speech_local',
  ]),
  'open-data': new Set([
    ...ALWAYS_INCLUDED,
    'gateway.transfer.serialize_records',
  ]),
  environment: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.open_data.catalog',
    'gateway.open_data.build_request',
    'gateway.open_data.project_wire',
    'gateway.open_data.series_analyze',
    'gateway.open_data.portal_query',
    'gateway.open_data.realtime_environment',
    'gateway.google_maps_mcp.describe',
  ]),
  economy: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.open_data.catalog',
    'gateway.open_data.build_request',
    'gateway.open_data.project_wire',
    'gateway.open_data.series_analyze',
    'gateway.open_data.finance_calculator',
    'gateway.open_data.portal_query',
    'gateway.open_data.corporate_lookup',
    'gateway.open_data.singstat_query',
    'gateway.moomoo.coverage',
    'gateway.moomoo.describe_market_route',
    'gateway.moomoo.build_market_request',
    'gateway.moomoo.project_market_wire',
    'gateway.moomoo.replay_frame',
    'gateway.hitpay.build_sandbox_request',
    'gateway.hitpay.verify_webhook',
    'gateway.stripe.build_test_payment_link',
    'gateway.stripe.payment_link',
  ]),
  commerce: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.commerce.protocol.inspect',
    'gateway.commerce.checkout.build_request',
    'gateway.commerce.checkout.project_handoff',
    'gateway.commerce.directory.inspect',
  ]),
  mobility: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.open_data.catalog',
    'gateway.open_data.build_request',
    'gateway.open_data.project_wire',
    'gateway.open_data.rail_stations',
    'gateway.open_data.portal_query',
    'gateway.open_data.lta_query',
    'gateway.open_data.onemap_query',
    'gateway.google_maps_mcp.describe',
    'gateway.google_maps_mcp.build_request',
  ]),
  spatial: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.open_data.catalog',
    'gateway.open_data.build_request',
    'gateway.open_data.project_wire',
    'gateway.open_data.rail_stations',
    'gateway.open_data.onemap_query',
    'gateway.google_maps_mcp.describe',
    'gateway.google_maps_mcp.build_request',
  ]),
  presets: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.presets.list',
    'gateway.references.list',
    'gateway.references.get',
  ]),
  tables: new Set([
    ...ALWAYS_INCLUDED,
    'gateway.open_data.series_analyze',
    'gateway.transfer.serialize_records',
  ]),
});

export function validateGatewayProfile(profile = 'all') {
  const normalized = typeof profile === 'string' ? profile.trim().toLowerCase() : '';
  if (!VALID_PROFILES.has(normalized)) {
    throw invalidParams(`Invalid MCP tool profile "${String(profile)}"; expected one of ${GATEWAY_PROFILE_IDS.join(', ')}`, {
      code: 'INVALID_PROFILE',
      allowed: GATEWAY_PROFILE_IDS,
    });
  }
  return normalized;
}

export function toolMatchesProfile(toolName, profile = 'all') {
  const active = validateGatewayProfile(profile);
  if (active === 'all') return true;
  if (PROFILE_PREFIXES[active] && toolName.startsWith(PROFILE_PREFIXES[active])) return true;
  return PROFILE_RULES[active]?.has(toolName) === true;
}

// Public data cannot answer a question about the business's own money or trade, so a rule's `everyday` words do not
// count there and "cash forecast" is not weather. Its specific words, such as "uen" or "rain", still do.
const ACCOUNTING_REVIEW = /\b(?:who owes (?:me|us)(?: money)?|what (?:do I|do we) owe|bank statements?|bank reconciliation|reconcil(?:e|ing|iation)|bookkeeping|accounting review|general ledger|accounts (?:receivable|payable)|(?:payment|invoice) allocations?|outstanding invoices?|invoice ag(?:e?ing)|overdue invoices?)\b/iu;
const OWN_RECORDS = Object.freeze([
  /\b(?:cash|cash ?flow|revenue|sales|turnover|budget|profit|financial|demand|spending|cost|income|payroll)(?: flow)? (?:forecast|projection|outlook)s?\b/u,
  /\b(?:forecast|projection|outlook)s? (?:of |for |my |our |the )*(?:cash|revenue|sales|turnover|budget|profit|demand|spending|costs?|income|payroll|business|company|shop)\b/u,
  /\b(?:cover|afford|meet)\b(?:\W+\w+){0,3}\W+(?:wages?|salar(?:y|ies)|payroll)\b/u,
  /\b(?:i|we)\b(?:\W+\w+){0,3}\W+(?:make|pay|run)\b(?:\W+\w+){0,3}\W+(?:wages?|salar(?:y|ies)|payroll)\b/u,
  /\b(?:wages?|salar(?:y|ies)|payroll|labou?r)\b.*(?:%|\bpercent(?:age)?\b|\bshare\b).*\b(?:revenue|sales|turnover)\b/u,
  /\bnet (?:income|profit|margin)\b/u,
  /\b(?:my|our)(?: \w+){0,2} (?:revenue|sales|turnover|income|profit|margin|cash|payroll|wage bill|salaries|costs|expenses|budget|books|accounts|quote|invoices?|customers?)\b/u,
  /\bhow(?: is|'s| are)? (?:my|our|the) (?:business|company|shop|store|firm)\b/u,
]);
const PUBLIC_SCOPE = /\b(?:singapore|national|official|public|industry|industries|sector|economy|household|median|average)\b/u;
const asksAboutOwnRecords = text => !PUBLIC_SCOPE.test(text) && OWN_RECORDS.some(pattern => pattern.test(text));

const INTENT_RULES = Object.freeze([
  {
    keywords: ['sql', 'data warehouse', 'data quality', 'profile the data', 'profile the table', 'local table', 'local database', 'local dataset'],
    profile: 'tables',
    tools: ['gateway.tables.list', 'gateway.tables.describe', 'gateway.tables.query', 'gateway.tables.profile'],
    rationale: 'Explore and query local tables with read-only SQL. Present only when the operator starts Gateway with --tables.',
  },
  {
    keywords: ['ucp', 'acp', 'commerce protocol', 'checkout protocol', 'protocol interoperability', 'universal commerce'],
    profile: 'commerce',
    tools: ['gateway.commerce.protocol.inspect', 'gateway.commerce.checkout.build_request', 'gateway.commerce.checkout.project_handoff'],
    rationale: 'Inspect a pinned UCP profile or configured ACP endpoint, build an offline native request descriptor, and project a human-gated handoff.',
  },
  {
    keywords: ['weather', 'forecast', 'rain', 'raining', 'rainfall', 'temperature', 'humidity', 'wind', 'psi', 'pm25', 'pm2.5', 'haze', 'uv', 'air quality'],
    everyday: ['forecast'],
    profile: 'environment',
    tools: ['gateway.open_data.realtime_environment', 'gateway.open_data.catalog', 'gateway.open_data.series_analyze'],
    rationale: 'Use NEA/MSS real-time environment feeds and local series statistics.',
  },
  {
    keywords: ['mrt', 'lrt', 'station', 'train', 'interchange', 'rail', 'nearest station'],
    profile: 'mobility',
    tools: ['gateway.open_data.rail_stations', 'gateway.open_data.onemap_query'],
    rationale: 'Use the offline bundled MRT/LRT station index first, pairing with OneMap only when address geocoding is needed.',
  },
  {
    keywords: ['bus', 'arrival', 'traffic', 'carpark', 'parking', 'taxi', 'coe', 'datamall', 'lta'],
    profile: 'mobility',
    tools: ['gateway.open_data.lta_query', 'gateway.open_data.portal_query', 'gateway.open_data.build_request'],
    rationale: 'Use LTA DataMall live transport endpoints (when LTA_ACCOUNT_KEY is set) or public COE/carpark datasets.',
  },
  {
    keywords: ['address', 'postal', 'geocode', 'reverse geocode', 'onemap', 'planning area', 'school', 'childcare', 'preschool', 'hawker', 'nearby', 'route', 'walk', 'walking', 'coordinates'],
    profile: 'spatial',
    tools: ['gateway.open_data.onemap_query', 'gateway.open_data.rail_stations', 'gateway.open_data.portal_query', 'gateway.google_maps_mcp.describe'],
    rationale: 'Use OneMap elastic search/themes, static rail coordinates, or curated civic datasets.',
  },
  {
    keywords: ['uen', 'acra', 'company', 'corporate', 'entity', 'business registration', 'incorporation', 'formation', 'cessation'],
    everyday: ['company', 'corporate', 'entity', 'formation'],
    profile: 'economy',
    tools: ['gateway.open_data.corporate_lookup', 'gateway.open_data.singstat_query', 'gateway.open_data.catalog'],
    rationale: 'Query public ACRA UEN shards (with non-solvency caveat) and SingStat formation/cessation tables.',
  },
  {
    keywords: ['gdp', 'cpi', 'inflation', 'income', 'wage', 'salary', 'unemployment', 'labour', 'trade', 'retail', 'population', 'singstat', 'macro'],
    everyday: ['income', 'wage', 'salary', 'labour', 'trade', 'retail'],
    profile: 'economy',
    tools: ['gateway.open_data.singstat_query', 'gateway.open_data.portal_query', 'gateway.open_data.series_analyze'],
    rationale: 'Fetch official SingStat/DOS series, align frequencies locally, and compute deterministic YoY/correlation metrics.',
  },
  {
    keywords: ['mortgage', 'loan', 'amortisation', 'amortization', 'sora', 'interest rate', 'repayment', 'msr', 'tdsr', 'stress test', 'hdb', 'resale', 'property', 'flat'],
    profile: 'economy',
    tools: ['gateway.open_data.finance_calculator', 'gateway.open_data.portal_query', 'gateway.open_data.series_analyze'],
    rationale: 'Combine public HDB/MAS rate datasets with local deterministic amortisation, stress-test, andMSR/TDSR headroom math.',
  },
  {
    keywords: ['stripe payment', 'stripe checkout', 'payment link', 'checkout link', 'take a payment', 'collect a payment', 'collect a deposit'],
    profile: 'economy',
    tools: ['gateway.stripe.build_test_payment_link', 'gateway.hitpay.build_sandbox_request', 'gateway.stripe.payment_link'],
    rationale: 'Build a test-mode payment link or sandbox payment request offline. Nothing is sent and no money moves.',
  },
  {
    keywords: ['stripe directory', 'merchant directory', 'how to pay this merchant', 'how to pay a merchant'],
    profile: 'commerce',
    tools: ['gateway.commerce.directory.inspect'],
    rationale: 'Build a Stripe Directory lookup for a known merchant or project a saved reply into route candidates. Nothing is sent or paid.',
  },
  {
    keywords: ['hitpay', 'paynow', 'payment request'],
    profile: 'economy',
    tools: ['gateway.hitpay.build_sandbox_request'],
    rationale: 'Build a HitPay sandbox payment request offline. Nothing is sent and no money moves.',
  },
  {
    keywords: ['payment webhook', 'webhook signature'],
    profile: 'economy',
    tools: ['gateway.hitpay.verify_webhook'],
    rationale: 'Verify a received HitPay webhook signature with the server salt.',
  },
  {
    keywords: ['preset', 'prompt', 'skill', 'guideline', 'schema', 'dictionary', 'reference'],
    profile: 'presets',
    tools: ['gateway.references.list', 'gateway.references.get', 'gateway.presets.list'],
    rationale: 'Inspect SHA-256-pinned workspace references, portable skills, and prompt presets.',
  },
  {
    keywords: ['twitter', 'tweet', 'x.com', 'x api', 'x mcp', 'x post', 'post on x', 'post to x', 'search x', 'search on x', 'x trend', 'x user'],
    profile: 'all',
    tools: ['gateway.x_mcp.inspect'],
    rationale: 'Inspect the read-only X MCP contract, preview a read and its estimated price, or prepare a post link. Nothing is sent.',
  },
  {
    keywords: ['whatsapp', 'whatsapp business'],
    profile: 'all',
    tools: ['gateway.whatsapp_business_tools.setup', 'gateway.whatsapp_cloud.describe'],
    rationale: 'See how to set up WhatsApp Business in a supported client and inspect the WhatsApp Cloud tools. Nothing is sent.',
  },
  {
    keywords: ['csv', 'markdown', 'export', 'table', 'serialize'],
    profile: 'core',
    tools: ['gateway.transfer.serialize_records'],
    rationale: 'Serialize structured rows and columns deterministically as formula-safe CSV, JSON, or Markdown.',
  },
]);

// Match whole words and plain plurals, so "business" is not "bus" and "training" is not "train" or "rain".
const keywordPattern = keyword =>
  new RegExp(`(?<![\\p{L}\\p{N}])${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?(?![\\p{L}\\p{N}])`, 'u');
const INTENT_MATCHERS = INTENT_RULES.map(rule => ({
  ...rule,
  patterns: rule.keywords.map(keyword => ({
    pattern: keywordPattern(keyword), weight: keyword.includes(' ') ? 2 : 1, everyday: rule.everyday?.includes(keyword) === true,
  })),
}));

export function recommendGatewayTools(query, { availableTools = null, maxResults = 6 } = {}) {
  if (typeof query !== 'string' || !query.trim() || query.length > 1024) {
    throw invalidParams('query must be a non-empty string up to 1024 characters');
  }
  const limit = Number.isSafeInteger(maxResults) && maxResults >= 1 && maxResults <= 16 ? maxResults : 6;
  const text = query.trim().toLowerCase();
  const review = ACCOUNTING_REVIEW.test(text);
  const ownRecords = review || asksAboutOwnRecords(text);
  const allowedSet = Array.isArray(availableTools) ? new Set(availableTools.map(t => (typeof t === 'string' ? t : t.name))) : null;

  const scores = new Map();
  const reasons = new Map();
  let recommendedProfile = 'core';
  let bestProfileScore = 0;

  for (const rule of INTENT_MATCHERS) {
    // A request for reconciliation establishes neither a data source nor authority to act.
    if (review) break;
    let hits = 0;
    for (const { pattern, weight, everyday } of rule.patterns) {
      if (!(everyday && ownRecords) && pattern.test(text)) hits += weight;
    }
    if (hits > 0) {
      if (hits > bestProfileScore) {
        bestProfileScore = hits;
        recommendedProfile = rule.profile;
      }
      for (let idx = 0; idx < rule.tools.length; idx += 1) {
        const name = rule.tools[idx];
        const weight = hits * 10 + (rule.tools.length - idx);
        scores.set(name, (scores.get(name) ?? 0) + weight);
        if (!reasons.has(name)) reasons.set(name, rule.rationale);
      }
    }
  }

  if (scores.size === 0) {
    const ownTables = ownRecords && allowedSet?.has('gateway.tables.list') === true;
    return {
      authority: false,
      deterministic: true,
      llmInvoked: false,
      networkDispatched: false,
      matched: false,
      recommendedProfile,
      workflowChecklist: [],
      recommendations: [],
      noMatchReason: ownRecords
        ? "No Gateway rule covers this question. It is about the business's own records, which Gateway's public data does not hold. "
          + (ownTables ? 'Check gateway.tables.list for a table the operator supplied. If none fits, say so.' : 'Say so and request a selected local export.')
        : 'No Gateway rule covers this question. Say so instead of choosing a tool.',
      discoveryTools: [...(ownTables ? ['gateway.tables.list'] : ownRecords ? [] : ['gateway.open_data.catalog']),
        'gateway.references.list', 'gateway.profiles.discover'].filter(name => !allowedSet || allowedSet.has(name)),
    };
  }

  const ranked = [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tool, score]) => ({
      tool,
      score,
      availableInActiveProfile: allowedSet ? allowedSet.has(tool) : true,
      rationale: reasons.get(tool) ?? '',
    }))
    .slice(0, limit);

  return {
    authority: false,
    deterministic: true,
    llmInvoked: false,
    networkDispatched: false,
    matched: true,
    recommendedProfile,
    workflowChecklist: [
      '1. Inspect catalog/metadata & freshness before broad row queries.',
      '2. Fetch minimal bounded pages (limit <= 100) with explicit filters.',
      '3. Align calendar periods & units before comparing multi-agency series.',
      '4. Run statistics, correlations, or repayment math locally.',
      '5. Cite publisher, dataset/table ID, period, freshness, and caveats.',
    ],
    recommendations: ranked,
  };
}
