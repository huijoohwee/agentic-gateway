import { validateManifest } from '../resolver.mjs';

// Portable Chromium Manifest V3 identity, compliance, deterministic ZIP, and local runtime bridge.
export const OFFSCREEN_REASONS = Object.freeze(['AUDIO_PLAYBACK', 'BLOBS', 'CLIPBOARD', 'DISPLAY_MEDIA', 'DOM_PARSER', 'DOM_SCRAPING', 'IFRAME_SCRIPTING', 'LOCAL_STORAGE', 'MATCH_MEDIA', 'TESTING', 'USER_MEDIA', 'WEB_RTC', 'WORKERS', 'BATTERY_STATUS', 'GEOLOCATION']);
export const HIGH_SCRUTINY_PERMISSIONS = Object.freeze(['cookies', 'webRequest', 'declarativeNetRequestWithHostAccess', 'browsingData', 'history', 'bookmarks', 'topSites', 'tabs', 'identity', 'debugger', 'proxy', 'management', 'clipboardRead', 'desktopCapture', 'tabCapture', 'userScripts', '<all_urls>']);
export const BROAD_HOST_PATTERNS = Object.freeze(['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*']);
export const browserExtensionLimits = Object.freeze({ manifestVersion: 3, extensionIdLength: 32, maxNameLength: 75, maxShortNameLength: 12, maxDescriptionLength: 132, maxVersionSegments: 4, maxVersionSegmentValue: 65_535, minUserScriptsChromeVersion: 120, maxArchiveBytes: 2_147_483_648, maxBridgeMessageBytes: 480_000, iconSizes: Object.freeze([16, 32, 48, 128]), staticDnrGuaranteedRules: 30_000, staticDnrSharedRules: 300_000, dynamicDnrRules: 30_000, sessionDnrRules: 5_000 });
const encoder = new TextEncoder(), utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const extensionIdPattern = /^[a-p]{32}$/, versionPattern = /^(0|[1-9][0-9]{0,4})(?:\.(0|[1-9][0-9]{0,4})){0,3}$/;
const localeKeyPattern = /^[A-Za-z0-9_@]+$/, localeNamePattern = /^[A-Za-z]{2,3}(?:_[A-Za-z0-9]{2,8})*$/;
const builtinMsgKeys = new Set(['@@extension_id', '@@ui_locale', '@@bidi_dir', '@@bidi_reversed_dir', '@@bidi_start_edge', '@@bidi_end_edge']);
const highScrutinySet = new Set(HIGH_SCRUTINY_PERMISSIONS), broadHostSet = new Set(BROAD_HOST_PATTERNS), offscreenReasonSet = new Set(OFFSCREEN_REASONS);
const pngSignature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), fixedDosTime = 0x0000, fixedDosDate = 0x0021;
const sha256H0 = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
const sha256K = new Uint32Array([1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221, 3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580, 3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986, 2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895, 666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037, 2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344, 430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779, 1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479, 3329325298]);
const crcTable = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let b = 0; b < 8; b++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[i] = c >>> 0; } return t; })();

