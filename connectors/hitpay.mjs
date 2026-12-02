// Offline HitPay commerce profile. The host sends requests and holds credentials.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const amountText = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/;
const methods = new Set(['paynow_online', 'card', 'wechat', 'alipay', 'grabpay', 'grabpay_direct', 'grabpay_paylater', 'shopee_pay', 'wifi_card_reader', 'touch_n_go', 'qrph_netbank', 'fpx']);
const qrMethods = new Set(['paynow_online', 'qrph_netbank', 'shopee_pay']);
const sandboxMethods = new Set(['paynow_online', 'card', 'shopee_pay', 'grabpay', 'grabpay_direct', 'grabpay_paylater']);
const autoChargeMethods = { card: 'card', shopee_pay: 'shopee_recurring', grabpay: 'grabpay_direct', touch_n_go: 'touch_n_go' };
const recurringGenerate = { card: 'generate_direct_link', shopee_recurring: 'generate_direct_link', grabpay_direct: 'generate_direct_link', touch_n_go: 'generate_direct_link' };
const sandboxRecurring = new Set(['card', 'shopee_recurring', 'grabpay_direct', 'touch_n_go']);
const statuses = new Set(['pending', 'completed', 'failed', 'expired', 'canceled', 'inactive']);
const eventTypes = new Set(['created', 'updated', 'completed']);
const eventObjects = new Set(['charge', 'payout', 'invoice', 'order', 'transfer', 'payment_request']);
const fieldOrder = ['amount', 'currency', 'payment_methods', 'email', 'name', 'phone', 'wifi_terminal_id', 'staff_id', 'location_id', 'business_location_id', 'purpose', 'reference_number', 'redirect_url', 'webhook', 'allow_repeated_payments', 'expiry_date', 'expires_after', 'send_email', 'send_sms', 'address', 'generate_qr', 'metadata'];
const inputKeys = new Set(['credential', 'env', 'encoding', ...fieldOrder]);
const addressOrder = ['line1', 'line2', 'city', 'state', 'country', 'postal_code'];
const allowed = {
  mcp: ['sales', 'transactions', 'payouts', 'balances', 'payment-link', 'invoice', 'product', 'plan', 'billpay-read'],
  plugin: ['payment-request', 'webhook-verify'],
  'api-key': ['payment-request', 'payment-status', 'webhook-verify', 'recurring-billing', 'recurring-charge'],
  vercel: ['payment-request', 'payment-status', 'business-read'],
};
const denied = {
  mcp: ['refund', 'transfer', 'move-money', 'bill-payment', 'settings'],
  plugin: ['refund', 'transfer', 'move-money', 'bill-payment', 'settings'],
  'api-key': ['refund', 'transfer', 'move-money', 'settings'],
  vercel: ['refund', 'cancel', 'recurring', 'product', 'order', 'invoice', 'customer', 'webhook-register', 'transfer', 'settings'],
};

