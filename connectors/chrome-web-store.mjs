import { validateManifest } from '../resolver.mjs';

const STORE_ORIGIN = 'https://chromewebstore.google.com', LEGACY_STORE_ORIGIN = 'https://chrome.google.com';
const DEV_CONSOLE_ORIGIN = 'https://chrome.google.com/webstore/devconsole', API_ORIGIN = 'https://chromewebstore.googleapis.com';
const SCOPE_RW = 'https://www.googleapis.com/auth/chromewebstore', SCOPE_RO = SCOPE_RW + '.readonly';
const MAX_PACKAGE_BYTES = 2_147_483_648, MAX_RESPONSE_BYTES = 480_000, MAX_TIMEOUT_MS = 30_000, MIN_ROLLOUT_7DAU = 10_000;

export const chromeWebStore = Object.freeze({
  storeOrigin: STORE_ORIGIN, legacyStoreOrigin: LEGACY_STORE_ORIGIN, devConsoleOrigin: DEV_CONSOLE_ORIGIN,
  apiOrigin: API_ORIGIN, apiVersion: 'v2', v1SunsetDate: '2026-10-15',
  scopes: Object.freeze({ readWrite: SCOPE_RW, readOnly: SCOPE_RO }),
  apiCallCostUsd: 0, consoleRegistrationFeeUsd: 5, maxPackageBytes: MAX_PACKAGE_BYTES,
  maxResponseBytes: MAX_RESPONSE_BYTES, maxTimeoutMs: MAX_TIMEOUT_MS, rolloutMinSevenDayActiveUsers: MIN_ROLLOUT_7DAU,
  supportsCreateItemViaApi: false, supportsVisibilityChangeViaApi: false,
  categories: Object.freeze([
    'Accessibility', 'Blogging', 'Developer Tools', 'Fun', 'News & Weather',
    'Photos', 'Productivity', 'Search Tools', 'Shopping', 'Social & Communication', 'Sports',
  ]),
  itemStates: Object.freeze(['ITEM_STATE_UNSPECIFIED', 'PENDING_REVIEW', 'STAGED', 'PUBLISHED', 'PUBLISHED_TO_TESTERS', 'REJECTED', 'CANCELLED']),
  uploadStates: Object.freeze(['UPLOAD_STATE_UNSPECIFIED', 'SUCCEEDED', 'IN_PROGRESS', 'FAILED', 'NOT_FOUND']),
  publishTypes: Object.freeze(['PUBLISH_TYPE_UNSPECIFIED', 'DEFAULT_PUBLISH', 'STAGED_PUBLISH']),
  highScrutinyPermissions: Object.freeze([
    'cookies', 'webRequest', 'declarativeNetRequestWithHostAccess', 'browsingData', 'history', 'bookmarks', 'topSites',
    'tabs', 'identity', 'debugger', 'proxy', 'management', 'clipboardRead', 'desktopCapture', 'tabCapture', 'userScripts', '<all_urls>',
  ]),
});

const CATEGORY_SET = new Set(chromeWebStore.categories), ITEM_STATE_SET = new Set(chromeWebStore.itemStates);
const UPLOAD_STATE_SET = new Set(chromeWebStore.uploadStates), PUBLISH_TYPE_SET = new Set(chromeWebStore.publishTypes);
const HIGH_SCRUTINY_SET = new Set(chromeWebStore.highScrutinyPermissions);
const BROAD_HOSTS = new Set(['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*']);
const CONSOLE_SECTIONS = new Set(['edit', 'package', 'listing', 'privacy', 'distribution', 'analytics']);
const UTM_KEYS = ['source', 'medium', 'campaign', 'content', 'term'];
const URL_QUERY_KEYS = new Set(['hl', 'authuser', ...UTM_KEYS.map(k => 'utm_' + k)]);
const GENERIC_JUSTIFICATION = /^(?:needed(?:\s+to\s+work|\s+for\s+(?:the\s+)?extension)?|required(?:\s+to\s+work|\s+by\s+extension)?|for\s+(?:the\s+)?extension(?:\s+to\s+work)?|core\s+functionality|n\/a|none|tbd|yes|ok)$/i;

const SHA_PRIMES = [];
for (let n = 2; SHA_PRIMES.length < 64; n++) if (SHA_PRIMES.every(p => n % p !== 0)) SHA_PRIMES.push(n);
const SHA_H = Uint32Array.from(SHA_PRIMES.slice(0, 8), p => Math.floor(((p ** 0.5) % 1) * 4294967296) >>> 0);
const SHA_K = Uint32Array.from(SHA_PRIMES, p => Math.floor((Math.cbrt(p) % 1) * 4294967296) >>> 0);

