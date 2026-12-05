import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { crc32 as nodeCrc32 } from 'node:zlib';
import { createResolver, validateManifest } from '../resolver.mjs';
import * as browserExtensionExports from '../connectors/browser-extension.mjs';
import {
  BROAD_HOST_PATTERNS,
  HIGH_SCRUTINY_PERMISSIONS,
  OFFSCREEN_REASONS,
  browserExtensionLimits,
  browserExtensionManifest,
  buildChromiumAppRedirectUrl,
  buildExtensionManifest,
  buildExtensionOrigin,
  compareExtensionVersions,
  crc32,
  createBrowserExtensionEntry,
  createBrowserExtensionManifest,
  createExtensionMessageBridge,
  deriveExtensionIdFromPublicKey,
  inspectExtensionArchive,
  isValidExtensionId,
  packExtensionArchive,
  parseExtensionOrigin,
  parseExtensionVersion,
  sha256Hex,
  validateExtensionLocales,
  validateExtensionManifest,
  validateOffscreenDocumentRequest,
} from '../connectors/browser-extension.mjs';

function expectedChromiumId(derBuffer) {
  const digest = createHash('sha256').update(derBuffer).digest();
  let out = '';
  for (let i = 0; i < 16; i++) {
    out += String.fromCharCode(97 + (digest[i] >> 4), 97 + (digest[i] & 0x0f));
  }
  return out;
}

function makePngHeader(width, height) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  bytes[24] = 8;
  bytes[25] = 6;
  view.setUint32(29, crc32(bytes.subarray(12, 29)), false);
  return bytes;
}

const rsaPair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ecPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const edPair = generateKeyPairSync('ed25519');
const rsaSpkiDer = rsaPair.publicKey.export({ type: 'spki', format: 'der' });
const rsaSpkiPem = rsaPair.publicKey.export({ type: 'spki', format: 'pem' });
const rsaKeyBase64 = rsaSpkiDer.toString('base64');