export const hitpayDocs = Object.freeze({
  index: 'https://docs.hitpayapp.com/llms.txt',
  full: 'https://docs.hitpayapp.com/llms-full.txt',
  openapi: 'https://docs.hitpayapp.com/openapi.json',
  mcp: 'https://docs.hitpayapp.com/apis/guide/mcp-server.md',
  vercel: 'https://vercel-connect.hitpay.dev/llms.txt',
  stripeOneTime: 'https://docs.hitpayapp.com/connections/stripe/one-time-payments.md',
  stripeAutoCharge: 'https://docs.hitpayapp.com/connections/stripe/auto-charge.md',
  stripeOutOfBand: 'https://docs.hitpayapp.com/connections/stripe/out-of-band.md',
});
export const hitpayStripe = Object.freeze({
  flows: Object.freeze(['one-time', 'auto-charge', 'out-of-band']),
  serverSecrets: Object.freeze(['STRIPE_SECRET_KEY', 'HITPAY_API_KEY', 'HITPAY_SALT']),
  publishableKeys: Object.freeze(['NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY']),
  envName: 'NEXT_PUBLIC_HITPAY_ENV',
  stripeJsBeta: 'custom_payment_methods_beta_1',
  paymentIntentStaysIncomplete: true,
  icons: 'https://docs.hitpayapp.com/files/payment_icons.zip',
});
export const hitpayEnvironments = Object.freeze({
  sandbox: Object.freeze({ api: 'https://api.sandbox.hit-pay.com', webhookSource: '54.179.156.147', liveMoney: false }),
  live: Object.freeze({ api: 'https://api.hit-pay.com', webhookSource: '3.1.13.32', liveMoney: true }),
});
export const hitpayDeveloperTools = Object.freeze({
  defaultEnv: 'sandbox', apiKeyEnv: 'HITPAY_API_KEY', apiKeySaltEnv: 'HITPAY_SALT', envName: 'HITPAY_ENV',
});
export const hitpayMcp = Object.freeze({
  url: 'https://mcp.hit-pay.com/', transport: 'http', authentication: 'oauth', accounts: 'live',
  can: Object.freeze([...allowed.mcp]), cannot: Object.freeze([...denied.mcp]),
});
export const hitpayVercel = Object.freeze({
  tokenEnv: 'HITPAY_ACCESS_TOKEN', baseEnv: 'HITPAY_API_BASE', modeEnv: 'HITPAY_API_MODE', mode: 'live',
  scopes: Object.freeze(['business:read', 'payments:read', 'payments:create']),
  cannot: Object.freeze([...denied.vercel]), liveMoney: true,
});
export const hitpayWebMcp = Object.freeze({
  experimental: true, discoverAtRuntime: true, storeSubmitsPayment: false,
  consequentialTools: Object.freeze(['submit_payment']), untrustedMerchantContent: true,
});
export const paymentRedirectProvesPayment = false;

function reject(code) { throw Object.assign(new Error(code), { code }); }
function own(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject('INVALID_INPUT');
  return value;
}
function text(value, max, code) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value;
}
function httpsUrl(value, max) {
  text(value, max, 'INVALID_URL');
  let url;
  try { url = new URL(value); } catch { reject('INVALID_URL'); }
  if (url.protocol !== 'https:' || url.username || url.password) reject('INVALID_URL');
  return value;
}
function cents(value) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}
function decimalAmount(value) {
  if (typeof value !== 'string' || !amountText.test(value)) reject('INVALID_AMOUNT');
  const scaled = cents(value);
  if (scaled < 30n || scaled > 99999999999n) reject('INVALID_AMOUNT');
  return value;
}
function flag(value) {
  if (typeof value !== 'boolean') reject('INVALID_INPUT');
  return value ? 'true' : 'false';
}
function environment(credential, env) {
  const name = env ?? (credential === 'bearer' ? 'live' : 'sandbox');
  if (!Object.hasOwn(hitpayEnvironments, name)) reject('INVALID_ENVIRONMENT');
  if (credential === 'bearer' && name !== 'live') reject('LIVE_ONLY');
  return [name, hitpayEnvironments[name]];
}

export function admitHitpayOperation(surface, operation, options = {}) {
  if (surface === 'webmcp') {
    const submits = operation === 'submit_payment' || options.submitsPayment === true;
    if (options.store === true && submits) reject('STORE_DOES_NOT_SUBMIT');
    if (operation === 'submit_payment') {
      if (options.confirmed !== true) reject('CONFIRMATION_REQUIRED');
      return { surface, operation, consequential: true };
    }
    if (typeof operation !== 'string' || !/^[a-z0-9_]{1,64}$/.test(operation)) reject('UNKNOWN_OPERATION');
    return { surface, operation, discovered: true };
  }
  if (!Object.hasOwn(allowed, surface)) reject('UNKNOWN_SURFACE');
  if (denied[surface].includes(operation)) reject('EXCLUDED_OPERATION');
  if (!allowed[surface].includes(operation)) reject('UNKNOWN_OPERATION');
  return { surface, operation };
}

