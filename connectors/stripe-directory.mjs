// Offline Stripe Directory Inspect adapter. Replies are caller-supplied and only typed fields are kept.
import {
  commerceFailure, digestCommerceJson, freezeCommerceJson, isPlainCommerceRecord, parseCommerceJson,
  requireCommerceHttpsUrl,
} from './commerce-interoperability.mjs';

const ROUTE_TYPES = Object.freeze(['api', 'mcp', 'ucp', 'browser_checkout']);
const MECHANISMS = Object.freeze(['card', 'link', 'machine_payments_protocol', 'mpp', 'shared_payment_token', 'x402']);
const MAX_ITEMS = 8;
const MAX_RESPONSE_BYTES = 64_000;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const LOCAL_SUFFIXES = ['localhost', 'local', 'internal', 'home.arpa'];

export const stripeDirectory = freezeCommerceJson({
  docs: 'https://docs.stripe.com/directory/inspect.md',
  docsDigest: '90e32246b969d605521f355dccae7ccf5ad52c0e061f932b4f3e040df28e5125',
  endpoint: 'https://api.stripe.com/v1/directory/inspect',
  apiVersion: '2026-10-28.preview',
  preview: true,
  routeTypes: [...ROUTE_TYPES],
  paymentMechanisms: [...MECHANISMS],
});

const boundary = () => ({
  authority: false, networkDispatched: false, paymentOrSettlementAuthority: false, humanApprovalRequired: true,
  protocol: 'stripe-directory', protocolVersion: stripeDirectory.apiVersion,
});

function fields(input, keys) {
  if (!isPlainCommerceRecord(input) || Object.keys(input).some(key => !keys.includes(key))) commerceFailure('STRIPE_DIRECTORY_INVALID_INPUT');
  return input;
}

export function normalizeStripeDirectoryHost(value) {
  const invalid = () => commerceFailure('STRIPE_DIRECTORY_INVALID_HOST', 'merchant must be a public hostname or HTTPS URL');
  if (typeof value !== 'string' || !value || value.length > 2048 || /[\s\u0000-\u001f\u007f\\]/u.test(value)) invalid();
  let host;
  if (value.includes('://')) {
    let url;
    try { url = new URL(value); } catch { invalid(); }
    if (url.protocol !== 'https:' || url.username || url.password) invalid();
    host = url.hostname;
  } else {
    if (/[/?#@:%]/u.test(value)) invalid();
    try { host = new URL('https://' + value).hostname; } catch { invalid(); }
  }
  host = host.toLowerCase().replace(/\.$/u, '').replace(/^www\./u, '');
  const labels = host.split('.');
  if (host.length > 253 || labels.length < 2 || !labels.every(label => LABEL.test(label))) invalid();
  // A numeric last label is an IPv4 address; bracketed IPv6 already fails the label check.
  if (/^\d+$/u.test(labels.at(-1))) invalid();
  if (LOCAL_SUFFIXES.some(suffix => host === suffix || host.endsWith('.' + suffix))) invalid();
  return host;
}

export function buildStripeDirectoryInspectRequest(input) {
  const host = normalizeStripeDirectoryHost(fields(input, ['merchant']).merchant);
  return freezeCommerceJson({
    ...boundary(),
    merchant: host,
    method: 'GET',
    url: `${stripeDirectory.endpoint}?url=${encodeURIComponent(host)}`,
    headers: { 'Stripe-Version': stripeDirectory.apiVersion },
    hostOwnedRequirements: ['Send without credentials or cookies', 'Project the reply with the same merchant'],
    dispatchReady: false,
  });
}

function httpsUrl(value) {
  try {
    const url = requireCommerceHttpsUrl(value, 'STRIPE_DIRECTORY_INVALID_URL', { allowSearchHash: true });
    return url.port ? null : url;
  } catch { return null; }
}

function mechanismsOf(value, losses) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
  const known = [...new Set(value.filter(name => MECHANISMS.includes(name)))];
  if (value.some(name => !MECHANISMS.includes(name))) losses.add('unknown_payment_mechanism');
  return known;
}

function routeOf(action, host, losses) {
  if (!isPlainCommerceRecord(action) || typeof action.type !== 'string') commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
  if (!ROUTE_TYPES.includes(action.type)) { losses.add('unknown_route_type'); return null; }
  const priority = action.priority_order ?? null;
  if (priority !== null && !Number.isSafeInteger(priority)) commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
  const route = { type: action.type, priority, paymentMechanisms: mechanismsOf(action.payment_mechanisms, losses) };
  if (action.type === 'ucp' && action.well_known_endpoint != null) {
    const url = httpsUrl(action.well_known_endpoint);
    if (url && url.hostname.replace(/^www\./u, '') === host) route.wellKnownEndpoint = url.href;
    else losses.add('ucp_endpoint_rejected');
  }
  return route;
}

function suggestedOf(value, losses) {
  if (value === undefined || value === null) return [];
  if (!isPlainCommerceRecord(value)) commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
  return mechanismsOf(Object.keys(value), losses).map(name => {
    const tools = value[name]?.agent_tools;
    if (tools != null && !isPlainCommerceRecord(tools)) commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
    const currencies = new Set();
    for (const tool of Object.values(tools ?? {})) {
      const list = tool?.supported_currencies;
      if (list == null) continue;
      if (!Array.isArray(list)) commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
      for (const code of list) {
        if (typeof code === 'string' && /^[A-Za-z0-9_]{3,16}$/u.test(code)) currencies.add(code.toUpperCase());
        else losses.add('currency_rejected');
      }
    }
    return { name, currencies: [...currencies].sort().slice(0, 16) };
  });
}

function documentationOf(value, losses) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
  const kept = [];
  for (const entry of value) {
    const url = httpsUrl(entry);
    if (!url) losses.add('documentation_url_rejected');
    else if (kept.length < MAX_ITEMS) kept.push(url.href);
    else losses.add('documentation_truncated');
  }
  return kept;
}