test('connector stays pure Web-standard JS with zero node:* imports, LF endings, and frozen constants', () => {
  const connectorUrl = new URL('../connectors/browser-extension.mjs', import.meta.url);
  const dtsUrl = new URL('../connectors/browser-extension.d.mts', import.meta.url);
  const source = readFileSync(connectorUrl, 'utf8');
  const dts = readFileSync(dtsUrl, 'utf8');
  assert.equal(source.includes('\r'), false);
  assert.equal(dts.includes('\r'), false);
  assert.doesNotMatch(source, /['"]node:/);
  assert.ok(source.split('\n').length < 600);
  assert.ok(dts.split('\n').length < 600);
  assert.ok(Buffer.byteLength(source) < 500_000);
  assert.equal(Object.isFrozen(OFFSCREEN_REASONS), true);
  assert.equal(OFFSCREEN_REASONS.length, 15);
  assert.equal(Object.isFrozen(HIGH_SCRUTINY_PERMISSIONS), true);
  assert.equal(HIGH_SCRUTINY_PERMISSIONS.length, 17);
  assert.equal(Object.isFrozen(BROAD_HOST_PATTERNS), true);
  assert.equal(Object.isFrozen(browserExtensionLimits), true);
  assert.equal(browserExtensionLimits.maxArchiveBytes, 2_147_483_648);
  assert.equal(browserExtensionLimits.maxBridgeMessageBytes, 480_000);
  for (const key of Object.keys(browserExtensionExports)) {
    assert.match(dts, new RegExp(`export\\s+(?:const|function)\\s+${key}\\b`), `missing .d.mts export for ${key}`);
  }
});

test('pure-JS SHA-256 and CRC32 match node:crypto and node:zlib across boundary sizes', () => {
  const vectors = [
    '',
    'abc',
    '123456789',
    'a'.repeat(55),
    'b'.repeat(56),
    'c'.repeat(64),
    'd'.repeat(129),
    'Manifest V3 拡張機能 🚀',
    new Uint8Array([0, 1, 2, 127, 128, 254, 255]),
  ];
  for (const sample of vectors) {
    const expectedSha = createHash('sha256').update(sample).digest('hex');
    assert.equal(sha256Hex(sample), expectedSha);
    assert.equal(crc32(sample), nodeCrc32(sample) >>> 0);
  }
  assert.equal(crc32('123456789'), 0xcbf43926);
});

test('derives Chromium [a-p]{32} extension IDs from RSA, P-256, and Ed25519 SPKI keys and rejects private keys', () => {
  for (const pair of [rsaPair, ecPair, edPair]) {
    const der = pair.publicKey.export({ type: 'spki', format: 'der' });
    const pem = pair.publicKey.export({ type: 'spki', format: 'pem' });
    const expected = expectedChromiumId(der);
    assert.equal(isValidExtensionId(expected), true);
    assert.equal(deriveExtensionIdFromPublicKey(der.toString('base64')), expected);
    assert.equal(deriveExtensionIdFromPublicKey(pem), expected);
    assert.equal(deriveExtensionIdFromPublicKey(new Uint8Array(der)), expected);
    assert.equal(deriveExtensionIdFromPublicKey(der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength)), expected);
  }

  assert.equal(isValidExtensionId('a'.repeat(31)), false);
  assert.equal(isValidExtensionId('q' + 'a'.repeat(31)), false);
  assert.equal(isValidExtensionId('A'.repeat(32)), false);

  const exportedPrivatePem = rsaPair.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const exportedPrivateDer = rsaPair.privateKey.export({ type: 'pkcs8', format: 'der' });
  const pkcs1PublicDer = rsaPair.publicKey.export({ type: 'pkcs1', format: 'der' });
  assert.throws(() => deriveExtensionIdFromPublicKey(exportedPrivatePem), { code: 'EXT_FORBIDDEN_PRIVATE_KEY' });
  assert.throws(() => deriveExtensionIdFromPublicKey(new Uint8Array(exportedPrivateDer)), { code: 'EXT_INVALID_PUBLIC_KEY' });
  assert.throws(() => deriveExtensionIdFromPublicKey(new Uint8Array(pkcs1PublicDer)), { code: 'EXT_INVALID_PUBLIC_KEY' });
  assert.throws(() => deriveExtensionIdFromPublicKey(''), { code: 'EXT_INVALID_PUBLIC_KEY' });
  assert.throws(() => deriveExtensionIdFromPublicKey('not-base64!'), { code: 'EXT_INVALID_PUBLIC_KEY' });
  assert.throws(() => deriveExtensionIdFromPublicKey(new Uint8Array([...rsaSpkiDer, 0x00])), { code: 'EXT_INVALID_PUBLIC_KEY' });
});

test('builds and parses chrome-extension:// and chromiumapp.org origins while blocking traversal', () => {
  const id = deriveExtensionIdFromPublicKey(rsaKeyBase64);
  assert.equal(buildExtensionOrigin(id), `chrome-extension://${id}/`);
  assert.equal(buildExtensionOrigin(id, '/sidepanel/index.html'), `chrome-extension://${id}/sidepanel/index.html`);
  assert.equal(buildChromiumAppRedirectUrl(id, 'oauth2/callback'), `https://${id}.chromiumapp.org/oauth2/callback`);

  const extParsed = parseExtensionOrigin(`chrome-extension://${id}/popup.html?tab=active#main`);
  assert.equal(extParsed.kind, 'extension');
  assert.equal(extParsed.extensionId, id);
  assert.equal(extParsed.path, 'popup.html');
  assert.equal(extParsed.search, '?tab=active');
  assert.equal(extParsed.hash, '#main');

  const redirectParsed = parseExtensionOrigin(`https://${id}.chromiumapp.org/oauth2?code=ok`);
  assert.equal(redirectParsed.kind, 'chromiumapp-redirect');
  assert.equal(redirectParsed.extensionId, id);
  assert.equal(redirectParsed.path, 'oauth2');

  for (const badPath of ['../secret.js', 'a/../b.js', 'a\\b.js', '//evil.example/x', 'popup.html?inject=1', 'popup.html#frag']) {
    assert.throws(() => buildExtensionOrigin(id, badPath), { code: 'EXT_INVALID_URL' });
    assert.throws(() => buildChromiumAppRedirectUrl(id, badPath), { code: 'EXT_INVALID_URL' });
  }
  assert.throws(() => buildExtensionOrigin('invalid'), { code: 'EXT_INVALID_EXTENSION_ID' });
  assert.throws(() => parseExtensionOrigin('chrome-extension://bad/popup.html'), { code: 'EXT_INVALID_EXTENSION_ID' });
  assert.throws(() => parseExtensionOrigin(`chrome-extension://${id}/%2e%2e/manifest.json`), { code: 'EXT_INVALID_URL' });
  assert.throws(() => parseExtensionOrigin(`https://example.com/${id}`), { code: 'EXT_INVALID_URL' });
});

test('parses and compares Chromium extension versions strictly', () => {
  assert.deepEqual(parseExtensionVersion('1.2').segments, [1, 2]);
  assert.equal(parseExtensionVersion('1.2').normalized, '1.2.0.0');
  assert.equal(compareExtensionVersions('1.2', '1.2.0.0'), 0);
  assert.equal(compareExtensionVersions('1.2.9', '1.10.0'), -1);
  assert.equal(compareExtensionVersions('2.0.0.1', '2.0'), 1);

  for (const invalid of ['0', '0.0', '0.0.0.0', '01.2.3', '1.02', '1.65536', '1.2.3.4.5', '1.2.3-beta', ' 1.0']) {
    assert.throws(() => parseExtensionVersion(invalid), { code: 'EXT_INVALID_VERSION' });
  }
});

test('builds MV3 manifests and audits MV2 keys, CSP, permissions, DNR, WAR, side_panel, and offscreen', () => {
  const manifest = buildExtensionManifest({
    name: '__MSG_ext_name__',
    shortName: 'GatewayExt',
    version: '1.4.2',
    versionName: '1.4.2-rc1',
    description: 'Offline MV3 companion for local capability routing.',
    defaultLocale: 'en',
    minimumChromeVersion: '120',
    key: rsaKeyBase64,
    icons: { 16: 'icons/16.png', 48: 'icons/48.png', 128: 'icons/128.png' },
    serviceWorker: 'bg/service-worker.mjs',
    action: { default_title: 'Open', default_popup: 'ui/popup.html' },
    sidePanel: { default_path: 'ui/sidepanel.html' },
    permissions: ['storage', 'sidePanel', 'offscreen', 'declarativeNetRequest', 'userScripts', 'cookies'],
    hostPermissions: ['https://api.example.com/*'],
    declarativeNetRequest: {
      rule_resources: [{ id: 'ruleset_main', enabled: true, path: 'rules/main.json' }],
    },
    webAccessibleResources: [
      { resources: ['assets/frame.html', 'assets/*.png'], matches: ['https://app.example.com/*'], use_dynamic_url: true },
    ],
    contentScripts: [{ matches: ['https://app.example.com/*'], js: ['cs/main.js'], css: ['cs/main.css'] }],
    contentSecurityPolicy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
      sandbox: "sandbox allow-scripts; script-src 'self' 'unsafe-eval';",
    },
  });

  assert.equal(manifest.manifest_version, 3);
  const report = validateExtensionManifest(manifest);
  assert.equal(report.ok, true);
  assert.equal(report.derivedExtensionId, expectedChromiumId(rsaSpkiDer));
  assert.ok(report.warnings.some(w => w.includes('default_popup')));
  assert.deepEqual(report.permissionJustificationsNeeded, ['cookies', 'https://api.example.com/*', 'userScripts']);
  assert.ok(report.requiredDisclosures.includes('privacy-policy-url'));
  assert.ok(report.requiredDisclosures.includes('user-scripts-runtime-opt-in'));
  assert.ok(report.referencedFiles.includes('bg/service-worker.mjs'));
  assert.ok(report.referencedFiles.includes('rules/main.json'));

  const mv2Attempt = validateExtensionManifest({
    manifest_version: 2,
    name: 'Legacy',
    version: '1.0.0',
    browser_action: {},
    background: { scripts: ['bg.js'], persistent: false },
    content_security_policy: "script-src 'self'",
    permissions: ['tabs', 'https://example.com/*'],
    web_accessible_resources: ['icon.png'],
  });
  assert.equal(mv2Attempt.ok, false);
  assert.ok(mv2Attempt.errors.length >= 6);

  const localhostCsp = {
    manifest_version: 3,
    name: 'Dev Ext',
    version: '0.1.0',
    description: 'Dev build',
    icons: { 128: 'icon128.png' },
    content_security_policy: { extension_pages: "script-src 'self' http://localhost:5173; object-src 'self';" },
  };
  assert.equal(validateExtensionManifest(localhostCsp, { target: 'chrome-web-store' }).ok, false);
  const devReport = validateExtensionManifest(localhostCsp, { target: 'development' });
  assert.equal(devReport.ok, true);
  assert.ok(devReport.warnings.some(w => w.includes('localhost')));

  for (const badCsp of [
    "script-src 'self' 'unsafe-eval'; object-src 'self';",
    "script-src 'self' 'unsafe-inline'; object-src 'self';",
    "script-src 'self' https://cdn.example.com; object-src 'self';",
    "script-src 'self' blob:; object-src 'self';",
  ]) {
    assert.throws(() => buildExtensionManifest({ name: 'Bad CSP', version: '1.0', contentSecurityPolicy: { extension_pages: badCsp } }), { code: 'EXT_INVALID_CSP' });
  }

  const badUserScripts = validateExtensionManifest({
    manifest_version: 3,
    name: 'Scripts',
    version: '1.0',
    minimum_chrome_version: '119',
    permissions: ['userScripts'],
    declarative_net_request: { rule_resources: [{ id: '_reserved', enabled: true, path: 'rules.json' }] },
  });
  assert.equal(badUserScripts.ok, false);
  assert.ok(badUserScripts.errors.some(e => e.includes('minimum_chrome_version >= 120')));
  assert.ok(badUserScripts.errors.some(e => e.includes('declarative_net_request')));

  assert.equal(validateOffscreenDocumentRequest({
    url: 'offscreen/audio.html',
    reasons: ['AUDIO_PLAYBACK', 'CLIPBOARD'],
    justification: 'Play notification audio cues and copy formatted text when service worker has no DOM.',
  }).ok, true);
  assert.equal(validateOffscreenDocumentRequest({
    url: 'https://remote.example/offscreen.html',
    reasons: ['UNKNOWN_REASON'],
    justification: 'needed to work',
  }).ok, false);
});