function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text), bitLen = bytes.length * 8;
  const total = ((bytes.length + 9 + 63) >> 6) << 6, padded = new Uint8Array(total);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 4294967296), false);
  view.setUint32(total - 4, bitLen >>> 0, false);
  const state = Uint32Array.from(SHA_H), w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < total; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let j = 0; j < 64; j++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[j] + w[j]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    for (let j = 0; j < 8; j++) state[j] = (state[j] + [a, b, c, d, e, f, g, h][j]) >>> 0;
  }
  return Array.from(state, n => n.toString(16).padStart(8, '0')).join('');
}

function reject(code, extras) { throw Object.assign(new Error(code), { code, ...extras }); }
function isPlain(v) { return Boolean(v) && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v)); }
function plain(value, allowed, code = 'CWS_INVALID_INPUT') {
  if (!isPlain(value) || (allowed && Object.keys(value).some(key => !allowed.includes(key)))) reject(code);
  return value;
}
function cleanText(value, max, code = 'CWS_INVALID_INPUT') {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value;
}
function itemIdOf(value, code = 'CWS_INVALID_ITEM_ID') {
  if (typeof value !== 'string' || !/^[a-p]{32}$/.test(value)) reject(code);
  return value;
}
function publisherIdOf(value, code = 'CWS_INVALID_PUBLISHER_ID') {
  if (value === 'register') reject('CWS_PAID_REGISTRATION_DISALLOWED');
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) reject(code);
  return value;
}
function intRange(value, min, max, code = 'CWS_INVALID_INPUT') {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) reject(code);
  return value;
}
function validateLocale(hl, code = 'CWS_INVALID_INPUT') {
  if (typeof hl !== 'string' || hl.length > 35 || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(hl)) reject(code);
  return hl;
}
function validateAuthuser(value, code = 'CWS_INVALID_INPUT') {
  if (typeof value === 'number') return String(intRange(value, 0, 99, code));
  if (typeof value === 'string' && value.length <= 254 &&
      (/^[0-9]{1,2}$/.test(value) || /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value))) return value;
  reject(code);
}
export function formatChromeWebStoreItemName(publisherId, itemId) {
  return `publishers/${publisherIdOf(publisherId)}/items/${itemIdOf(itemId)}`;
}
export function parseChromeWebStoreItemName(name) {
  const match = typeof name === 'string' ? name.match(/^publishers\/([^/]+)\/items\/([^/]+)$/) : null;
  if (!match) reject('CWS_INVALID_INPUT');
  const publisherId = publisherIdOf(match[1]), itemId = itemIdOf(match[2]);
  return Object.freeze({ name: `publishers/${publisherId}/items/${itemId}`, publisherId, itemId });
}

export function buildChromeWebStoreDetailUrl(input) {
  const source = plain(input, ['itemId', 'slug', 'hl', 'utm', 'authuser']);
  const itemId = itemIdOf(source.itemId);
  let path = '/detail/';
  if (source.slug !== undefined && source.slug !== null) {
    if (typeof source.slug !== 'string' || source.slug.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(source.slug)) reject('CWS_INVALID_URL');
    path += source.slug + '/';
  }
  const url = new URL(path + itemId, STORE_ORIGIN);
  if (source.hl !== undefined) url.searchParams.set('hl', validateLocale(source.hl));
  if (source.utm !== undefined) {
    const utm = plain(source.utm, UTM_KEYS);
    for (const key of UTM_KEYS) if (utm[key] !== undefined) url.searchParams.set('utm_' + key, cleanText(utm[key], 120));
  }
  if (source.authuser !== undefined) url.searchParams.set('authuser', validateAuthuser(source.authuser));
  return url.toString();
}

