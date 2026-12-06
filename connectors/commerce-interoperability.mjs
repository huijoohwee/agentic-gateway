// Shared offline boundary for version-pinned commerce protocol adapters.
export const COMMERCE_PROTOCOL_RELEASES = Object.freeze({
  ucp: Object.freeze({
    version: '2026-08-25', sourceRevision: 'b4bafbb5f6d8cfe19dc4bee96a75e127533759fd',
    sourceDigest: '0d381bb0f54c16ae26d89862034af582bf3d0c51ebe3e96a302f920eccdb48d9',
  }),
  acp: Object.freeze({
    version: '2026-04-17', sourceRevision: '7fdd78df677a94dce04c770644b0fbbb1401272b',
    sourceDigest: '2a0aa239b4aed50732461d9b7e443ad98d5c2d3431277899433ead07cbd4fc55',
  }),
});

export const COMMERCE_JSON_MAX_BYTES = 128_000;
const encoder = new TextEncoder();

export function commerceFailure(code, message = code) {
  throw Object.assign(new Error(message), { code });
}

export function isPlainCommerceRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function canonicalValue(value, budget, depth = 0, seen = new Set()) {
  budget.nodes += 1;
  if (budget.nodes > 12_000) commerceFailure('COMMERCE_JSON_NODE_LIMIT');
  if (depth > 24) commerceFailure('COMMERCE_JSON_DEPTH');
  if (typeof value === 'string') {
    budget.bytes += encoder.encode(value).byteLength;
    if (budget.bytes > budget.maxBytes) commerceFailure('COMMERCE_JSON_TOO_LARGE');
    return value;
  }
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) commerceFailure('COMMERCE_JSON_UNSAFE_INTEGER');
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 4096) commerceFailure('COMMERCE_JSON_ARRAY_LIMIT');
    if (seen.has(value)) commerceFailure('COMMERCE_JSON_CYCLE');
    seen.add(value);
    const result = value.map(item => canonicalValue(item, budget, depth + 1, seen));
    seen.delete(value);
    return result;
  }
  if (!isPlainCommerceRecord(value) || seen.has(value)) commerceFailure('INVALID_COMMERCE_JSON');
  if (Object.keys(value).length > 512) commerceFailure('COMMERCE_JSON_PROPERTY_LIMIT');
  seen.add(value);
  const result = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    if (key.length > 256) commerceFailure('COMMERCE_JSON_KEY_TOO_LONG');
    budget.bytes += encoder.encode(key).byteLength;
    if (budget.bytes > budget.maxBytes) commerceFailure('COMMERCE_JSON_TOO_LARGE');
    result[key] = canonicalValue(value[key], budget, depth + 1, seen);
  }
  seen.delete(value);
  return result;
}

export function canonicalCommerceJson(value, maxBytes = COMMERCE_JSON_MAX_BYTES) {
  let text;
  try { text = JSON.stringify(canonicalValue(value, { nodes: 0, bytes: 0, maxBytes })); } catch (error) {
    if (error?.code) throw error;
    commerceFailure('INVALID_COMMERCE_JSON');
  }
  if (encoder.encode(text).byteLength > maxBytes) commerceFailure('COMMERCE_JSON_TOO_LARGE');
  return text;
}

export function parseCommerceJson(value, maxBytes = COMMERCE_JSON_MAX_BYTES) {
  let parsed;
  if (typeof value === 'string') {
    if (encoder.encode(value).byteLength > maxBytes) commerceFailure('COMMERCE_JSON_TOO_LARGE');
    try { parsed = JSON.parse(value); } catch { commerceFailure('INVALID_COMMERCE_JSON'); }
  } else parsed = value;
  if (!isPlainCommerceRecord(parsed)) commerceFailure('COMMERCE_JSON_OBJECT_REQUIRED');
  const canonical = canonicalCommerceJson(parsed, maxBytes);
  return JSON.parse(canonical);
}

export function freezeCommerceJson(value) {
  if (Array.isArray(value)) value.forEach(freezeCommerceJson);
  else if (isPlainCommerceRecord(value)) Object.values(value).forEach(freezeCommerceJson);
  return value && typeof value === 'object' ? Object.freeze(value) : value;
}