test('enforces bidirectional _locales <-> default_locale rules, placeholders, and __MSG__ lookup', () => {
  assert.equal(validateExtensionLocales({ manifest: { name: 'Plain Title', description: '__MSG_@@extension_id__' } }).ok, true);
  assert.equal(validateExtensionLocales({ defaultLocale: 'en', locales: {} }).ok, false);
  assert.equal(validateExtensionLocales({ locales: { en: { app: { message: 'Hi' } } } }).ok, false);

  const validLocales = validateExtensionLocales({
    manifest: { default_locale: 'en', name: '__MSG_ext_name__', description: '__MSG_greeting__' },
    locales: {
      en: {
        ext_name: { message: 'Agentic Companion' },
        greeting: { message: 'Hello $USER$, cost is $$0!', placeholders: { user: { content: '$1', example: 'Ada' } } },
      },
      ja: {
        ext_name: { message: 'エージェント拡張' },
      },
    },
  });
  assert.equal(validLocales.ok, true);
  assert.ok(validLocales.warnings.some(w => w.includes('ja')));

  const invalidLocales = validateExtensionLocales({
    manifest: { default_locale: 'en', name: '__MSG_missing_key__', short_name: '__MSG_toString__' },
    locales: {
      en: {
        'bad-key': { message: 'Invalid dash' },
        dupKey: { message: 'One' },
        dupkey: { message: 'Two' },
        brokenPh: { message: 'Hello $UNDECLARED$' },
      },
      constructor: { app: { message: 'proto-probe' } },
    },
  });
  assert.equal(invalidLocales.ok, false);
  assert.ok(invalidLocales.errors.some(e => e.includes('__MSG_toString__')));
});