function paymentFields(input, envName) {
  const body = {};
  if (Object.hasOwn(input, 'amount')) body.amount = decimalAmount(input.amount);
  text(input.currency, 3, 'INVALID_CURRENCY');
  if (!/^[A-Z]{3}$/.test(input.currency)) reject('INVALID_CURRENCY');
  body.currency = input.currency;
  if (Object.hasOwn(input, 'payment_methods')) {
    if (!Array.isArray(input.payment_methods) || input.payment_methods.length < 1 || input.payment_methods.length > 20) reject('INVALID_METHOD');
    const selected = [];
    for (const method of input.payment_methods) {
      if (!methods.has(method) || selected.includes(method)) reject('INVALID_METHOD');
      if (envName === 'sandbox' && !sandboxMethods.has(method)) reject('SANDBOX_METHOD');
      selected.push(method);
    }
    body.payment_methods = selected;
  }
  if (input.generate_qr === true) {
    if (!body.payment_methods?.every(method => qrMethods.has(method))) reject('QR_METHOD');
    body.generate_qr = true;
  } else if (Object.hasOwn(input, 'generate_qr') && input.generate_qr !== false) reject('INVALID_INPUT');
  if (body.payment_methods?.includes('wifi_card_reader')) text(input.wifi_terminal_id, 128, 'INVALID_TERMINAL');
  else if (Object.hasOwn(input, 'wifi_terminal_id')) reject('INVALID_TERMINAL');
  for (const key of ['email']) if (Object.hasOwn(input, key)) {
    text(input.email, 254, 'INVALID_EMAIL');
    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(input.email)) reject('INVALID_EMAIL');
    body.email = input.email;
  }
  if (Object.hasOwn(input, 'name')) body.name = text(input.name, 255, 'INVALID_INPUT');
  if (Object.hasOwn(input, 'phone')) {
    if (!/^\+[1-9]\d{1,14}$/.test(input.phone)) reject('INVALID_PHONE');
    body.phone = input.phone;
  }
  for (const key of ['staff_id', 'location_id', 'business_location_id']) {
    if (!Object.hasOwn(input, key)) continue;
    if (typeof input[key] !== 'string' || !uuid.test(input[key])) reject('INVALID_INPUT');
    body[key] = input[key];
  }
  if (Object.hasOwn(input, 'wifi_terminal_id')) body.wifi_terminal_id = input.wifi_terminal_id;
  for (const key of ['purpose', 'reference_number']) if (Object.hasOwn(input, key)) body[key] = text(input[key], 255, 'INVALID_INPUT');
  for (const key of ['redirect_url', 'webhook']) if (Object.hasOwn(input, key)) body[key] = httpsUrl(input[key], 1028);
  for (const key of ['allow_repeated_payments', 'send_email', 'send_sms']) if (Object.hasOwn(input, key)) body[key] = flag(input[key], key);
  if (Object.hasOwn(input, 'expiry_date')) {
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(input.expiry_date)) reject('INVALID_INPUT');
    const [, month, day, hour, minute, second] = input.expiry_date.match(/-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
    if ([month, day].some((part, index) => Number(part) < 1 || Number(part) > [12, 31][index]) || hour > '23' || minute > '59' || second > '59') reject('INVALID_INPUT');
    body.expiry_date = input.expiry_date;
  }
  if (Object.hasOwn(input, 'expires_after')) {
    if (!/^\d{1,4} (mins|minutes|hours|days)$/.test(input.expires_after)) reject('INVALID_INPUT');
    body.expires_after = input.expires_after;
  }
  if (Object.hasOwn(input, 'address')) body.address = address(input.address);
  if (Object.hasOwn(input, 'metadata')) body.metadata = metadata(input.metadata);
  return body;
}

function address(value) {
  own(value);
  const result = {};
  for (const key of Object.keys(value)) if (!addressOrder.includes(key)) reject('INVALID_ADDRESS');
  for (const key of ['line1', 'city', 'state', 'country', 'postal_code']) result[key] = text(value[key], 255, 'INVALID_ADDRESS');
  if (!/^[A-Z]{2}$/.test(result.country)) reject('INVALID_ADDRESS');
  if (Object.hasOwn(value, 'line2')) result.line2 = text(value.line2, 255, 'INVALID_ADDRESS');
  return Object.fromEntries(addressOrder.filter(key => Object.hasOwn(result, key)).map(key => [key, result[key]]));
}