function reject(code) { throw Object.assign(new Error(code), { code }); }
function ensure(ok, code) { if (!ok) reject(code); }
function isPlainObject(v) { return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v)); }
function toBytes(input, code = 'EXT_INVALID_INPUT') {
  if (typeof input === 'string') return encoder.encode(input);
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  reject(code);
}
export function crc32(input) {
  const bytes = toBytes(input);
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function sha256Bytes(bytes) {
  const len = bytes.byteLength, total = Math.ceil((len + 9) / 64) * 64, padded = new Uint8Array(total), view = new DataView(padded.buffer);
  padded.set(bytes); padded[len] = 0x80;
  view.setUint32(total - 8, Math.floor(len / 0x20000000), false); view.setUint32(total - 4, (len << 3) >>> 0, false);
  let [h0, h1, h2, h3, h4, h5, h6, h7] = sha256H0;
  const w = new Uint32Array(64);
  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      w[i] = (w[i - 16] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + w[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + sha256K[i] + w[i]) >>> 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  const out = new Uint8Array(32), outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((word, idx) => outView.setUint32(idx * 4, word, false));
  return out;
}
export function sha256Hex(input) { return Array.from(sha256Bytes(toBytes(input)), b => b.toString(16).padStart(2, '0')).join(''); }

function decodeBase64(text, code) {
  const cleaned = text.replace(/[\r\n\t ]+/g, '');
  ensure(cleaned.length > 0 && cleaned.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(cleaned), code);
  const out = new Uint8Array((cleaned.length / 4) * 3 - (cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0));
  const val = ch => (ch >= 65 && ch <= 90) ? ch - 65 : (ch >= 97 && ch <= 122) ? ch - 71 : (ch >= 48 && ch <= 57) ? ch + 4 : ch === 43 ? 62 : 63;
  for (let i = 0, pos = 0; i < cleaned.length; i += 4) {
    const c0 = val(cleaned.charCodeAt(i)), c1 = val(cleaned.charCodeAt(i + 1)), p2 = cleaned.charCodeAt(i + 2), p3 = cleaned.charCodeAt(i + 3);
    const c2 = p2 === 61 ? 0 : val(p2), c3 = p3 === 61 ? 0 : val(p3);
    ensure(!((p2 === 61 && (c1 & 0x0f) !== 0) || (p2 !== 61 && p3 === 61 && (c2 & 0x03) !== 0)), code);
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[pos++] = (triple >>> 16) & 0xff; if (p2 !== 61) out[pos++] = (triple >>> 8) & 0xff; if (p3 !== 61) out[pos++] = triple & 0xff;
  }
  return out;
}
function readDerElement(bytes, offset, expectedTag) {
  ensure(offset + 2 <= bytes.byteLength && bytes[offset] === expectedTag, 'EXT_INVALID_PUBLIC_KEY');
  const first = bytes[offset + 1];
  let len = 0, header = 2;
  if ((first & 0x80) === 0) len = first;
  else {
    const count = first & 0x7f;
    ensure(count >= 1 && count <= 4 && offset + 2 + count <= bytes.byteLength && bytes[offset + 2] !== 0, 'EXT_INVALID_PUBLIC_KEY');
    for (let i = 0; i < count; i++) len = (len * 256) + bytes[offset + 2 + i];
    ensure(len >= 128, 'EXT_INVALID_PUBLIC_KEY'); header += count;
  }
  ensure(offset + header + len <= bytes.byteLength, 'EXT_INVALID_PUBLIC_KEY');
  return { contentOffset: offset + header, length: len, end: offset + header + len };
}
function parseSpkiDer(keyInput) {
  let der;
  if (typeof keyInput === 'string') {
    const trimmed = keyInput.trim();
    ensure(trimmed.length > 0, 'EXT_INVALID_PUBLIC_KEY');
    if (/\bPRIVATE\s+KEY\b/i.test(trimmed)) reject('EXT_FORBIDDEN_PRIVATE_KEY');
    const body = trimmed.includes('-----') ? (/^-----BEGIN PUBLIC KEY-----([\s\S]+?)-----END PUBLIC KEY-----$/.exec(trimmed)?.[1] ?? reject('EXT_INVALID_PUBLIC_KEY')) : trimmed;
    der = decodeBase64(body, 'EXT_INVALID_PUBLIC_KEY');
  } else der = toBytes(keyInput, 'EXT_INVALID_PUBLIC_KEY');
  const outer = readDerElement(der, 0, 0x30);
  ensure(outer.end === der.byteLength && outer.length >= 14, 'EXT_INVALID_PUBLIC_KEY');
  const alg = readDerElement(der, outer.contentOffset, 0x30), bitString = readDerElement(der, alg.end, 0x03);
  ensure(alg.length >= 2 && bitString.end === outer.end && bitString.length >= 2 && der[bitString.contentOffset] <= 7, 'EXT_INVALID_PUBLIC_KEY');
  return der;
}

export function isValidExtensionId(id) { return typeof id === 'string' && extensionIdPattern.test(id); }
export function deriveExtensionIdFromPublicKey(keyInput) {
  const hash = sha256Bytes(parseSpkiDer(keyInput));
  let id = '';
  for (let i = 0; i < 16; i++) id += String.fromCharCode(97 + (hash[i] >>> 4), 97 + (hash[i] & 0x0f));
  return id;
}

function normalizeUrlSubpath(path) {
  ensure(typeof path === 'string' && !/[\u0000-\u001f\u007f\\?#]/.test(path) && !path.startsWith('//'), 'EXT_INVALID_URL');
  const rel = path.replace(/^\/+/, '');
  if (!rel) return '';
  const parts = rel.split('/');
  ensure(!parts.some(seg => !seg || seg === '.' || seg === '..'), 'EXT_INVALID_URL');
  return parts.join('/');
}
export function buildExtensionOrigin(extensionId, path = '') { ensure(isValidExtensionId(extensionId), 'EXT_INVALID_EXTENSION_ID'); return 'chrome-extension://' + extensionId + '/' + normalizeUrlSubpath(path); }
export function buildChromiumAppRedirectUrl(extensionId, path = '') { ensure(isValidExtensionId(extensionId), 'EXT_INVALID_EXTENSION_ID'); return 'https://' + extensionId + '.chromiumapp.org/' + normalizeUrlSubpath(path); }
export function parseExtensionOrigin(url) {
  const raw = url instanceof URL ? url.href : url;
  ensure(typeof raw === 'string' && raw.length > 0 && !/[\u0000-\u001f\u007f\\]/.test(raw), 'EXT_INVALID_URL');
  const match = /^(chrome-extension|https):\/\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/.exec(raw);
  ensure(Boolean(match), 'EXT_INVALID_URL');
  const [, scheme, authority, rawPath = '', search = '', hash = ''] = match;
  ensure(!authority.includes('@') && !authority.includes(':'), 'EXT_INVALID_URL');
  let extensionId, kind, origin;
  if (scheme === 'chrome-extension') {
    ensure(isValidExtensionId(authority), 'EXT_INVALID_EXTENSION_ID');
    extensionId = authority; kind = 'extension'; origin = 'chrome-extension://' + extensionId;
  } else {
    ensure(authority.endsWith('.chromiumapp.org'), 'EXT_INVALID_URL');
    extensionId = authority.slice(0, -'.chromiumapp.org'.length);
    ensure(isValidExtensionId(extensionId), 'EXT_INVALID_EXTENSION_ID');
    kind = 'chromiumapp-redirect'; origin = 'https://' + authority;
  }
  const segments = (rawPath || '/').slice(1).split('/').filter((seg, idx, arr) => !(arr.length === 1 && seg === ''));
  for (const seg of segments) {
    let decoded = seg; try { decoded = decodeURIComponent(seg); } catch { reject('EXT_INVALID_URL'); }
    ensure(Boolean(seg) && seg !== '.' && seg !== '..' && decoded !== '.' && decoded !== '..' && !/[\\/]/.test(decoded), 'EXT_INVALID_URL');
  }
  const normalizedPath = segments.join('/');
  return Object.freeze({ scheme, kind, extensionId, origin, pathname: '/' + normalizedPath, path: normalizedPath, search, hash, href: origin + '/' + normalizedPath + search + hash });
}
export function parseExtensionVersion(version) {
  ensure(typeof version === 'string' && versionPattern.test(version), 'EXT_INVALID_VERSION');
  const segments = version.split('.').map(Number);
  ensure(!segments.some(n => n < 0 || n > 65_535) && !segments.every(n => n === 0), 'EXT_INVALID_VERSION');
  return Object.freeze({ raw: version, segments: Object.freeze(segments), normalized: [0, 1, 2, 3].map(i => segments[i] ?? 0).join('.') });
}
export function compareExtensionVersions(left, right) {
  const a = parseExtensionVersion(left).segments, b = parseExtensionVersion(right).segments;
  for (let i = 0; i < 4; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0) ? -1 : 1;
  return 0;
}
function isValidRelativeAssetPath(v) {
  return typeof v === 'string' && v.length > 0 && !v.startsWith('/') && !/[\u0000-\u001f\u007f\\?#]/.test(v) && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(v) && v.split('/').every(part => part.length > 0 && part !== '.' && part !== '..');
}
function isUrlMatchLike(v) { return typeof v === 'string' && (v === '<all_urls>' || v.includes('://')); }
function validateExtensionPagesCsp(policy, target, errors, warnings) {
  if (typeof policy !== 'string' || !policy.trim()) { errors.push('EXT_INVALID_CSP: extension_pages must be a non-empty string'); return; }
  const directives = new Map(), codeDirs = new Set(['script-src', 'object-src', 'worker-src', 'script-src-elem', 'script-src-attr']);
  for (const part of policy.split(';')) {
    const trimmed = part.trim(); if (!trimmed) continue;
    const [name, ...tokens] = trimmed.split(/\s+/), key = name.toLowerCase();
    (directives.has(key) || !tokens.length) ? errors.push('EXT_INVALID_CSP: malformed or duplicate CSP directive ' + key) : directives.set(key, tokens);
  }
  for (const req of ['script-src', 'object-src']) if (!directives.has(req)) errors.push('EXT_INVALID_CSP: extension_pages must declare ' + req);
  for (const [directive, tokens] of directives) for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower === "'unsafe-eval'" || lower === "'unsafe-inline'") errors.push('EXT_INVALID_CSP: forbidden token ' + token + ' in extension_pages ' + directive);
    else if (lower.startsWith('blob:') || lower.startsWith('data:')) errors.push('EXT_INVALID_CSP: forbidden scheme ' + token + ' in extension_pages ' + directive);
    else if (/^https?:\/\//i.test(lower) || lower === 'http:' || lower === 'https:') {
      (/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+|\*?)?(?:\/.*)?$/i.test(lower) && target === 'development') ? warnings.push('Loopback CSP source ' + token + ' is development-only') : errors.push('EXT_INVALID_CSP: remote or loopback origin ' + token + ' forbidden in extension_pages ' + directive);
    } else if (codeDirs.has(directive) && !["'self'", "'none'", "'wasm-unsafe-eval'"].includes(lower)) errors.push('EXT_INVALID_CSP: disallowed source ' + token + ' in extension_pages ' + directive);
  }
}
export function validateExtensionManifest(manifest, options = {}) {
  ensure(isPlainObject(options), 'EXT_INVALID_INPUT');
  const target = options.target ?? 'chrome-web-store';
  ensure(target === 'chrome-web-store' || target === 'development', 'EXT_INVALID_INPUT');
  if (!isPlainObject(manifest)) return Object.freeze({ ok: false, errors: Object.freeze(['EXT_INVALID_MANIFEST: manifest must be a plain JSON object']), warnings: Object.freeze([]), referencedFiles: Object.freeze([]), requiredDisclosures: Object.freeze([]), permissionJustificationsNeeded: Object.freeze([]), derivedExtensionId: null });
  const errors = [], warnings = [], files = new Set(), disclosures = new Set(), justifications = new Set();
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const addRef = (p, label) => isValidRelativeAssetPath(p) ? files.add(p) : errors.push('EXT_INVALID_MANIFEST: ' + label + ' must be a safe relative POSIX path');
  const flagPrivacy = () => { disclosures.add('privacy-policy-url'); disclosures.add('data-use-disclosure'); disclosures.add('limited-use-certification'); };
  let derivedExtensionId = null, minChromeMajor = null;

  check(manifest.manifest_version === 3, 'EXT_INVALID_MANIFEST: manifest_version must equal 3');
  for (const k of ['browser_action', 'page_action']) check(!Object.hasOwn(manifest, k), 'EXT_INVALID_MANIFEST: MV2 field ' + k + ' is forbidden');
  check(typeof manifest.name === 'string' && manifest.name.trim().length > 0 && manifest.name.length <= 75, 'EXT_INVALID_MANIFEST: name must be 1..75 characters');
  try { parseExtensionVersion(manifest.version); } catch { errors.push('EXT_INVALID_VERSION: invalid Chrome extension version'); }
  if (manifest.version_name !== undefined) check(typeof manifest.version_name === 'string' && manifest.version_name.trim().length > 0, 'EXT_INVALID_MANIFEST: invalid version_name');
  if (manifest.description !== undefined) check(typeof manifest.description === 'string' && manifest.description.length <= 132, 'EXT_INVALID_MANIFEST: description must be <= 132 characters');
  else if (target === 'chrome-web-store') warnings.push('description is recommended for Chrome Web Store listings (<= 132 chars)');
  if (manifest.short_name !== undefined) check(typeof manifest.short_name === 'string' && manifest.short_name.trim().length > 0 && manifest.short_name.length <= 12, 'EXT_INVALID_MANIFEST: short_name must be 1..12 characters');
  if (manifest.minimum_chrome_version !== undefined) {
    if (typeof manifest.minimum_chrome_version === 'string' && /^[1-9][0-9]{1,3}(?:\.[0-9]{1,5}){0,3}$/.test(manifest.minimum_chrome_version)) minChromeMajor = Number(manifest.minimum_chrome_version.split('.')[0]);
    else errors.push('EXT_INVALID_MANIFEST: invalid minimum_chrome_version');
  }
  if (manifest.key !== undefined) {
    if (typeof manifest.key === 'string' && /\bPRIVATE\s+KEY\b/i.test(manifest.key)) reject('EXT_FORBIDDEN_PRIVATE_KEY');
    try { derivedExtensionId = deriveExtensionIdFromPublicKey(manifest.key); } catch { errors.push('EXT_INVALID_PUBLIC_KEY: manifest.key must be Base64 SPKI DER'); }
  }
  if (manifest.icons !== undefined) {
    if (!isPlainObject(manifest.icons)) errors.push('EXT_INVALID_MANIFEST: icons must be a size-to-PNG-path object');
    else {
      for (const [size, p] of Object.entries(manifest.icons)) (/^[1-9][0-9]{0,3}$/.test(size) && typeof p === 'string' && /\.png$/i.test(p)) ? addRef(p, 'icons[' + size + ']') : errors.push('EXT_INVALID_MANIFEST: icon ' + size + ' must map to a .png path');
      if (target === 'chrome-web-store' && !Object.hasOwn(manifest.icons, '128')) warnings.push('icons["128"] PNG is required for Chrome Web Store submission');
    }
  } else if (target === 'chrome-web-store') warnings.push('icons["128"] PNG is required for Chrome Web Store submission');
  if (manifest.background !== undefined) {
    if (!isPlainObject(manifest.background)) errors.push('EXT_INVALID_MANIFEST: background must be an object');
    else {
      for (const k of ['scripts', 'page', 'persistent']) check(!Object.hasOwn(manifest.background, k), 'EXT_INVALID_MANIFEST: MV2 background.' + k + ' is forbidden');
      const sw = manifest.background.service_worker;
      (typeof sw === 'string' && /\.(?:m?js)$/i.test(sw) && isValidRelativeAssetPath(sw)) ? files.add(sw) : errors.push('EXT_INVALID_MANIFEST: background.service_worker must be a relative .js or .mjs file path');
      if (manifest.background.type !== undefined) check(manifest.background.type === 'module', 'EXT_INVALID_MANIFEST: background.type may only be "module"');
    }
  }
  if (manifest.action !== undefined) {
    if (!isPlainObject(manifest.action)) errors.push('EXT_INVALID_MANIFEST: action must be an object');
    else {
      if (manifest.action.default_popup !== undefined) addRef(manifest.action.default_popup, 'action.default_popup');
      if (typeof manifest.action.default_icon === 'string') addRef(manifest.action.default_icon, 'action.default_icon');
      else if (isPlainObject(manifest.action.default_icon)) for (const [k, p] of Object.entries(manifest.action.default_icon)) addRef(p, 'action.default_icon[' + k + ']');
      else if (manifest.action.default_icon !== undefined) errors.push('EXT_INVALID_MANIFEST: invalid action.default_icon');
    }
  }
  if (manifest.content_security_policy !== undefined) {
    if (!isPlainObject(manifest.content_security_policy)) errors.push('EXT_INVALID_CSP: MV3 content_security_policy must be an object');
    else {
      for (const k of Object.keys(manifest.content_security_policy)) check(k === 'extension_pages' || k === 'sandbox', 'EXT_INVALID_CSP: unsupported CSP target ' + k);
      if (manifest.content_security_policy.extension_pages !== undefined) validateExtensionPagesCsp(manifest.content_security_policy.extension_pages, target, errors, warnings);
      if (manifest.content_security_policy.sandbox !== undefined) check(typeof manifest.content_security_policy.sandbox === 'string' && /(?:^|;)\s*sandbox(?:\s|;|$)/i.test(manifest.content_security_policy.sandbox), 'EXT_INVALID_CSP: sandbox CSP must include sandbox directive');
    }
  }
  const allPerms = new Set();
  for (const field of ['permissions', 'optional_permissions']) {
    if (manifest[field] === undefined) continue;
    if (!Array.isArray(manifest[field]) || !manifest[field].every(p => typeof p === 'string' && p.length > 0)) { errors.push('EXT_INVALID_MANIFEST: ' + field + ' must be non-empty strings'); continue; }
    if (new Set(manifest[field]).size !== manifest[field].length) warnings.push(field + ' contains duplicate entries');
    for (const perm of manifest[field]) isUrlMatchLike(perm) ? errors.push('EXT_INVALID_MANIFEST: URL match pattern ' + perm + ' belongs in host_permissions, not ' + field) : (allPerms.add(perm), highScrutinySet.has(perm) && (justifications.add(perm), flagPrivacy()));
  }
  for (const field of ['host_permissions', 'optional_host_permissions']) {
    if (manifest[field] === undefined) continue;
    if (!Array.isArray(manifest[field]) || !manifest[field].every(isUrlMatchLike)) { errors.push('EXT_INVALID_MANIFEST: ' + field + ' must be match patterns'); continue; }
    for (const host of manifest[field]) { justifications.add(host); flagPrivacy(); if (broadHostSet.has(host)) { disclosures.add('broad-host-access-review'); warnings.push('Broad host pattern ' + host + ' in ' + field + ' triggers manual CWS review'); } }
  }
  if (allPerms.has('storage')) disclosures.add('chrome-storage-sync-off-device-disclosure-if-used');
  if (allPerms.has('userScripts')) { disclosures.add('user-scripts-runtime-opt-in'); check(minChromeMajor !== null && minChromeMajor >= 120, 'EXT_INVALID_MANIFEST: userScripts requires minimum_chrome_version >= 120'); }
  if (allPerms.has('declarativeNetRequestFeedback') && target === 'chrome-web-store') errors.push('EXT_INVALID_MANIFEST: declarativeNetRequestFeedback is unpacked-debug only');
  if (manifest.side_panel !== undefined) {
    if (!isPlainObject(manifest.side_panel) || typeof manifest.side_panel.default_path !== 'string') errors.push('EXT_INVALID_MANIFEST: side_panel.default_path is required');
    else { addRef(manifest.side_panel.default_path, 'side_panel.default_path'); check(allPerms.has('sidePanel'), 'EXT_INVALID_MANIFEST: side_panel requires "sidePanel" permission'); if (manifest.action?.default_popup) warnings.push('action.default_popup conflicts with openPanelOnActionClick for side_panel'); }
  }
  if (manifest.offscreen !== undefined) check(allPerms.has('offscreen'), 'EXT_INVALID_MANIFEST: offscreen requires "offscreen" permission');
  if (manifest.declarative_net_request !== undefined) {
    const rules = manifest.declarative_net_request?.rule_resources;
    if (!isPlainObject(manifest.declarative_net_request) || !Array.isArray(rules)) errors.push('EXT_INVALID_MANIFEST: declarative_net_request.rule_resources must be an array');
    else {
      check(allPerms.has('declarativeNetRequest') || allPerms.has('declarativeNetRequestWithHostAccess'), 'EXT_INVALID_MANIFEST: declarative_net_request requires DNR permission');
      const ruleIds = new Set();
      for (const [idx, item] of rules.entries()) {
        (!isPlainObject(item) || typeof item.id !== 'string' || !item.id || item.id.startsWith('_') || ruleIds.has(item.id) || typeof item.enabled !== 'boolean') ? errors.push('EXT_INVALID_MANIFEST: invalid declarative_net_request.rule_resources[' + idx + ']') : ruleIds.add(item.id);
        addRef(item?.path, 'declarative_net_request.rule_resources[' + idx + '].path');
      }
    }
  }
  if (manifest.web_accessible_resources !== undefined) {
    if (!Array.isArray(manifest.web_accessible_resources) || manifest.web_accessible_resources.some(x => typeof x === 'string')) errors.push('EXT_INVALID_MANIFEST: MV3 web_accessible_resources must be an array of objects');
    else for (const [idx, entry] of manifest.web_accessible_resources.entries()) {
      if (!isPlainObject(entry) || !Array.isArray(entry.resources) || !entry.resources.length) { errors.push('EXT_INVALID_MANIFEST: web_accessible_resources[' + idx + '] requires resources'); continue; }
      for (const res of entry.resources) (typeof res !== 'string' || !res || res.startsWith('/') || res.includes('\\') || res.split('/').includes('..')) ? errors.push('EXT_INVALID_MANIFEST: invalid resource path in web_accessible_resources[' + idx + ']') : (!/[*?]/.test(res) && files.add(res));
      const hasMatches = Array.isArray(entry.matches) && entry.matches.length > 0 && entry.matches.every(isUrlMatchLike);
      const hasExtIds = Array.isArray(entry.extension_ids) && entry.extension_ids.length > 0 && entry.extension_ids.every(id => id === '*' || isValidExtensionId(id));
      check((entry.matches === undefined || hasMatches) && (entry.extension_ids === undefined || hasExtIds) && (hasMatches || hasExtIds), 'EXT_INVALID_MANIFEST: web_accessible_resources[' + idx + '] requires matches or extension_ids');
      if (entry.use_dynamic_url !== undefined) check(typeof entry.use_dynamic_url === 'boolean', 'EXT_INVALID_MANIFEST: use_dynamic_url must be boolean');
    }
  }
  if (manifest.content_scripts !== undefined) {
    if (!Array.isArray(manifest.content_scripts) || !manifest.content_scripts.length) errors.push('EXT_INVALID_MANIFEST: content_scripts must be non-empty');
    else for (const [idx, cs] of manifest.content_scripts.entries()) {
      if (!isPlainObject(cs) || !Array.isArray(cs.matches) || !cs.matches.length || !cs.matches.every(isUrlMatchLike)) { errors.push('EXT_INVALID_MANIFEST: invalid content_scripts[' + idx + '].matches'); continue; }
      for (const m of cs.matches) if (broadHostSet.has(m)) { justifications.add(m); flagPrivacy(); disclosures.add('broad-host-access-review'); }
      const js = cs.js ?? [], css = cs.css ?? [];
      (!Array.isArray(js) || !Array.isArray(css) || js.length + css.length === 0) ? errors.push('EXT_INVALID_MANIFEST: content_scripts[' + idx + '] requires js or css') : (js.forEach((p, j) => addRef(p, 'content_scripts[' + idx + '].js[' + j + ']')), css.forEach((p, j) => addRef(p, 'content_scripts[' + idx + '].css[' + j + ']')));
    }
  }
  if (manifest.options_page !== undefined) addRef(manifest.options_page, 'options_page');
  if (manifest.options_ui !== undefined) isPlainObject(manifest.options_ui) ? addRef(manifest.options_ui.page, 'options_ui.page') : errors.push('EXT_INVALID_MANIFEST: options_ui must be an object');
  if (manifest.devtools_page !== undefined) addRef(manifest.devtools_page, 'devtools_page');
  if (isPlainObject(manifest.sandbox) && Array.isArray(manifest.sandbox.pages)) manifest.sandbox.pages.forEach((p, idx) => addRef(p, 'sandbox.pages[' + idx + ']'));

  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), warnings: Object.freeze(warnings), referencedFiles: Object.freeze([...files].sort()), requiredDisclosures: Object.freeze([...disclosures].sort()), permissionJustificationsNeeded: Object.freeze([...justifications].sort()), derivedExtensionId });
}