test('packs deterministic STORE ZIP archives and inspects manifest, locales, PNG IHDR dimensions, and forbidden files', () => {
  const baseManifest = {
    manifest_version: 3,
    name: '__MSG_app_name__',
    version: '1.0.0',
    description: 'Deterministic MV3 archive fixture',
    default_locale: 'en',
    icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
    background: { service_worker: 'sw.js', type: 'module' },
  };
  const filesA = {
    'sw.js': 'console.log("ready");\n',
    'icons/128.png': makePngHeader(128, 128),
    'manifest.json': JSON.stringify(baseManifest),
    '_locales/en/messages.json': JSON.stringify({ app_name: { message: 'Gateway Extension' } }),
    'icons/16.png': makePngHeader(16, 16),
    'icons/32.png': makePngHeader(32, 32),
    'icons/48.png': makePngHeader(48, 48),
  };
  const filesB = Object.fromEntries(Object.entries(filesA).reverse());

  const packedA = packExtensionArchive(filesA);
  const packedB = packExtensionArchive(filesB);
  assert.deepEqual(packedA.bytes, packedB.bytes);
  assert.equal(packedA.sha256Hex, packedB.sha256Hex);
  assert.equal(packedA.sha256Hex, createHash('sha256').update(packedA.bytes).digest('hex'));

  const inspected = inspectExtensionArchive(packedA.bytes);
  assert.equal(inspected.ok, true);
  assert.equal(inspected.format, 'zip');
  assert.equal(inspected.icons['128'].width, 128);
  assert.equal(inspected.missingFiles.length, 0);

  assert.throws(() => packExtensionArchive({ ...filesA, 'certs/signing.pem': 'secret' }), { code: 'EXT_FORBIDDEN_PRIVATE_KEY' });
  assert.throws(() => packExtensionArchive({ '../escape.js': 'x' }), { code: 'EXT_INVALID_ARCHIVE' });
  assert.throws(() => inspectExtensionArchive({ 'key.pem': 'x' }), { code: 'EXT_FORBIDDEN_PRIVATE_KEY' });

  const corrupted = new Uint8Array(packedA.bytes);
  corrupted[corrupted.byteLength - 40] ^= 0xff;
  assert.throws(() => inspectExtensionArchive(corrupted), { code: 'EXT_INVALID_ARCHIVE' });

  const brokenMap = {
    ...filesA,
    'icons/128.png': makePngHeader(64, 64),
    '.env.production': 'TOKEN=1',
    'sw.js.map': '{}',
  };
  delete brokenMap['sw.js'];
  const badReport = inspectExtensionArchive(brokenMap, { target: 'chrome-web-store' });
  assert.equal(badReport.ok, false);
  assert.deepEqual(badReport.missingFiles, ['sw.js']);
  assert.deepEqual(badReport.forbiddenFiles, ['.env.production', 'sw.js.map']);
  assert.ok(badReport.errors.some(e => e.includes('64x64')));

  const devMapReport = inspectExtensionArchive({ ...filesA, 'sw.js.map': '{}' }, { target: 'development' });
  assert.equal(devMapReport.ok, true);
  assert.ok(devMapReport.warnings.some(w => w.includes('sw.js.map')));
});