export async function sha256CommerceText(text) {
  if (!globalThis.crypto?.subtle) commerceFailure('WEB_CRYPTO_REQUIRED');
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function digestCommerceJson(value, maxBytes = COMMERCE_JSON_MAX_BYTES) {
  return sha256CommerceText(canonicalCommerceJson(value, maxBytes));
}

export function requireCommerceHttpsUrl(value, code = 'HTTPS_URL_REQUIRED', { allowSearchHash = false } = {}) {
  if (typeof value !== 'string' || value.length > 2048) commerceFailure(code);
  let url;
  try { url = new URL(value); } catch { commerceFailure(code); }
  if (url.protocol !== 'https:' || url.username || url.password || !allowSearchHash && (url.search || url.hash)) commerceFailure(code);
  return url;
}

export function requireCommerceId(value, field = 'sessionId') {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 || /[\u0000-\u001f\u007f]/u.test(value)) {
    commerceFailure('INVALID_COMMERCE_IDENTIFIER', `${field} must be a bounded non-empty string`);
  }
  return value;
}

export function requireCommerceIdempotencyKey(value, code) {
  if (typeof value !== 'string' || !value.trim() || value.length > 255 || /[\u0000-\u001f\u007f]/u.test(value)) {
    commerceFailure(code, 'Idempotency-Key must be a bounded printable string');
  }
  return value;
}

export async function projectCommerceResponse({
  protocol, version, response, allowedOrigins = [], resourceId: resourceIdOverride,
  nativeStatus: statusOverride, continueUrl: continueUrlOverride,
}) {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length > 8) commerceFailure('COMMERCE_ORIGIN_ALLOWLIST_INVALID');
  const origins = new Set(allowedOrigins.map(origin => {
    if (typeof origin !== 'string' || origin.length > 512) commerceFailure('COMMERCE_ORIGIN_ALLOWLIST_INVALID');
    const url = requireCommerceHttpsUrl(origin, 'COMMERCE_ORIGIN_ALLOWLIST_INVALID');
    if (url.pathname !== '/' || url.search || url.hash) commerceFailure('COMMERCE_ORIGIN_ALLOWLIST_INVALID');
    return url.origin;
  }));
  const sourcePin = Object.hasOwn(COMMERCE_PROTOCOL_RELEASES, protocol) ? COMMERCE_PROTOCOL_RELEASES[protocol] : null;
  if (sourcePin && version !== sourcePin.version) commerceFailure('COMMERCE_PROTOCOL_VERSION_MISMATCH');
  const record = parseCommerceJson(response, 240_000);
  const responseDigest = await digestCommerceJson(record, 240_000);
  const safeString = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value) ? value : null;
  const resourceId = safeString(resourceIdOverride ?? record.id, 256);
  const nativeStatus = safeString(statusOverride ?? record.status, 128);
  const candidateUrl = continueUrlOverride ?? record.continue_url ?? record.continueUrl;
  const hasContinueUrl = continueUrlOverride !== undefined || Object.hasOwn(record, 'continue_url') || Object.hasOwn(record, 'continueUrl');
  let continueUrl = null, handoffEligible = false, loss = null;
  if (hasContinueUrl) {
    try {
      if (typeof candidateUrl !== 'string' || !candidateUrl) commerceFailure('INVALID_HANDOFF_URL');
      const url = requireCommerceHttpsUrl(candidateUrl, 'INVALID_HANDOFF_URL', { allowSearchHash: true });
      if (origins.has(url.origin)) {
        continueUrl = url.href;
        handoffEligible = true;
      } else loss = 'continue_url_origin_not_allowlisted';
    } catch {
      loss = 'continue_url_rejected';
    }
  }
  return Object.freeze({
    authority: false,
    networkDispatched: false,
    paymentOrSettlementAuthority: false,
    protocol,
    protocolVersion: version,
    ...(sourcePin ? { protocolSpecRevision: sourcePin.sourceRevision, protocolSpecDigest: sourcePin.sourceDigest } : {}),
    resourceId,
    nativeStatus,
    responseDigest,
    ...(continueUrl ? { continueUrl } : {}),
    handoff: Object.freeze({ eligible: handoffEligible, humanClickRequired: handoffEligible }),
    ...(loss ? { losses: Object.freeze([loss]) } : {}),
  });
}