const specAliases = [['versionName', 'version_name'], ['shortName', 'short_name'], ['minimumChromeVersion', 'minimum_chrome_version'], ['defaultLocale', 'default_locale'], ['optionalPermissions', 'optional_permissions'], ['hostPermissions', 'host_permissions'], ['optionalHostPermissions', 'optional_host_permissions'], ['contentScripts', 'content_scripts'], ['contentSecurityPolicy', 'content_security_policy'], ['webAccessibleResources', 'web_accessible_resources'], ['sidePanel', 'side_panel'], ['declarativeNetRequest', 'declarative_net_request'], ['optionsPage', 'options_page'], ['optionsUi', 'options_ui']];
export function buildExtensionManifest(spec) {
  ensure(isPlainObject(spec), 'EXT_INVALID_INPUT');
  const { target = 'chrome-web-store', serviceWorker, ...rest } = spec, manifest = { manifest_version: 3, ...rest };
  for (const [camel, snake] of specAliases) if (manifest[camel] !== undefined) { if (manifest[snake] === undefined) manifest[snake] = manifest[camel]; delete manifest[camel]; }
  if (serviceWorker !== undefined && manifest.background === undefined) manifest.background = { service_worker: serviceWorker, type: 'module' };
  const report = validateExtensionManifest(manifest, { target });
  if (!report.ok) { const code = /^(EXT_[A-Z0-9_]+):/.exec(report.errors[0] ?? '')?.[1] ?? 'EXT_INVALID_MANIFEST'; throw Object.assign(new Error(code), { code, errors: report.errors }); }
  return Object.freeze(structuredClone(manifest));
}