function metadata(value) {
  own(value);
  const keys = Object.keys(value).sort();
  if (keys.length < 1 || keys.length > 50) reject('INVALID_METADATA');
  for (const key of keys) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(key)) reject('INVALID_METADATA');
    text(value[key], 500, 'INVALID_METADATA');
  }
  return Object.fromEntries(keys.map(key => [key, value[key]]));
}

function jsonBody(fields) {
  const parts = fieldOrder.filter(key => Object.hasOwn(fields, key)).map(key => {
    const value = fields[key];
    return JSON.stringify(key) + ':' + (key === 'amount' ? value : JSON.stringify(value));
  });
  return '{' + parts.join(',') + '}';
}

function formBody(fields) {
  const params = new URLSearchParams();
  for (const key of fieldOrder) {
    if (!Object.hasOwn(fields, key)) continue;
    const value = fields[key];
    if (key === 'payment_methods') value.forEach((method, index) => params.append('payment_methods[' + index + ']', method));
    else if (key === 'address' || key === 'metadata') {
      for (const [child, textValue] of Object.entries(value)) params.append(key + '[' + child + ']', textValue);
    } else if (key === 'generate_qr') params.append(key, 'true');
    else params.append(key, value);
  }
  return params.toString();
}

function headersFor(credential, encoding, method) {
  const headers = {};
  if (method !== 'GET') headers['Content-Type'] = encoding === 'form' ? 'application/x-www-form-urlencoded' : 'application/json';
  if (credential === 'api-key') headers['X-BUSINESS-API-KEY'] = { env: 'HITPAY_API_KEY' };
  else headers.Authorization = { env: 'HITPAY_ACCESS_TOKEN', scheme: 'Bearer' };
  return headers;
}

export function buildHitpayPaymentRequest(input) {
  const source = own(input);
  for (const key of Object.keys(source)) if (!inputKeys.has(key)) reject('INVALID_INPUT');
  if (source.credential !== 'api-key' && source.credential !== 'bearer') reject('INVALID_CREDENTIAL');
  admitHitpayOperation(source.credential === 'bearer' ? 'vercel' : 'api-key', 'payment-request');
  const encoding = source.encoding ?? (source.credential === 'bearer' ? 'form' : 'json');
  if (encoding !== 'json' && encoding !== 'form') reject('INVALID_INPUT');
  const [env, profile] = environment(source.credential, source.env);
  const fields = paymentFields(source, env);
  const body = encoding === 'form' ? formBody(fields) : jsonBody(fields);
  if (body.length > 65536) reject('INVALID_INPUT');
  return {
    env, liveMoney: profile.liveMoney, method: 'POST', url: profile.api + '/v1/payment-requests',
    headers: headersFor(source.credential, encoding, 'POST'), body, redirectIsPaymentProof: paymentRedirectProvesPayment,
  };
}

export function buildHitpayPaymentStatusRequest({ id, credential, env }) {
  if (typeof id !== 'string' || !uuid.test(id)) reject('INVALID_PAYMENT');
  if (credential !== 'api-key' && credential !== 'bearer') reject('INVALID_CREDENTIAL');
  admitHitpayOperation(credential === 'bearer' ? 'vercel' : 'api-key', 'payment-status');
  const [name, profile] = environment(credential, env);
  return {
    env: name, liveMoney: profile.liveMoney, method: 'GET', url: profile.api + '/v1/payment-requests/' + id,
    headers: headersFor(credential, 'json', 'GET'), redirectIsPaymentProof: paymentRedirectProvesPayment,
  };
}

export function projectHitpayPaymentRequest(payload) {
  own(payload);
  if (typeof payload.id !== 'string' || !uuid.test(payload.id) || !statuses.has(payload.status)) reject('INVALID_PAYMENT');
  if (payload.amount !== undefined && payload.amount !== null && typeof payload.amount !== 'string') reject('INVALID_PAYMENT');
  const amount = payload.amount === undefined || payload.amount === null ? null : decimalAmount(payload.amount);
  if (typeof payload.currency !== 'string' || !/^[A-Za-z]{3}$/.test(payload.currency)) reject('INVALID_PAYMENT');
  const url = httpsUrl(payload.url, 2048);
  const projected = { id: payload.id, status: payload.status, amount, currency: payload.currency.toUpperCase(), url };
  if (Object.hasOwn(payload, 'reference_number') && payload.reference_number !== null) {
    projected.referenceNumber = text(payload.reference_number, 255, 'INVALID_PAYMENT');
  }
  return projected;
}

