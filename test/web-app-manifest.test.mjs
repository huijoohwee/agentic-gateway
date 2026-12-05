import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createResolver } from '../resolver.mjs';
import {
  createWebAppManifestDescriptor,
  createWebAppManifestEntry,
  projectWebAppManifestCapabilities,
  serializeWebAppManifest,
  sha256Hex,
  validateWebAppManifest,
  webAppManifestDescriptor,
} from '../connectors/web-app-manifest.mjs';

const validManifest = {
  id: '/',
  name: 'Studio Workspace',
  short_name: 'Studio',
  description: 'Offline-first multi-input workspace.',
  start_url: '/?source=pwa',
  scope: '/',
  display: 'standalone',
  display_override: ['window-controls-overlay', 'tabbed', 'standalone'],
  theme_color: '#0f172a',
  background_color: '#f8fafc',
  orientation: 'any',
  icons: [
    { src: '/icons/app-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/app-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icons/app-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  shortcuts: [
    { name: 'New canvas', short_name: 'Canvas', url: '/canvas/new' },
  ],
  file_handlers: [
    {
      action: '/open-file',
      accept: { 'application/json': ['.json'], 'text/markdown': ['.md', '.markdown'] },
      launch_type: 'single-client',
    },
  ],
  share_target: {
    action: '/share-intake',
    method: 'POST',
    enctype: 'multipart/form-data',
    params: {
      title: 'title',
      text: 'text',
      url: 'url',
      files: [{ name: 'attachments', accept: ['text/markdown', '.md', 'image/*'] }],
    },
  },
  protocol_handlers: [
    { protocol: 'web+agentic', url: '/protocol?uri=%s' },
    { protocol: 'mailto', url: '/compose?to=%s' },
  ],
  launch_handler: { client_mode: ['focus-existing', 'auto'] },
  handle_links: 'preferred',
};

test('sha256Hex matches node:crypto SHA-256 across ASCII, UTF-8 and multi-block payloads', () => {
  for (const sample of ['', 'manifest', '界'.repeat(40), 'a'.repeat(200)]) {
    assert.equal(sha256Hex(sample), createHash('sha256').update(sample).digest('hex'));
  }
});

test('validates installable W3C and ChromeOS desktop PWA manifests with separate any and maskable icons', () => {
  const report = validateWebAppManifest(JSON.stringify(validManifest), {
    baseUrl: 'https://studio.example/manifest.webmanifest',
  });
  assert.equal(report.ok, true);
  assert.equal(report.installable, true);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(report.capabilities, {
    installable: true,
    effectiveDisplay: 'window-controls-overlay',
    hasMaskableIcon: true,
    windowControlsOverlay: true,
    tabbedDisplay: true,
    fileHandling: true,
    shareTarget: true,
    shareTargetFiles: true,
    protocolHandling: true,
    shortcuts: true,
  });
  assert.deepEqual(report.requiredHostFacts, [
    'secure-context',
    'service-worker',
    'file-handling-launch-queue',
    'window-controls-overlay',
    'tabbed-display',
  ]);
  const serialized = serializeWebAppManifest(validManifest, { baseUrl: 'https://studio.example/manifest.webmanifest' });
  assert.ok(serialized.endsWith('\n'));
  assert.equal(JSON.parse(serialized).name, 'Studio Workspace');
});

test('flags combined any+maskable icon purpose, short_name truncation, and missing maskable icons', () => {
  const report = validateWebAppManifest({
    name: 'Combined Icon App',
    short_name: 'VeryLongLauncherShortName',
    start_url: '/',
    display: 'standalone',
    icons: [
      { src: '/icon.png', sizes: '192x192 512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  }, { baseUrl: 'http://127.0.0.1:4178/manifest.webmanifest' });
  assert.equal(report.ok, true);
  assert.equal(report.installable, true);
  assert.equal(report.capabilities.hasMaskableIcon, false);
  assert.ok(report.warnings.includes('PWA_MANIFEST_COMBINED_ANY_MASKABLE_ICON'));
  assert.ok(report.warnings.includes('PWA_MANIFEST_MISSING_MASKABLE_ICON'));
  assert.ok(report.warnings.includes('PWA_MANIFEST_SHORT_NAME_TRUNCATION_RISK'));
});

test('rejects insecure origins, cross-origin or out-of-scope routes, invalid share files, and bad protocol schemes', () => {
  assert.throws(() => validateWebAppManifest(validManifest, { baseUrl: 'http://example.com/manifest.webmanifest' }), {
    code: 'PWA_MANIFEST_INSECURE_ORIGIN',
  });
  assert.throws(() => validateWebAppManifest('not-json'), { code: 'PWA_MANIFEST_INVALID_JSON' });

  const badScope = validateWebAppManifest({
    name: 'Scoped App',
    start_url: '/outside/index.html',
    scope: '/app/',
    id: 'https://evil.example/id',
    display: 'standalone',
    shortcuts: [{ name: 'Escape', url: '/other' }],
    file_handlers: [{ action: '/outside-open', accept: { 'text/plain': ['txt'] } }],
    share_target: {
      action: '/outside-share',
      method: 'GET',
      params: { files: [{ name: 'doc', accept: ['text/plain'] }] },
    },
    protocol_handlers: [
      { protocol: 'javascript', url: '/bad?u=%s' },
      { protocol: 'web+ok', url: '/missing-placeholder' },
    ],
  }, { baseUrl: 'https://app.example/app/manifest.webmanifest' });

  assert.equal(badScope.ok, false);
  assert.equal(badScope.installable, false);
  for (const expected of [
    'PWA_MANIFEST_START_URL_OUTSIDE_SCOPE',
    'PWA_MANIFEST_CROSS_ORIGIN_ID',
    'PWA_MANIFEST_SHORTCUT_OUTSIDE_SCOPE',
    'PWA_MANIFEST_FILE_HANDLER_OUTSIDE_SCOPE',
    'PWA_MANIFEST_INVALID_FILE_ACCEPT',
    'PWA_MANIFEST_SHARE_TARGET_OUTSIDE_SCOPE',
    'PWA_MANIFEST_SHARE_FILES_REQUIRES_MULTIPART_POST',
    'PWA_MANIFEST_UNSUPPORTED_PROTOCOL_SCHEME',
    'PWA_MANIFEST_PROTOCOL_MISSING_PLACEHOLDER',
  ]) {
    assert.ok(badScope.errors.includes(expected), 'expected error ' + expected);
  }
  assert.throws(() => serializeWebAppManifest({}), /PWA_MANIFEST_NAME_REQUIRED/);
});

test('projects capability route requirements and resolves offline through createResolver', async () => {
  const projection = projectWebAppManifestCapabilities(validManifest, {
    baseUrl: 'https://studio.example/manifest.webmanifest',
  });
  assert.deepEqual(projection.routes, [
    'install',
    'offline',
    'file-handling',
    'share-target',
    'protocol-handling',
    'window-controls-overlay',
  ]);
  assert.deepEqual(projection.requirements['file-handling'], ['browser-dom', 'secure-context', 'file-handling-launch-queue']);

  const { schemaDigest, revision, ...schema } = webAppManifestDescriptor;
  assert.equal(createHash('sha256').update(JSON.stringify(schema)).digest('hex'), schemaDigest);
  const pinnedRev = 'a'.repeat(40);
  const entry = createWebAppManifestEntry({}, { revision: pinnedRev });
  assert.deepEqual(createWebAppManifestDescriptor({ revision: pinnedRev }), entry.manifest);
  const resolver = createResolver([entry]);
  assert.equal(resolver.discover(['web-standard-runtime'])[0].routes[0].available, true);
  const res = await resolver.invoke(
    {
      ...entry.manifest,
      route: 'local',
      required: ['installability-audit', 'file-handlers'],
      acceptedLosses: [...entry.manifest.losses],
    },
    { operation: 'validate', manifest: validManifest, options: { baseUrl: 'https://studio.example/manifest.webmanifest' } },
    'local-grant',
  );
  assert.equal(res.ok, true);
  assert.equal(res.native.installable, true);
});