export function validateOffscreenDocumentRequest(request) {
  ensure(isPlainObject(request), 'EXT_INVALID_INPUT');
  const { url, reasons, justification } = request, errors = [], warnings = [];
  let validUrl = isValidRelativeAssetPath(url);
  if (!validUrl && typeof url === 'string' && url.startsWith('chrome-extension://')) { try { validUrl = parseExtensionOrigin(url).path.length > 0; } catch { validUrl = false; } }
  if (!validUrl) errors.push('EXT_INVALID_MANIFEST: offscreen url must be a relative package path or valid chrome-extension:// resource');
  if (!Array.isArray(reasons) || !reasons.length || !reasons.every(r => typeof r === 'string' && offscreenReasonSet.has(r))) errors.push('EXT_INVALID_MANIFEST: invalid offscreen reasons');
  else if (new Set(reasons).size !== reasons.length) errors.push('EXT_INVALID_MANIFEST: duplicate offscreen reasons');
  if (typeof justification !== 'string' || !justification.trim()) errors.push('EXT_INVALID_MANIFEST: offscreen justification must be non-empty');
  else if (/^(?:needed|required)\s+to\s+work\.?$/i.test(justification.trim())) errors.push('EXT_INVALID_MANIFEST: generic offscreen justification rejected');
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), warnings: Object.freeze(warnings) });
}