function hex(bytes) {
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function parseHex(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < 32; index += 1) bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}
function sameBytes(left, right) {
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}
async function hmacHex(secret, bytes) {
  if (!globalThis.crypto?.subtle) reject('HMAC_UNAVAILABLE');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes)));
}

export async function verifyHitpaySignature({ body, signature, endpointSalt }) {
  if (!(body instanceof Uint8Array) || body.length > 1048576) reject('RAW_BODY');
  if (typeof endpointSalt !== 'string' || endpointSalt.length < 8 || endpointSalt.length > 512) reject('SALT');
  const provided = parseHex(signature);
  const expected = provided && parseHex(await hmacHex(endpointSalt, body));
  const ok = Boolean(expected && sameBytes(expected, provided));
  return ok ? { ok, saltKind: 'webhook-endpoint' } : { ok: false, reason: 'SIGNATURE', saltKind: 'webhook-endpoint' };
}

export async function verifyHitpayParameterHmac(params, apiKeySalt) {
  own(params);
  if (typeof apiKeySalt !== 'string' || apiKeySalt.length < 8 || apiKeySalt.length > 512) reject('SALT');
  const provided = parseHex(params.hmac);
  const keys = Object.keys(params).filter(key => key !== 'hmac').sort();
  if (!provided || keys.length < 1) return { ok: false, reason: 'SIGNATURE', saltKind: 'api-key' };
  let source = '';
  for (const key of keys) {
    if (!/^[A-Za-z0-9_]{1,64}$/.test(key) || typeof params[key] !== 'string') reject('INVALID_PARAMETERS');
    source += key + params[key];
  }
  const expected = parseHex(await hmacHex(apiKeySalt, new TextEncoder().encode(source)));
  const ok = sameBytes(expected, provided);
  return ok ? { ok, saltKind: 'api-key' } : { ok: false, reason: 'SIGNATURE', saltKind: 'api-key' };
}

function header(headers, name) {
  own(headers);
  const found = Object.keys(headers).find(key => key.toLowerCase() === name);
  return found ? headers[found] : undefined;
}

export async function readHitpayWebhook({ body, signature, endpointSalt, headers }) {
  const verdict = await verifyHitpaySignature({ body, signature, endpointSalt });
  if (!verdict.ok) return verdict;
  const eventType = header(headers, 'hitpay-event-type');
  const eventObject = header(headers, 'hitpay-event-object');
  if (!eventTypes.has(eventType) || !eventObjects.has(eventObject)) reject('INVALID_EVENT');
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(body)); } catch { reject('INVALID_EVENT'); }
  own(payload);
  return { ok: true, eventType, eventObject, payload, saltKind: 'webhook-endpoint' };
}

function amountFromCents(cents) {
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents)) reject('INVALID_AMOUNT');
  const scaled = BigInt(cents);
  if (scaled < 30n || scaled > 99999999999n) reject('INVALID_AMOUNT');
  return (scaled / 100n).toString() + '.' + (scaled % 100n).toString().padStart(2, '0');
}
function redirectUrl(value) {
  text(value, 1028, 'INVALID_URL');
  let url;
  try { url = new URL(value); } catch { reject('INVALID_URL'); }
  const loopback = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !loopback) || url.username || url.password) reject('INVALID_URL');
  return value;
}
function referenceText(value) {
  const reference = text(value, 255, 'INVALID_INPUT');
  if (!/^[A-Za-z0-9_]{1,255}$/.test(reference)) reject('INVALID_INPUT');
  return reference;
}