export function parseChromeWebStoreUrl(url) {
  cleanText(url, 2048, 'CWS_INVALID_URL');
  let parsed;
  try { parsed = new URL(url); } catch { reject('CWS_INVALID_URL'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.hash) reject('CWS_INVALID_URL');
  const isLegacyHost = parsed.hostname === 'chrome.google.com';
  if (!isLegacyHost && parsed.hostname !== 'chromewebstore.google.com') reject('CWS_INVALID_URL');
  const trimmed = parsed.pathname.endsWith('/') && parsed.pathname.length > 1 ? parsed.pathname.slice(0, -1) : parsed.pathname;
  if (trimmed.includes('//')) reject('CWS_INVALID_URL');
  const parts = trimmed.slice(1).split('/');
  const detailParts = isLegacyHost
    ? (parts[0] === 'webstore' && parts[1] === 'detail' ? parts.slice(2) : null)
    : (parts[0] === 'detail' ? parts.slice(1) : null);
  if (!detailParts || (detailParts.length !== 1 && detailParts.length !== 2)) reject('CWS_INVALID_URL');
  const slug = detailParts.length === 2 ? detailParts[0] : null;
  if (slug !== null && (slug.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) reject('CWS_INVALID_URL');
  const itemId = itemIdOf(detailParts.at(-1));
  const seen = new Set(), query = {}, utm = {};
  for (const [key, value] of parsed.searchParams) {
    if (!URL_QUERY_KEYS.has(key) || seen.has(key)) reject('CWS_INVALID_URL');
    seen.add(key);
    if (key === 'hl') query.hl = validateLocale(value, 'CWS_INVALID_URL');
    else if (key === 'authuser') query.authuser = validateAuthuser(value, 'CWS_INVALID_URL');
    else { query[key] = cleanText(value, 120, 'CWS_INVALID_URL'); utm[key.slice(4)] = value; }
  }
  const canonicalUrl = buildChromeWebStoreDetailUrl({
    itemId, ...(slug ? { slug } : {}), ...(query.hl !== undefined ? { hl: query.hl } : {}),
    ...(Object.keys(utm).length ? { utm } : {}), ...(query.authuser !== undefined ? { authuser: query.authuser } : {}),
  });
  return Object.freeze({ itemId, slug, canonicalUrl, isLegacyHost, query: Object.freeze(query) });
}

export function buildChromeWebStoreConsoleUrl(input = {}) {
  const source = plain(input, ['publisherId', 'itemId', 'section']);
  if (source.section === 'register' || source.publisherId === 'register') reject('CWS_PAID_REGISTRATION_DISALLOWED');
  if (source.publisherId === undefined) {
    if (source.itemId !== undefined || source.section !== undefined) reject('CWS_INVALID_INPUT');
    return DEV_CONSOLE_ORIGIN;
  }
  const publisherId = publisherIdOf(source.publisherId);
  if (source.itemId === undefined) {
    if (source.section !== undefined) reject('CWS_INVALID_INPUT');
    return `${DEV_CONSOLE_ORIGIN}/${publisherId}`;
  }
  const itemId = itemIdOf(source.itemId);
  if (source.section === undefined || source.section === 'edit') return `${DEV_CONSOLE_ORIGIN}/${publisherId}/${itemId}/edit`;
  if (!CONSOLE_SECTIONS.has(source.section)) reject('CWS_INVALID_INPUT');
  return `${DEV_CONSOLE_ORIGIN}/${publisherId}/${itemId}/edit/${source.section}`;
}
export function validateChromeWebStoreListing(listing) {
  plain(listing, ['name', 'manifestName', 'shortDescription', 'detailedDescription', 'category', 'singlePurpose',
    'storeIcon', 'screenshots', 'smallPromoTile', 'marqueePromoTile', 'requestedPermissions', 'hostPermissions',
    'permissionJustifications', 'privacyPolicyUrl', 'dataCollected', 'usesStorageSync', 'limitedUseCertified'], 'CWS_INVALID_LISTING');
  const errors = [], warnings = [];
  const checkLen = (field, value, max, allowNl = false) => {
    const ctrl = allowNl ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/;
    const ok = typeof value === 'string' && Boolean(value.trim()) && value.length <= max && !ctrl.test(value);
    if (!ok) errors.push(`${field}: must be 1..${max} non-empty characters`);
    return ok;
  };
  if (checkLen('name', listing.name, 75) && listing.manifestName !== undefined && listing.name !== listing.manifestName) {
    errors.push('name: must match manifestName');
  }
  checkLen('shortDescription', listing.shortDescription, 132);
  if (checkLen('detailedDescription', listing.detailedDescription, 16_000, true) &&
      /\b(?:manifest_version|service_worker|declarativeNetRequest|content_scripts)\b/.test(listing.detailedDescription)) {
    warnings.push('detailedDescription: prefer user-benefit copy over manifest implementation identifiers');
  }
  if (!CATEGORY_SET.has(listing.category)) errors.push('category: must be one of the 11 Chrome Web Store categories');
  checkLen('singlePurpose', listing.singlePurpose, 1_000, true);
  const icon = listing.storeIcon, rasterOk = s => s.format === undefined || ['png', 'jpeg', 'jpg'].includes(String(s.format).toLowerCase());
  if (!isPlain(icon) || icon.width !== 128 || icon.height !== 128 || String(icon.format).toLowerCase() !== 'png') {
    errors.push('storeIcon: must be a 128x128 png');
  }
  if (!Array.isArray(listing.screenshots) || listing.screenshots.length < 1 || listing.screenshots.length > 5 ||
      listing.screenshots.some(s => !isPlain(s) || !rasterOk(s) ||
        !((s.width === 1280 && s.height === 800) || (s.width === 640 && s.height === 400)))) {
    errors.push('screenshots: must provide 1..5 screenshots at 1280x800 or 640x400');
  }
  for (const [f, t, w, h] of [['smallPromoTile', listing.smallPromoTile, 440, 280], ['marqueePromoTile', listing.marqueePromoTile, 1400, 560]]) {
    if (t !== undefined && (!isPlain(t) || t.width !== w || t.height !== h || !rasterOk(t))) errors.push(`${f}: must be ${w}x${h} png or jpeg`);
  }
  const perms = Array.isArray(listing.requestedPermissions) ? listing.requestedPermissions : [];
  const hosts = Array.isArray(listing.hostPermissions) ? listing.hostPermissions : [];
  if (listing.requestedPermissions !== undefined && (!Array.isArray(listing.requestedPermissions) || perms.some(p => typeof p !== 'string' || !p))) {
    errors.push('requestedPermissions: must be an array of non-empty permission strings');
  }
  if (listing.hostPermissions !== undefined && (!Array.isArray(listing.hostPermissions) || hosts.some(h => typeof h !== 'string' || !h))) {
    errors.push('hostPermissions: must be an array of non-empty host match patterns');
  }
  const justifications = isPlain(listing.permissionJustifications) ? listing.permissionJustifications : {};
  if (listing.permissionJustifications !== undefined && !isPlain(listing.permissionJustifications)) errors.push('permissionJustifications: must be a plain object');
  const allRequested = [...new Set([...perms, ...hosts])];
  for (const perm of allRequested) {
    const reason = justifications[perm];
    if (typeof reason !== 'string' || reason.trim().length < 12 || GENERIC_JUSTIFICATION.test(reason.trim())) {
      errors.push(`permissionJustifications: feature-specific justification required for ${perm}`);
    }
    if (BROAD_HOSTS.has(perm)) warnings.push(`permissions: broad host pattern ${perm} triggers manual review scrutiny; prefer activeTab or narrow origins`);
  }
  const dataCollected = Array.isArray(listing.dataCollected) ? listing.dataCollected : [];
  if (listing.dataCollected !== undefined && (!Array.isArray(listing.dataCollected) || dataCollected.some(d => typeof d !== 'string' || !d.trim()))) {
    errors.push('dataCollected: must be an array of non-empty disclosure strings');
  }
  const handlesUserData = allRequested.some(p => HIGH_SCRUTINY_SET.has(p) || BROAD_HOSTS.has(p)) ||
    hosts.length > 0 || dataCollected.length > 0 || listing.usesStorageSync === true;
  if (listing.usesStorageSync === true && dataCollected.length === 0) {
    warnings.push('usesStorageSync: chrome.storage.sync transmits data off-device to Google servers; ensure Data Use disclosures reflect sync');
  }
  if (handlesUserData || listing.privacyPolicyUrl !== undefined) {
    let validPolicy = false;
    if (typeof listing.privacyPolicyUrl === 'string' && listing.privacyPolicyUrl.length <= 2048) {
      try {
        const u = new URL(listing.privacyPolicyUrl);
        validPolicy = u.protocol === 'https:' && !u.username && !u.password && Boolean(u.hostname);
      } catch { validPolicy = false; }
    }
    if (!validPolicy) errors.push('privacyPolicyUrl: must be a valid https:// URL when handling user data or high-scrutiny permissions');
  }
  if (listing.limitedUseCertified !== undefined && typeof listing.limitedUseCertified !== 'boolean') errors.push('limitedUseCertified: must be a boolean');
  else if (handlesUserData && listing.limitedUseCertified !== true) errors.push('limitedUseCertified: must be true when handling user data or high-scrutiny permissions');
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), warnings: Object.freeze(warnings) });
}