function collectManifestMsgKeys(value, out) {
  if (typeof value === 'string') { for (const m of value.matchAll(/__MSG_([A-Za-z0-9_@]+?)__/g)) if (!builtinMsgKeys.has(m[1])) out.add(m[1]); }
  else if (Array.isArray(value)) for (const item of value) collectManifestMsgKeys(item, out);
  else if (isPlainObject(value)) for (const item of Object.values(value)) collectManifestMsgKeys(item, out);
}

export function validateExtensionLocales(input = {}) {
  ensure(isPlainObject(input), 'EXT_INVALID_INPUT');
  const defaultLocale = input.defaultLocale ?? input.manifest?.default_locale, rawLocales = input.locales;
  ensure(rawLocales === undefined || isPlainObject(rawLocales), 'EXT_INVALID_LOCALE');
  const errors = [], warnings = [], localeEntries = rawLocales ? Object.entries(rawLocales) : [];
  const hasLocales = localeEntries.length > 0, hasDefault = defaultLocale !== undefined && defaultLocale !== null && defaultLocale !== '';
  if (hasLocales && !hasDefault) errors.push('EXT_INVALID_LOCALE: default_locale is required when _locales is present');
  if (hasDefault && !hasLocales) errors.push('EXT_INVALID_LOCALE: _locales is required when default_locale is declared');
  if (hasDefault && (typeof defaultLocale !== 'string' || !localeNamePattern.test(defaultLocale))) errors.push('EXT_INVALID_LOCALE: invalid default_locale');
  const parsedByLocale = new Map();
  for (const [locale, tableRaw] of localeEntries) {
    if (!localeNamePattern.test(locale)) { errors.push('EXT_INVALID_LOCALE: invalid locale directory ' + locale); continue; }
    let table = tableRaw;
    if (typeof tableRaw === 'string') { try { table = JSON.parse(tableRaw); } catch { errors.push('EXT_INVALID_LOCALE: malformed messages.json in _locales/' + locale); continue; } }
    if (!isPlainObject(table)) { errors.push('EXT_INVALID_LOCALE: messages.json in _locales/' + locale + ' must be an object'); continue; }
    const lowerKeys = new Set();
    for (const [key, entry] of Object.entries(table)) {
      if (!localeKeyPattern.test(key)) { errors.push('EXT_INVALID_LOCALE: invalid message key ' + key + ' in ' + locale); continue; }
      const lower = key.toLowerCase();
      if (lowerKeys.has(lower)) errors.push('EXT_INVALID_LOCALE: duplicate case-insensitive key ' + key + ' in ' + locale);
      lowerKeys.add(lower);
      if (!isPlainObject(entry) || typeof entry.message !== 'string') { errors.push('EXT_INVALID_LOCALE: missing string message for ' + key); continue; }
      const phLower = new Set();
      if (entry.placeholders !== undefined) {
        if (!isPlainObject(entry.placeholders)) errors.push('EXT_INVALID_LOCALE: invalid placeholders on ' + key);
        else for (const [ph, def] of Object.entries(entry.placeholders)) (/^[A-Za-z0-9_]+$/.test(ph) && isPlainObject(def) && typeof def.content === 'string' && def.content) ? phLower.add(ph.toLowerCase()) : errors.push('EXT_INVALID_LOCALE: invalid placeholder ' + ph + ' on ' + key);
      }
      for (const m of entry.message.replace(/\$\$/g, '').matchAll(/\$([A-Za-z0-9_]+)\$/g)) if (!/^[1-9]$/.test(m[1]) && !phLower.has(m[1].toLowerCase())) errors.push('EXT_INVALID_LOCALE: undefined placeholder $' + m[1] + '$ in ' + locale + ':' + key);
    }
    parsedByLocale.set(locale, lowerKeys);
  }
  const referenced = new Set();
  if (input.manifest !== undefined) collectManifestMsgKeys(input.manifest, referenced);
  if (hasDefault && hasLocales && typeof defaultLocale === 'string') {
    const defaultKeys = parsedByLocale.get(defaultLocale);
    if (!defaultKeys) errors.push('EXT_INVALID_LOCALE: missing _locales/' + defaultLocale + '/messages.json');
    else {
      for (const k of referenced) if (!localeKeyPattern.test(k) || !defaultKeys.has(k.toLowerCase())) errors.push('EXT_INVALID_LOCALE: missing __MSG_' + k + '__ in ' + defaultLocale);
      for (const [loc, keys] of parsedByLocale) if (loc !== defaultLocale) for (const k of defaultKeys) if (!keys.has(k)) warnings.push('Locale ' + loc + ' omits key ' + k);
    }
  } else if (referenced.size > 0) errors.push('EXT_INVALID_LOCALE: manifest uses __MSG_...__ tokens without default_locale and _locales');
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), warnings: Object.freeze(warnings), locales: Object.freeze([...parsedByLocale.keys()].sort()), referencedMessages: Object.freeze([...referenced].sort()) });
}
function assertSafeArchiveEntryPath(path) {
  ensure(typeof path === 'string' && path.length > 0, 'EXT_INVALID_ARCHIVE');
  if (/\.pem$/i.test(path)) reject('EXT_FORBIDDEN_PRIVATE_KEY');
  ensure(!path.startsWith('/') && !path.endsWith('/') && !/[\u0000-\u001f\u007f\\]/.test(path) && !path.split('/').some(seg => !seg || seg === '.' || seg === '..'), 'EXT_INVALID_ARCHIVE');
  return path;
}
function collectFileMapEntries(files) {
  ensure(Boolean(files) && typeof files === 'object', 'EXT_INVALID_INPUT');
  const raw = files instanceof Map || typeof files[Symbol.iterator] === 'function' ? [...files] : isPlainObject(files) ? Object.entries(files) : reject('EXT_INVALID_INPUT');
  const normalized = new Map();
  let byteLength = 0;
  for (const item of raw) {
    ensure(Array.isArray(item) && item.length >= 2, 'EXT_INVALID_INPUT');
    const path = assertSafeArchiveEntryPath(item[0]), data = toBytes(item[1], 'EXT_INVALID_INPUT');
    ensure(!normalized.has(path), 'EXT_INVALID_ARCHIVE');
    byteLength += data.byteLength; ensure(byteLength <= browserExtensionLimits.maxArchiveBytes, 'EXT_ARCHIVE_TOO_LARGE');
    normalized.set(path, data);
  }
  return { normalized, byteLength };
}