export function defineHitpayStripeMethod(input) {
  own(input);
  for (const key of Object.keys(input)) {
    if (!['id', 'hitpayMethod', 'hitpayRecurringMethod', 'displayName', 'chargeAutomatically'].includes(key)) reject('INVALID_INPUT');
  }
  if (typeof input.id !== 'string' || !/^cpmt_[A-Za-z0-9]{8,64}$/.test(input.id)) reject('INVALID_CPM');
  if (!methods.has(input.hitpayMethod)) reject('INVALID_METHOD');
  const displayName = text(input.displayName, 40, 'INVALID_INPUT');
  if (typeof input.chargeAutomatically !== 'boolean') reject('INVALID_INPUT');
  const recurring = autoChargeMethods[input.hitpayMethod];
  if (input.chargeAutomatically) {
    if (!recurring || input.hitpayRecurringMethod !== recurring) reject('NO_TOKEN');
  } else if (Object.hasOwn(input, 'hitpayRecurringMethod')) reject('INVALID_INPUT');
  return {
    id: input.id, hitpayMethod: input.hitpayMethod, displayName, chargeAutomatically: input.chargeAutomatically,
    ...(input.chargeAutomatically ? { hitpayRecurringMethod: recurring, generate: recurringGenerate[recurring] } : {}),
  };
}

const stripePlanKeys = new Set(['flow', 'method', 'amountCents', 'currency', 'reference', 'webhook', 'redirectUrl', 'email', 'credential', 'env', 'embed']);
export function planHitpayStripeCheckout(input) {
  own(input);
  for (const key of Object.keys(input)) if (!stripePlanKeys.has(key)) reject('INVALID_INPUT');
  if (input.credential !== 'api-key') reject('INVALID_CREDENTIAL');
  if (!['one-time', 'auto-charge', 'out-of-band'].includes(input.flow)) reject('INVALID_FLOW');
  const method = defineHitpayStripeMethod(input.method);
  if (input.flow === 'auto-charge' && !method.chargeAutomatically) reject('NO_TOKEN');
  const amount = amountFromCents(input.amountCents);
  if (typeof input.currency !== 'string' || !/^[A-Za-z]{3}$/.test(input.currency)) reject('INVALID_CURRENCY');
  const currency = input.currency.toUpperCase();
  const reference = referenceText(input.reference);
  const [env, profile] = environment('api-key', input.env);
  const plan = {
    flow: input.flow, env, liveMoney: profile.liveMoney, cpmId: method.id,
    redirectIsPaymentProof: false, paymentIntentStaysIncomplete: true, serverSecrets: hitpayStripe.serverSecrets,
  };
  if (input.embed === true) plan.embedded = { type: 'embedded', subtitle: 'Pay with ' + method.displayName, handleRender: true, handleDestroy: true };
  else if (Object.hasOwn(input, 'embed')) reject('INVALID_INPUT');
  if (input.flow === 'auto-charge') {
    if (Object.hasOwn(input, 'webhook')) reject('INVALID_INPUT');
    admitHitpayOperation('api-key', 'recurring-billing');
    if (env === 'sandbox' && !sandboxRecurring.has(method.hitpayRecurringMethod)) reject('SANDBOX_METHOD');
    const redirect = redirectUrl(input.redirectUrl);
    text(input.email, 254, 'INVALID_EMAIL');
    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(input.email)) reject('INVALID_EMAIL');
    const params = new URLSearchParams();
    params.set('customer_email', input.email);
    params.set('amount', amount);
    params.set('currency', currency);
    params.set('redirect_url', redirect);
    params.set('reference', reference);
    params.set(method.generate, 'true');
    params.append('payment_methods[]', method.hitpayRecurringMethod);
    plan.hitpay = { method: 'POST', url: profile.api + '/v1/recurring-billing', headers: headersFor('api-key', 'form', 'POST'), body: params.toString() };
    plan.chargeWhenStatus = 'active';
    plan.stripe = { collection_method: 'charge_automatically', payment_behavior: 'default_incomplete', customerPresence: 'off_session' };
    return plan;
  }
  if (!Object.hasOwn(input, 'webhook') || Object.hasOwn(input, 'redirectUrl') || Object.hasOwn(input, 'email')) reject('INVALID_INPUT');
  plan.hitpay = buildHitpayPaymentRequest({
    credential: 'api-key', env, amount, currency, payment_methods: [method.hitpayMethod], reference_number: reference, webhook: input.webhook,
    ...(qrMethods.has(method.hitpayMethod) ? { generate_qr: true } : {}),
  });
  plan.stripe = { customerPresence: 'on_session', recordAfter: 'completed', amountCents: input.amountCents, currency: currency.toLowerCase() };
  if (input.flow === 'out-of-band') {
    plan.stripe.subscription = { collection_method: 'send_invoice', days_until_due: 0 };
    plan.stripe.invoice = { operation: 'invoices.pay', paidOutOfBand: true, requiresHitpayStatus: 'completed' };
  }
  return plan;
}