function itemTarget(input, allowed) {
  const source = plain(input, allowed);
  const publisherId = publisherIdOf(source.publisherId), itemId = itemIdOf(source.itemId);
  return { source, publisherId, itemId, name: `publishers/${publisherId}/items/${itemId}` };
}
function builtRequest(operation, mutating, method, url, requiredScope, headers, body, bodyByteLength, { publisherId, itemId, name }) {
  return Object.freeze({
    operation, mutating, costUsd: 0, publisherId, itemId, name, method, url, requiredScope,
    headers: Object.freeze(headers), body, bodyByteLength,
  });
}
function verifyProjectedIdentity(payload, expected) {
  if (typeof payload.name !== 'string') reject('CWS_INVALID_RESPONSE');
  let parsed;
  try { parsed = parseChromeWebStoreItemName(payload.name); } catch { reject('CWS_INVALID_RESPONSE'); }
  if (payload.itemId !== parsed.itemId) reject('CWS_INVALID_RESPONSE');
  if (expected) {
    plain(expected, ['publisherId', 'itemId']);
    if ((expected.publisherId !== undefined && parsed.publisherId !== expected.publisherId) ||
        (expected.itemId !== undefined && parsed.itemId !== expected.itemId)) reject('CWS_INVALID_RESPONSE');
  }
  return parsed;
}