export function packExtensionArchive(files) {
  const { normalized } = collectFileMapEntries(files), paths = [...normalized.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  ensure(paths.length <= 65_535, 'EXT_ARCHIVE_TOO_LARGE');
  let localBytes = 0, centralBytes = 0;
  const records = paths.map(path => { const nameBytes = encoder.encode(path), data = normalized.get(path); localBytes += 30 + nameBytes.byteLength + data.byteLength; centralBytes += 46 + nameBytes.byteLength; return { path, nameBytes, data, crc: crc32(data), offset: 0 }; });
  const totalSize = localBytes + centralBytes + 22;
  ensure(totalSize <= browserExtensionLimits.maxArchiveBytes, 'EXT_ARCHIVE_TOO_LARGE');
  const out = new Uint8Array(totalSize), view = new DataView(out.buffer);
  let offset = 0;
  for (const r of records) {
    r.offset = offset;
    view.setUint32(offset, 0x04034b50, true); view.setUint16(offset + 4, 20, true); view.setUint16(offset + 6, 0x0800, true); view.setUint16(offset + 10, fixedDosTime, true); view.setUint16(offset + 12, fixedDosDate, true);
    view.setUint32(offset + 14, r.crc, true); view.setUint32(offset + 18, r.data.byteLength, true); view.setUint32(offset + 22, r.data.byteLength, true); view.setUint16(offset + 26, r.nameBytes.byteLength, true);
    out.set(r.nameBytes, offset + 30); out.set(r.data, offset + 30 + r.nameBytes.byteLength); offset += 30 + r.nameBytes.byteLength + r.data.byteLength;
  }
  const centralStart = offset;
  for (const r of records) {
    view.setUint32(offset, 0x02014b50, true); view.setUint16(offset + 4, 0x0314, true); view.setUint16(offset + 6, 20, true); view.setUint16(offset + 8, 0x0800, true); view.setUint16(offset + 12, fixedDosTime, true); view.setUint16(offset + 14, fixedDosDate, true);
    view.setUint32(offset + 16, r.crc, true); view.setUint32(offset + 20, r.data.byteLength, true); view.setUint32(offset + 24, r.data.byteLength, true); view.setUint16(offset + 28, r.nameBytes.byteLength, true); view.setUint32(offset + 38, (0o100644 << 16) >>> 0, true); view.setUint32(offset + 42, r.offset, true);
    out.set(r.nameBytes, offset + 46); offset += 46 + r.nameBytes.byteLength;
  }
  view.setUint32(offset, 0x06054b50, true); view.setUint16(offset + 8, records.length, true); view.setUint16(offset + 10, records.length, true); view.setUint32(offset + 12, offset - centralStart, true); view.setUint32(offset + 16, centralStart, true);
  return Object.freeze({ bytes: out, byteLength: out.byteLength, fileCount: paths.length, paths: Object.freeze(paths), sha256Hex: sha256Hex(out) });
}
function parseZipEntries(bytes) {
  ensure(bytes.byteLength <= browserExtensionLimits.maxArchiveBytes, 'EXT_ARCHIVE_TOO_LARGE');
  ensure(bytes.byteLength >= 22, 'EXT_INVALID_ARCHIVE');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.byteLength - 22, min = Math.max(0, bytes.byteLength - 65_557); i >= min; i--) if (view.getUint32(i, true) === 0x06054b50 && view.getUint16(i + 20, true) === bytes.byteLength - i - 22) { eocd = i; break; }
  ensure(eocd !== -1, 'EXT_INVALID_ARCHIVE');
  const totalEntries = view.getUint16(eocd + 10, true), cdSize = view.getUint32(eocd + 12, true), cdOffset = view.getUint32(eocd + 16, true);
  ensure(cdOffset + cdSize <= eocd, 'EXT_INVALID_ARCHIVE');
  const entries = new Map();
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    ensure(ptr + 46 <= eocd && view.getUint32(ptr, true) === 0x02014b50, 'EXT_INVALID_ARCHIVE');
    const method = view.getUint16(ptr + 10, true), crc = view.getUint32(ptr + 16, true), compSize = view.getUint32(ptr + 20, true), uncompSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true), nextPtr = ptr + 46 + nameLen + view.getUint16(ptr + 30, true) + view.getUint16(ptr + 32, true), localOffset = view.getUint32(ptr + 42, true);
    ensure(nextPtr <= eocd, 'EXT_INVALID_ARCHIVE');
    let name;
    try { name = utf8Decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen)); } catch { reject('EXT_INVALID_ARCHIVE'); }
    ptr = nextPtr;
    if (name.endsWith('/') && compSize === 0 && uncompSize === 0) continue;
    assertSafeArchiveEntryPath(name);
    ensure(!entries.has(name) && localOffset + 30 <= cdOffset && view.getUint32(localOffset, true) === 0x04034b50, 'EXT_INVALID_ARCHIVE');
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    ensure(dataStart + compSize <= cdOffset, 'EXT_INVALID_ARCHIVE');
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);
    if (method === 0) { ensure(compSize === uncompSize && crc32(rawSlice) === crc, 'EXT_INVALID_ARCHIVE'); entries.set(name, { method, uncompressedSize: uncompSize, data: rawSlice }); }
    else if (method === 8) entries.set(name, { method, uncompressedSize: uncompSize, data: null });
    else reject('EXT_INVALID_ARCHIVE');
  }
  ensure(ptr === cdOffset + cdSize, 'EXT_INVALID_ARCHIVE');
  return entries;
}
function readPngDimensions(bytes) {
  if (bytes.byteLength < 33 || pngSignature.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8, false) !== 13 || view.getUint32(12, false) !== 0x49484452) return null;
  const width = view.getUint32(16, false), height = view.getUint32(20, false);
  return width > 0 && height > 0 ? { width, height } : null;
}