export function buildHitpayRecurringChargeRequest({ id, amountCents, currency, credential, env }) {
  if (credential !== 'api-key') reject('INVALID_CREDENTIAL');
  admitHitpayOperation('api-key', 'recurring-charge');
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) reject('INVALID_PAYMENT');
  const amount = amountFromCents(amountCents);
  if (typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency)) reject('INVALID_CURRENCY');
  const [name, profile] = environment('api-key', env);
  return {
    env: name, liveMoney: profile.liveMoney, method: 'POST', url: profile.api + '/v1/charge/recurring-billing/' + id,
    headers: headersFor('api-key', 'json', 'POST'), body: '{"amount":' + amount + ',"currency":"' + currency.toUpperCase() + '"}',
    requiresRecurringStatus: 'active',
  };
}

export function buildHitpayStripeRecord({ cpmId, amountCents, currency, hitpayPaymentId, presence, hitpayStatus }) {
  if (typeof cpmId !== 'string' || !/^cpmt_[A-Za-z0-9]{8,64}$/.test(cpmId)) reject('INVALID_CPM');
  if (presence !== 'on_session' && presence !== 'off_session') reject('INVALID_INPUT');
  amountFromCents(amountCents);
  if (typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency)) reject('INVALID_CURRENCY');
  const paymentReference = text(hitpayPaymentId, 255, 'INVALID_PAYMENT');
  const confirmed = hitpayStatus === 'completed' || hitpayStatus === 'succeeded';
  const pendingRenewal = hitpayStatus === 'pending' && presence === 'off_session';
  if (!confirmed && !pendingRenewal) reject('UNCONFIRMED_PAYMENT');
  return {
    operation: 'paymentRecords.reportPayment', outcome: confirmed ? 'guaranteed' : 'failed', confirmByWebhook: pendingRenewal,
    customerPresence: presence, amountCents, currency: currency.toLowerCase(), paymentReference, cpmId,
    requiresHostTimestamp: true, paymentIntentStaysIncomplete: true,
  };
}

export function projectHitpayCheckoutPresentation(payload) {
  own(payload);
  const presentation = { redirectIsPaymentProof: false };
  if (Object.hasOwn(payload, 'qr_code_data') && payload.qr_code_data !== null) {
    own(payload.qr_code_data);
    if (Object.hasOwn(payload.qr_code_data, 'qr_code') && payload.qr_code_data.qr_code !== null) {
      presentation.qrCode = text(payload.qr_code_data.qr_code, 4096, 'INVALID_PAYMENT');
    }
  }
  if (Object.hasOwn(payload, 'direct_link') && payload.direct_link !== null) {
    own(payload.direct_link);
    if (payload.direct_link.direct_link_url) presentation.directLinkUrl = httpsUrl(payload.direct_link.direct_link_url, 2048);
    if (payload.direct_link.direct_link_app_url) {
      const app = text(payload.direct_link.direct_link_app_url, 2048, 'INVALID_URL');
      let url;
      try { url = new URL(app); } catch { reject('INVALID_URL'); }
      if (!['https:', 'app:'].includes(url.protocol) || url.username || url.password) reject('INVALID_URL');
      presentation.appLinkUrl = app;
    }
  }
  if (payload.url) presentation.checkoutUrl = httpsUrl(payload.url, 2048);
  if (!presentation.qrCode && !presentation.directLinkUrl && !presentation.appLinkUrl && !presentation.checkoutUrl) reject('INVALID_PAYMENT');
  return presentation;
}

export function hitpayMcpClientConfig() {
  return { mcpServers: { hitpay: { url: hitpayMcp.url } } };
}