export function buildChromeWebStoreUploadRequest(input) {
  const target = itemTarget(input, ['publisherId', 'itemId', 'body', 'format', 'uploadType']);
  if ((target.source.uploadType ?? 'media') !== 'media') reject('CWS_INVALID_INPUT');
  const format = target.source.format ?? 'zip', body = target.source.body;
  if ((format !== 'zip' && format !== 'crx') || !(body instanceof Uint8Array) ||
      body.byteLength < 4 || body.byteLength > MAX_PACKAGE_BYTES) reject('CWS_INVALID_PACKAGE');
  const magicOk = format === 'zip'
    ? (body[0] === 0x50 && body[1] === 0x4b && body[2] === 0x03 && body[3] === 0x04)
    : (body[0] === 0x43 && body[1] === 0x72 && body[2] === 0x32 && body[3] === 0x34);
  if (!magicOk) reject('CWS_INVALID_PACKAGE');
  const contentType = format === 'zip' ? 'application/zip' : 'application/x-chrome-extension';
  return builtRequest(
    'upload', true, 'POST', `${API_ORIGIN}/upload/v2/${target.name}:upload?uploadType=media`, SCOPE_RW,
    { Accept: 'application/json', 'Content-Type': contentType, 'Content-Length': String(body.byteLength) },
    body.slice(), body.byteLength, target
  );
}

export function projectChromeWebStoreUploadResponse(payload, expected) {
  plain(payload, ['name', 'itemId', 'crxVersion', 'uploadState'], 'CWS_INVALID_RESPONSE');
  const { name, publisherId, itemId } = verifyProjectedIdentity(payload, expected);
  if (!UPLOAD_STATE_SET.has(payload.uploadState)) reject('CWS_INVALID_RESPONSE');
  const crxVersion = payload.crxVersion === undefined || payload.crxVersion === null
    ? null : cleanText(payload.crxVersion, 64, 'CWS_INVALID_RESPONSE');
  return Object.freeze({ name, publisherId, itemId, uploadState: payload.uploadState, crxVersion, asyncPending: payload.uploadState === 'IN_PROGRESS' });
}

export function buildChromeWebStoreFetchStatusRequest(input) {
  const target = itemTarget(input, ['publisherId', 'itemId']);
  return builtRequest('fetchStatus', false, 'GET', `${API_ORIGIN}/v2/${target.name}:fetchStatus`, SCOPE_RO,
    { Accept: 'application/json' }, null, 0, target);
}

function projectRevisionStatus(rev) {
  if (rev === undefined || rev === null) return null;
  plain(rev, ['state', 'distributionChannels'], 'CWS_INVALID_RESPONSE');
  if (!ITEM_STATE_SET.has(rev.state) || (rev.distributionChannels !== undefined && !Array.isArray(rev.distributionChannels))) {
    reject('CWS_INVALID_RESPONSE');
  }
  const distributionChannels = (rev.distributionChannels ?? []).map(ch => {
    plain(ch, ['deployPercentage', 'crxVersion'], 'CWS_INVALID_RESPONSE');
    return Object.freeze({
      deployPercentage: intRange(ch.deployPercentage, 0, 100, 'CWS_INVALID_RESPONSE'),
      crxVersion: cleanText(ch.crxVersion, 64, 'CWS_INVALID_RESPONSE'),
    });
  });
  return Object.freeze({ state: rev.state, distributionChannels: Object.freeze(distributionChannels) });
}

export function projectChromeWebStoreStatusResponse(payload, expected) {
  plain(payload, [
    'name', 'itemId', 'publicKey', 'publishedItemRevisionStatus',
    'submittedItemRevisionStatus', 'lastAsyncUploadState', 'takenDown', 'warned',
  ], 'CWS_INVALID_RESPONSE');
  const { name, publisherId, itemId } = verifyProjectedIdentity(payload, expected);
  let publicKey = null;
  if (payload.publicKey !== undefined && payload.publicKey !== null) {
    if (typeof payload.publicKey !== 'string' || !payload.publicKey || !/^[A-Za-z0-9+/]+=*$/.test(payload.publicKey)) reject('CWS_INVALID_RESPONSE');
    publicKey = payload.publicKey;
  }
  let lastAsyncUploadState = null;
  if (payload.lastAsyncUploadState !== undefined && payload.lastAsyncUploadState !== null) {
    if (!UPLOAD_STATE_SET.has(payload.lastAsyncUploadState)) reject('CWS_INVALID_RESPONSE');
    lastAsyncUploadState = payload.lastAsyncUploadState;
  }
  if ((payload.takenDown !== undefined && typeof payload.takenDown !== 'boolean') ||
      (payload.warned !== undefined && typeof payload.warned !== 'boolean')) reject('CWS_INVALID_RESPONSE');
  return Object.freeze({
    name, publisherId, itemId, publicKey,
    publishedItemRevisionStatus: projectRevisionStatus(payload.publishedItemRevisionStatus),
    submittedItemRevisionStatus: projectRevisionStatus(payload.submittedItemRevisionStatus),
    lastAsyncUploadState, takenDown: payload.takenDown ?? false, warned: payload.warned ?? false,
  });
}