export function inspectExtensionArchive(zipBytesOrFileMap, options = {}) {
  ensure(isPlainObject(options), 'EXT_INVALID_INPUT');
  const target = options.target ?? 'chrome-web-store';
  ensure(target === 'chrome-web-store' || target === 'development', 'EXT_INVALID_INPUT');
  let format, byteLength, entries;
  if (zipBytesOrFileMap instanceof Uint8Array || zipBytesOrFileMap instanceof ArrayBuffer) {
    const bytes = toBytes(zipBytesOrFileMap); format = 'zip'; byteLength = bytes.byteLength; entries = parseZipEntries(bytes);
  } else {
    const collected = collectFileMapEntries(zipBytesOrFileMap); format = 'file-map'; byteLength = collected.byteLength;
    entries = new Map([...collected.normalized].map(([k, data]) => [k, { method: 0, uncompressedSize: data.byteLength, data }]));
  }
  const errors = [], warnings = [], forbiddenFiles = [], missingFiles = [], icons = {}, paths = [...entries.keys()].sort();
  for (const path of paths) {
    const segs = path.split('/'), base = segs.at(-1);
    if (segs.includes('.git') || segs.includes('node_modules') || base === '.DS_Store' || base === 'Thumbs.db' || /^\.env(?:\..+)?$/i.test(base) || base === 'CHROMEWEBSTORE.md' || base === 'README.md' || (/\.map$/i.test(base) && target === 'chrome-web-store')) {
      forbiddenFiles.push(path); errors.push('EXT_INVALID_ARCHIVE: forbidden bundle artifact ' + path);
    } else if (/\.map$/i.test(base)) warnings.push('Source map ' + path + ' should be excluded before Chrome Web Store upload');
  }
  let manifest = null, manifestReport = null, localeReport = null, referencedFiles = [];
  const manifestEntry = entries.get('manifest.json');
  if (!manifestEntry) errors.push('EXT_INVALID_ARCHIVE: manifest.json must exist at the archive root');
  else if (!manifestEntry.data) warnings.push('manifest.json is DEFLATE-compressed; pack STORE archives for full offline inspection');
  else {
    try { manifest = JSON.parse(utf8Decoder.decode(manifestEntry.data)); } catch { errors.push('EXT_INVALID_MANIFEST: root manifest.json is not valid UTF-8 JSON'); }
    if (manifest !== null) {
      manifestReport = validateExtensionManifest(manifest, { target });
      errors.push(...manifestReport.errors); warnings.push(...manifestReport.warnings); referencedFiles = [...manifestReport.referencedFiles];
      for (const ref of referencedFiles) if (!entries.has(ref)) { missingFiles.push(ref); errors.push('EXT_INVALID_ARCHIVE: referenced file missing: ' + ref); }
      const localesObj = Object.create(null);
      for (const path of paths) {
        const m = /^_locales\/([^/]+)\/messages\.json$/.exec(path);
        if (!m) { if (path.startsWith('_locales/')) warnings.push('Unexpected file under _locales: ' + path); continue; }
        const entry = entries.get(path);
        if (entry?.data) try { localesObj[m[1]] = utf8Decoder.decode(entry.data); } catch { errors.push('EXT_INVALID_LOCALE: invalid UTF-8 in ' + path); }
      }
      localeReport = validateExtensionLocales({ manifest, locales: localesObj });
      errors.push(...localeReport.errors); warnings.push(...localeReport.warnings);
      if (isPlainObject(manifest.icons)) {
        for (const [sizeKey, iconPath] of Object.entries(manifest.icons)) {
          const iconEntry = typeof iconPath === 'string' ? entries.get(iconPath) : undefined;
          if (!iconEntry?.data) continue;
          const dims = readPngDimensions(iconEntry.data), expected = Number(sizeKey);
          if (!dims) errors.push('EXT_INVALID_ARCHIVE: icon ' + iconPath + ' is not a valid PNG IHDR image');
          else {
            icons[sizeKey] = Object.freeze({ path: iconPath, width: dims.width, height: dims.height });
            if (dims.width !== expected || dims.height !== expected) errors.push('EXT_INVALID_ARCHIVE: icon ' + iconPath + ' dimensions ' + dims.width + 'x' + dims.height + ' do not match ' + expected + 'x' + expected);
          }
        }
      }
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), warnings: Object.freeze(warnings), format, byteLength, fileCount: paths.length, paths: Object.freeze(paths), manifest, manifestReport, localeReport, icons: Object.freeze(icons), referencedFiles: Object.freeze(referencedFiles), missingFiles: Object.freeze(missingFiles), forbiddenFiles: Object.freeze(forbiddenFiles) });
}