test('validates resolver manifest pin and bridges chrome.runtime messages fail-closed at $0 offline cost', async () => {
  const connectorBytes = readFileSync(new URL('../connectors/browser-extension.mjs', import.meta.url));
  const gitBlobRevision = createHash('sha1').update(`blob ${connectorBytes.length}\0`).update(connectorBytes).digest('hex');

  assert.equal(validateManifest(browserExtensionManifest).id, 'extension/browser-extension');
  const pinnedManifest = createBrowserExtensionManifest({ revision: gitBlobRevision });
  const { schemaDigest, revision, ...schema } = pinnedManifest;
  assert.equal(revision, gitBlobRevision);
  assert.equal(schemaDigest, createHash('sha256').update(JSON.stringify(schema)).digest('hex'));

  const extId = deriveExtensionIdFromPublicKey(rsaKeyBase64);
  const entry = createBrowserExtensionEntry({
    'runtime-bridge': async (payload, grant) => ({ echoed: payload, senderId: grant.senderId }),
  }, { revision: gitBlobRevision });
  const resolver = createResolver([entry]);

  const discovered = resolver.discover(['web-standard-runtime']);
  assert.equal(discovered[0].routes.find(r => r.route === 'local').available, true);
  assert.deepEqual(discovered[0].routes.find(r => r.route === 'runtime-bridge').missing, ['chrome-runtime-messaging']);

  const bridge = createExtensionMessageBridge({
    resolver,
    allowedExtensionIds: [extId],
    maxBytes: 2048,
    now: () => 1_000,
  });
  const swSender = { id: extId, url: `chrome-extension://${extId}/sw.js`, origin: `chrome-extension://${extId}` };

  const discReply = await bridge.dispatch({ action: 'discover', hostFacts: ['web-standard-runtime'] }, swSender);
  assert.equal(discReply.ok, true);
  assert.equal(discReply.costUsd, 0);
  assert.equal(discReply.offline, true);
  assert.equal(discReply.entries.length, 1);

  const invokePlan = {
    id: pinnedManifest.id,
    major: 1,
    owner: pinnedManifest.owner,
    revision: pinnedManifest.revision,
    schemaDigest: pinnedManifest.schemaDigest,
    route: 'local',
    required: ['extension-id-spki'],
    acceptedLosses: [...pinnedManifest.losses],
  };
  const invReply = await bridge.dispatch({
    action: 'invoke',
    request: invokePlan,
    input: { operation: 'deriveExtensionId', publicKey: rsaKeyBase64 },
  }, swSender, { costUsd: 0, offline: true, expiresAt: 5_000 });
  assert.equal(invReply.ok, true);
  assert.equal(invReply.native.extensionId, extId);

  await assert.rejects(bridge.dispatch({ action: 'discover' }, { id: 'b'.repeat(32) }), { code: 'EXT_BRIDGE_REFUSED' });
  await assert.rejects(bridge.dispatch({ action: 'discover' }, { ...swSender, tab: { id: 1 } }), { code: 'EXT_BRIDGE_REFUSED' });
  await assert.rejects(bridge.dispatch({ action: 'discover', pad: 'x'.repeat(3000) }, swSender), { code: 'EXT_BRIDGE_REFUSED' });
  await assert.rejects(bridge.dispatch({ action: 'discover' }, swSender, { costUsd: 0.01 }), { code: 'EXT_BRIDGE_REFUSED' });
  await assert.rejects(bridge.dispatch({ action: 'discover' }, swSender, { expiresAt: 999 }), { code: 'EXT_BRIDGE_REFUSED' });

  const csBridge = createExtensionMessageBridge({ resolver, allowedExtensionIds: [extId], allowContentScripts: true });
  const csReply = await csBridge.dispatch({ action: 'discover' }, { id: extId, tab: { id: 7 }, url: 'https://app.example.com/page' });
  assert.equal(csReply.ok, true);
  await assert.rejects(csBridge.dispatch({ action: 'discover' }, { id: extId, tab: { id: 7 }, url: 'http://insecure.example.com/' }), { code: 'EXT_BRIDGE_REFUSED' });

  const listener = bridge.createRuntimeListener();
  const listenerReplies = [];
  await new Promise(resolve => {
    const keepChannelOpen = listener({ action: 'discover' }, swSender, reply => { listenerReplies.push(reply); resolve(); });
    assert.equal(keepChannelOpen, true);
  });
  assert.equal(listenerReplies[0].ok, true);

  await new Promise(resolve => {
    listener({ action: 'unknown' }, { id: 'c'.repeat(32) }, reply => { listenerReplies.push(reply); resolve(); });
  });
  assert.equal(listenerReplies[1].ok, false);
  assert.equal(listenerReplies[1].error.code, 'EXT_BRIDGE_REFUSED');
});