export function buildChromeWebStorePublishRequest(input) {
  const target = itemTarget(input, [
    'publisherId', 'itemId', 'publishType', 'deployInfos', 'deployPercentage', 'skipReview', 'blockOnWarnings',
  ]);
  const { source } = target, bodyObj = {};
  if (source.publishType !== undefined) {
    if (!PUBLISH_TYPE_SET.has(source.publishType)) reject('CWS_INVALID_INPUT');
    bodyObj.publishType = source.publishType;
  }
  if (source.deployInfos !== undefined && source.deployPercentage !== undefined) reject('CWS_INVALID_INPUT');
  if (source.deployPercentage !== undefined) {
    bodyObj.deployInfos = [{ deployPercentage: intRange(source.deployPercentage, 0, 100) }];
  } else if (source.deployInfos !== undefined) {
    if (!Array.isArray(source.deployInfos) || source.deployInfos.length < 1 || source.deployInfos.length > 8) reject('CWS_INVALID_INPUT');
    bodyObj.deployInfos = source.deployInfos.map(entry => {
      plain(entry, ['deployPercentage']);
      return { deployPercentage: intRange(entry.deployPercentage, 0, 100) };
    });
  }
  for (const flag of ['skipReview', 'blockOnWarnings']) {
    if (source[flag] !== undefined) {
      if (typeof source[flag] !== 'boolean') reject('CWS_INVALID_INPUT');
      bodyObj[flag] = source[flag];
    }
  }
  const body = JSON.stringify(bodyObj);
  return builtRequest('publish', true, 'POST', `${API_ORIGIN}/v2/${target.name}:publish`, SCOPE_RW,
    { Accept: 'application/json', 'Content-Type': 'application/json' }, body, new TextEncoder().encode(body).byteLength, target);
}

export function projectChromeWebStorePublishResponse(payload, expected) {
  plain(payload, ['name', 'itemId', 'state', 'warningInfo'], 'CWS_INVALID_RESPONSE');
  const { name, publisherId, itemId } = verifyProjectedIdentity(payload, expected);
  if (!ITEM_STATE_SET.has(payload.state)) reject('CWS_INVALID_RESPONSE');
  let warnings = [];
  if (payload.warningInfo !== undefined && payload.warningInfo !== null) {
    plain(payload.warningInfo, ['warnings'], 'CWS_INVALID_RESPONSE');
    if (payload.warningInfo.warnings !== undefined && !Array.isArray(payload.warningInfo.warnings)) reject('CWS_INVALID_RESPONSE');
    warnings = (payload.warningInfo.warnings ?? []).map(w => {
      plain(w, ['reason', 'description'], 'CWS_INVALID_RESPONSE');
      return Object.freeze({
        reason: cleanText(w.reason, 256, 'CWS_INVALID_RESPONSE'),
        description: w.description === undefined ? '' : cleanText(w.description, 4096, 'CWS_INVALID_RESPONSE'),
      });
    });
  }
  return Object.freeze({ name, publisherId, itemId, state: payload.state, warnings: Object.freeze(warnings) });
}

export function buildChromeWebStoreCancelSubmissionRequest(input) {
  const target = itemTarget(input, ['publisherId', 'itemId']);
  return builtRequest('cancelSubmission', true, 'POST', `${API_ORIGIN}/v2/${target.name}:cancelSubmission`, SCOPE_RW,
    { Accept: 'application/json', 'Content-Type': 'application/json' }, '{}', 2, target);
}

export function projectChromeWebStoreCancelSubmissionResponse(payload) {
  plain(payload, [], 'CWS_INVALID_RESPONSE');
  return Object.freeze({});
}

export function buildChromeWebStoreSetDeployPercentageRequest(input) {
  const target = itemTarget(input, [
    'publisherId', 'itemId', 'deployPercentage', 'currentDeployPercentage', 'sevenDayActiveUsers',
  ]);
  const deployPercentage = intRange(target.source.deployPercentage, 0, 100);
  if (target.source.currentDeployPercentage !== undefined &&
      deployPercentage <= intRange(target.source.currentDeployPercentage, 0, 100)) reject('CWS_NON_MONOTONIC_ROLLOUT');
  if (target.source.sevenDayActiveUsers !== undefined &&
      intRange(target.source.sevenDayActiveUsers, 0, Number.MAX_SAFE_INTEGER) <= MIN_ROLLOUT_7DAU) {
    reject('CWS_ROLLOUT_INELIGIBLE_ACTIVE_USERS');
  }
  const body = JSON.stringify({ deployPercentage });
  return builtRequest('setPublishedDeployPercentage', true, 'POST', `${API_ORIGIN}/v2/${target.name}:setPublishedDeployPercentage`,
    SCOPE_RW, { Accept: 'application/json', 'Content-Type': 'application/json' }, body, body.length, target);
}

export function projectChromeWebStoreSetDeployPercentageResponse(payload) {
  plain(payload, [], 'CWS_INVALID_RESPONSE');
  return Object.freeze({});
}