export function createExtensionMessageBridge({ resolver, allowedExtensionIds, allowContentScripts = false, maxBytes = browserExtensionLimits.maxBridgeMessageBytes, now = Date.now } = {}) {
  ensure(typeof resolver?.discover === 'function' && typeof resolver?.invoke === 'function' && typeof allowContentScripts === 'boolean' && typeof now === 'function' && Number.isSafeInteger(maxBytes) && maxBytes >= 1 && maxBytes <= browserExtensionLimits.maxBridgeMessageBytes && Boolean(allowedExtensionIds) && typeof allowedExtensionIds[Symbol.iterator] === 'function', 'EXT_INVALID_INPUT');
  const allowed = new Set();
  for (const id of allowedExtensionIds) { ensure(isValidExtensionId(id), 'EXT_INVALID_EXTENSION_ID'); allowed.add(id); }
  ensure(allowed.size > 0, 'EXT_INVALID_INPUT');
  function verifySender(sender) {
    ensure(isPlainObject(sender) && isValidExtensionId(sender.id) && allowed.has(sender.id), 'EXT_BRIDGE_REFUSED');
    if (!allowContentScripts) {
      ensure(sender.tab === undefined || sender.tab === null, 'EXT_BRIDGE_REFUSED');
      for (const field of ['url', 'origin']) if (sender[field] !== undefined) {
        let parsed; try { parsed = parseExtensionOrigin(sender[field]); } catch { reject('EXT_BRIDGE_REFUSED'); }
        ensure(parsed.kind === 'extension' && parsed.extensionId === sender.id, 'EXT_BRIDGE_REFUSED');
      }
    } else if (sender.url !== undefined) ensure(typeof sender.url === 'string' && /^(?:chrome-extension|https):\/\//.test(sender.url), 'EXT_BRIDGE_REFUSED');
  }
  function checkJsonBytes(payload) {
    let text; try { text = JSON.stringify(payload); } catch { reject('EXT_BRIDGE_REFUSED'); }
    ensure(typeof text === 'string' && encoder.encode(text).byteLength <= maxBytes, 'EXT_BRIDGE_REFUSED');
    return JSON.parse(text);
  }
  async function dispatch(message, sender, grant) {
    verifySender(sender); ensure(isPlainObject(message), 'EXT_BRIDGE_REFUSED');
    const clean = checkJsonBytes(message), action = clean.action ?? clean.type;
    if (grant !== undefined) ensure(isPlainObject(grant) && (grant.costUsd === undefined || grant.costUsd === 0) && (grant.offline === undefined || grant.offline === true) && (grant.expiresAt === undefined || (Number.isSafeInteger(grant.expiresAt) && grant.expiresAt > now())), 'EXT_BRIDGE_REFUSED');
    let reply;
    if (action === 'discover') {
      ensure((clean.hostFacts === undefined || (Array.isArray(clean.hostFacts) && clean.hostFacts.every(x => typeof x === 'string'))) && (clean.route === undefined || typeof clean.route === 'string'), 'EXT_BRIDGE_REFUSED');
      reply = { ok: true, action: 'discover', senderId: sender.id, costUsd: 0, offline: true, entries: resolver.discover(clean.hostFacts, clean.route === undefined ? {} : { route: clean.route }) };
    } else if (action === 'invoke') {
      ensure(isPlainObject(clean.request), 'EXT_BRIDGE_REFUSED');
      const result = await resolver.invoke(clean.request, clean.nativeRequest ?? clean.input, Object.freeze({ ...(grant ?? {}), senderId: sender.id, costUsd: 0, offline: true }));
      reply = { ...result, action: 'invoke', senderId: sender.id, costUsd: 0, offline: true };
    } else reject('EXT_BRIDGE_REFUSED');
    return checkJsonBytes(reply);
  }
  function createRuntimeListener(grantFactory) {
    ensure(grantFactory === undefined || typeof grantFactory === 'function', 'EXT_INVALID_INPUT');
    return (message, sender, sendResponse) => {
      Promise.resolve().then(async () => dispatch(message, sender, grantFactory ? await grantFactory(message, sender) : undefined)).then(
        sendResponse,
        err => sendResponse({ ok: false, costUsd: 0, offline: true, error: { code: typeof err?.code === 'string' ? err.code : 'EXT_BRIDGE_REFUSED', message: typeof err?.message === 'string' ? err.message : 'EXT_BRIDGE_REFUSED' } }),
      );
      return true;
    };
  }
  return Object.freeze({ dispatch, createRuntimeListener });
}
const baseManifestSchema = Object.freeze({
  id: 'extension/browser-extension', major: 1, owner: 'agentic-gateway', operation: 'preflight',
  input: 'Manifest V3 source, SPKI public key, locale catalog, or ZIP archive',
  output: 'deterministic extension ID, compliance report, STORE ZIP archive, or bridged local invocation',
  mode: 'local', fidelity: 'deterministic-mv3', locality: 'device',
  features: ['extension-id-spki', 'mv3-manifest-audit', 'extension-csp-audit', 'locale-bidirectional-audit', 'deterministic-store-zip', 'png-icon-ihdr-audit', 'runtime-message-bridge'],
  losses: ['does not execute extension service workers or content scripts in Chromium', 'does not sign CRX3 packages or hold private keys', 'human Chrome Web Store policy review remains external'],
  routes: ['local', 'runtime-bridge'], requirements: { local: ['web-standard-runtime'], 'runtime-bridge': ['web-standard-runtime', 'chrome-runtime-messaging'] },
});
const baseSchemaDigest = sha256Hex(JSON.stringify(baseManifestSchema)), defaultRevision = '0'.repeat(40);
export function createBrowserExtensionManifest({ revision = defaultRevision } = {}) { return validateManifest({ ...baseManifestSchema, schemaDigest: baseSchemaDigest, revision }); }
export const browserExtensionManifest = createBrowserExtensionManifest();
function runLocalExtensionOperation(request = {}) {
  ensure(isPlainObject(request) && typeof request.operation === 'string', 'EXT_INVALID_INPUT');
  switch (request.operation) {
    case 'deriveExtensionId': return { extensionId: deriveExtensionIdFromPublicKey(request.publicKey) };
    case 'validateManifest': return validateExtensionManifest(request.manifest, request.options);
    case 'validateLocales': return validateExtensionLocales(request);
    case 'validateOffscreen': return validateOffscreenDocumentRequest(request.offscreen);
    case 'packArchive': return packExtensionArchive(request.files);
    case 'inspectArchive': return inspectExtensionArchive(request.archive, request.options);
    default: reject('EXT_INVALID_INPUT');
  }
}
export function createBrowserExtensionEntry(bindings = {}, { revision = defaultRevision } = {}) {
  ensure(isPlainObject(bindings), 'EXT_INVALID_INPUT');
  const manifest = createBrowserExtensionManifest({ revision });
  const wrap = h => Object.freeze({ revision: manifest.revision, schemaDigest: manifest.schemaDigest, costUsd: 0, offline: true, invoke: typeof h === 'function' ? h : h.invoke });
  const resolvedBindings = { local: wrap(bindings.local ?? runLocalExtensionOperation) };
  if (bindings['runtime-bridge']) { ensure(typeof bindings['runtime-bridge'] === 'function' || typeof bindings['runtime-bridge']?.invoke === 'function', 'EXT_INVALID_INPUT'); resolvedBindings['runtime-bridge'] = wrap(bindings['runtime-bridge']); }
  return Object.freeze({ manifest, bindings: Object.freeze(resolvedBindings) });
}