export async function projectStripeDirectoryInspect(input) {
  const { merchant, response } = fields(input, ['merchant', 'response']);
  const host = normalizeStripeDirectoryHost(merchant);
  const record = parseCommerceJson(response, MAX_RESPONSE_BYTES);
  if (record.object !== 'directory.inspect_result' || typeof record.id !== 'string' || !/^[A-Za-z0-9_]{1,160}$/u.test(record.id)) {
    commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
  }
  if (record.url !== host) commerceFailure('STRIPE_DIRECTORY_HOST_MISMATCH', 'The reply is for a different merchant');
  const base = { ...boundary(), merchant: host, responseDigest: await digestCommerceJson(record, MAX_RESPONSE_BYTES) };
  if (record.id === 'diren_no_entry_found') {
    return freezeCommerceJson({ ...base, listed: false, routes: [], paymentMechanisms: [], documentation: [], fallback: 'existing-integration', losses: [] });
  }
  const losses = new Set();
  const actions = record.agent_integration_actions ?? [];
  if (!Array.isArray(actions)) commerceFailure('STRIPE_DIRECTORY_INVALID_RESPONSE');
  const routes = actions.map(action => routeOf(action, host, losses)).filter(Boolean)
    .sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity));
  if (routes.length > MAX_ITEMS) losses.add('routes_truncated');
  const paymentMechanisms = suggestedOf(record.suggested_payment_mechanisms, losses);
  const documentation = documentationOf(record.documentation, losses);
  const profile = record.network_business_profile;
  return freezeCommerceJson({
    ...base,
    listed: true,
    entryId: record.id,
    ...(typeof profile === 'string' && /^profile_[A-Za-z0-9]{1,128}$/u.test(profile) ? { businessProfile: profile } : {}),
    routes: routes.slice(0, MAX_ITEMS),
    paymentMechanisms,
    documentation,
    ...(routes.length ? {} : { fallback: 'existing-integration' }),
    losses: [...losses].sort(),
  });
}