async function readJsonBounded(response) {
  const cancelBody = () => response.body?.cancel().catch(() => {});
  if (!response.ok) { cancelBody(); reject('CWS_HTTP_ERROR', { status: response.status }); }
  const declaredLen = response.headers.get('content-length');
  if (declaredLen !== null && Number(declaredLen) > MAX_RESPONSE_BYTES) { cancelBody(); reject('CWS_RESPONSE_TOO_LARGE'); }
  if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    cancelBody(); reject('CWS_INVALID_RESPONSE');
  }
  const reader = response.body?.getReader();
  if (!reader) reject('CWS_INVALID_RESPONSE');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) { text += decoder.decode(); break; }
      if ((bytes += value.byteLength) > MAX_RESPONSE_BYTES) reject('CWS_RESPONSE_TOO_LARGE');
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    if (error?.code?.startsWith?.('CWS_')) throw error;
    reject('CWS_INVALID_RESPONSE', { cause: error });
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  try { return JSON.parse(text); } catch { reject('CWS_INVALID_RESPONSE'); }
}

export function createChromeWebStoreClient(config) {
  const source = plain(config, ['publisherId', 'allowedItemIds', 'allowMutations', 'reserve', 'fetchImpl', 'now']);
  const publisherId = publisherIdOf(source.publisherId);
  let allowedItems = null;
  if (source.allowedItemIds !== undefined) {
    if (!Array.isArray(source.allowedItemIds) || source.allowedItemIds.length < 1) reject('CWS_INVALID_INPUT');
    allowedItems = new Set(source.allowedItemIds.map(id => itemIdOf(id)));
  }
  const allowMutations = source.allowMutations ?? false;
  const { reserve, fetchImpl = globalThis.fetch, now = Date.now } = source;
  if (typeof allowMutations !== 'boolean' || typeof reserve !== 'function' ||
      typeof fetchImpl !== 'function' || typeof now !== 'function') reject('CWS_INVALID_INPUT');

  async function execute(buildFn, projectFn, rawInput, options = {}) {
    plain(rawInput);
    const callOpts = plain(options, ['signal', 'confirmMutation']);
    if (rawInput.publisherId !== undefined && rawInput.publisherId !== publisherId) reject('CWS_INVALID_PUBLISHER_ID');
    const built = buildFn({ ...rawInput, publisherId });
    if (allowedItems && !allowedItems.has(built.itemId)) reject('CWS_SCOPE_INSUFFICIENT');
    if (built.mutating && (!allowMutations || callOpts.confirmMutation !== true)) reject('CWS_MUTATION_NOT_CONFIRMED');
    callOpts.signal?.throwIfAborted();

    const effect = Object.freeze({
      provider: 'chrome-web-store', publisherId, itemId: built.itemId, operation: built.operation,
      method: built.method, url: built.url, requiredScope: built.requiredScope,
      bodyByteLength: built.bodyByteLength, costUsd: 0,
    });
    const grant = await reserve(effect);
    callOpts.signal?.throwIfAborted();
    if (!isPlain(grant) || grant.effect !== effect || grant.reservedCalls !== 1) reject('CWS_GRANT_INVALID');
    if (grant.freeTier !== true || grant.providerHardCapUsd !== 0 ||
        (Object.hasOwn(grant, 'costUsd') && grant.costUsd !== 0)) reject('CWS_COST_UNPROVEN');
    const remainingMs = grant.expiresAt - now();
    if (!Number.isSafeInteger(grant.expiresAt) || !(remainingMs > 0)) reject('CWS_GRANT_INVALID');
    if (typeof grant.bearerToken !== 'string' || !grant.bearerToken ||
        !/^[A-Za-z0-9._~+/-]+=*$/.test(grant.bearerToken) || grant.bearerToken.trim() !== grant.bearerToken) reject('CWS_GRANT_INVALID');
    const scopes = Array.isArray(grant.scopes) ? grant.scopes : null;
    if (!scopes || scopes.some(s => typeof s !== 'string') ||
        !(scopes.includes(SCOPE_RW) || (built.requiredScope === SCOPE_RO && scopes.includes(SCOPE_RO)))) {
      reject('CWS_SCOPE_INSUFFICIENT');
    }
    const deadline = AbortSignal.timeout(Math.min(remainingMs, MAX_TIMEOUT_MS));
    let response;
    try {
      response = await fetchImpl(built.url, {
        method: built.method, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: callOpts.signal ? AbortSignal.any([callOpts.signal, deadline]) : deadline,
        headers: { ...built.headers, Authorization: 'Bearer ' + grant.bearerToken },
        ...(built.body !== null ? { body: built.body } : {}),
      });
    } catch (error) {
      if (callOpts.signal?.aborted) throw error;
      reject('CWS_TRANSPORT_FAILED', { cause: error });
    }
    return projectFn(await readJsonBounded(response), { publisherId, itemId: built.itemId });
  }

  return Object.freeze({
    fetchStatus: (input, options) => execute(buildChromeWebStoreFetchStatusRequest, projectChromeWebStoreStatusResponse, input, options),
    upload: (input, options) => execute(buildChromeWebStoreUploadRequest, projectChromeWebStoreUploadResponse, input, options),
    publish: (input, options) => execute(buildChromeWebStorePublishRequest, projectChromeWebStorePublishResponse, input, options),
    cancelSubmission: (input, options) => execute(buildChromeWebStoreCancelSubmissionRequest, projectChromeWebStoreCancelSubmissionResponse, input, options),
    setPublishedDeployPercentage: (input, options) => execute(buildChromeWebStoreSetDeployPercentageRequest, projectChromeWebStoreSetDeployPercentageResponse, input, options),
  });
}

const DEFAULT_REVISION = sha256Hex('agentic-gateway:extension/chrome-web-store:v1').slice(0, 40);
const BASE_SCHEMA = Object.freeze({
  id: 'extension/chrome-web-store', major: 1, owner: 'agentic-gateway', operation: 'release',
  input: 'Chrome Web Store item identity, listing metadata, or MV3 package bytes',
  output: 'canonical store URL, review readiness report, API v2 request, or projected item status',
  mode: 'request', fidelity: 'api-v2-json', locality: 'device',
  features: ['store-url', 'listing-readiness', 'api-v2-upload', 'api-v2-status', 'api-v2-publish', 'staged-rollout'],
  losses: [
    'API v2 cannot create items or mutate visibility',
    'initial item setup and privacy disclosures stay in Developer Console',
    'connector holds no OAuth credentials or private keys',
    'setPublishedDeployPercentage is strictly increasing and requires over 10000 7-day active users',
  ],
  routes: ['offline', 'api'],
  requirements: { offline: ['cws-v2-contract'], api: ['cws-oauth-reservation', 'zero-cost-cap'] },
});
const SCHEMA_DIGEST = sha256Hex(JSON.stringify(BASE_SCHEMA));

export function createChromeWebStoreManifest(options = {}) {
  const { revision = DEFAULT_REVISION } = plain(options, ['revision']);
  if (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision)) reject('CWS_INVALID_INPUT');
  return validateManifest({ ...BASE_SCHEMA, schemaDigest: SCHEMA_DIGEST, revision });
}

export const chromeWebStoreManifest = createChromeWebStoreManifest();

const OFFLINE_ACTIONS = {
  detailUrl: r => buildChromeWebStoreDetailUrl(r.input), parseUrl: r => parseChromeWebStoreUrl(r.input),
  consoleUrl: r => buildChromeWebStoreConsoleUrl(r.input), validateListing: r => validateChromeWebStoreListing(r.input),
  buildUpload: r => buildChromeWebStoreUploadRequest(r.input), projectUpload: r => projectChromeWebStoreUploadResponse(r.input, r.expected),
  buildFetchStatus: r => buildChromeWebStoreFetchStatusRequest(r.input), projectStatus: r => projectChromeWebStoreStatusResponse(r.input, r.expected),
  buildPublish: r => buildChromeWebStorePublishRequest(r.input), projectPublish: r => projectChromeWebStorePublishResponse(r.input, r.expected),
  buildCancelSubmission: r => buildChromeWebStoreCancelSubmissionRequest(r.input),
  projectCancelSubmission: r => projectChromeWebStoreCancelSubmissionResponse(r.input),
  buildSetDeployPercentage: r => buildChromeWebStoreSetDeployPercentageRequest(r.input),
  projectSetDeployPercentage: r => projectChromeWebStoreSetDeployPercentageResponse(r.input),
};

function invokeOfflineOperation(request) {
  const req = plain(request, ['action', 'input', 'expected']);
  const fn = Object.hasOwn(OFFLINE_ACTIONS, req.action) ? OFFLINE_ACTIONS[req.action] : null;
  if (!fn) reject('CWS_UNSUPPORTED_OPERATION');
  return fn(req);
}

export function createChromeWebStoreEntry(bindings = {}, options = {}) {
  plain(bindings, ['offline', 'api']);
  const manifest = createChromeWebStoreManifest(options);
  const pin = binding => {
    if (typeof binding === 'function') {
      return Object.freeze({ revision: manifest.revision, schemaDigest: manifest.schemaDigest, costUsd: 0, offline: true, invoke: binding });
    }
    if (!isPlain(binding)) reject('CWS_INVALID_INPUT');
    return Object.freeze({ revision: manifest.revision, schemaDigest: manifest.schemaDigest, costUsd: 0, offline: true, ...binding });
  };
  const resolved = {};
  if (bindings.offline !== null) resolved.offline = pin(bindings.offline ?? invokeOfflineOperation);
  if (bindings.api !== undefined && bindings.api !== null) resolved.api = pin(bindings.api);
  return Object.freeze({ manifest, bindings: Object.freeze(resolved) });
}
