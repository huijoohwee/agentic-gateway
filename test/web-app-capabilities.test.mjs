import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createResolver } from '../resolver.mjs';
import { createPageCaptureStore } from '../transfer/copied-page.mjs';
import {
  collectWebAppHostFacts,
  consumeLaunchQueueFiles,
  consumeShareTarget,
  createInputModeTracker,
  createWebAppCapabilitiesEntry,
  openFilesWithFallback,
  readManagedConfiguration,
  shareWithFallback,
  webAppCapabilitiesManifest,
  writeBackFileItem,
} from '../connectors/web-app-capabilities.mjs';

test('collectWebAppHostFacts detects standards capabilities without UA sniffing or side effects', () => {
  let canvasProbed = 0;
  const host = {
    isSecureContext: true,
    PointerEvent: function PointerEvent() {},
    showOpenFilePicker() {},
    showSaveFilePicker() {},
    launchQueue: { setConsumer() {} },
    caches: { open() {} },
    matchMedia: query => ({ matches: query.includes('standalone') || query.includes('window-controls-overlay') }),
    document: {
      modelContext: {},
      createElement(tag) {
        if (tag === 'canvas') canvasProbed++;
        return { getContext: () => ({ getContextAttributes: () => ({ desynchronized: true }) }) };
      },
    },
    navigator: {
      userAgent: 'Mozilla/5.0 FakeChromebook CrOS x86_64',
      maxTouchPoints: 10,
      windowControlsOverlay: { visible: true },
      serviceWorker: { register() {} },
      share() {},
      canShare() { return true; },
      clipboard: { read() {} },
      getGamepads() { return []; },
      wakeLock: { request() {} },
      managed: { getManagedConfiguration() {} },
    },
  };
  const defaultFacts = collectWebAppHostFacts(host);
  assert.equal(canvasProbed, 0);
  assert.equal(defaultFacts.includes('canvas-desynchronized'), false);
  for (const expected of [
    'async-clipboard',
    'browser-dom',
    'cache-storage',
    'file-handling-launch-queue',
    'file-system-access',
    'gamepad',
    'managed-configuration',
    'offline-ready',
    'pointer-events',
    'secure-context',
    'service-worker',
    'standalone-display',
    'touch-points',
    'wake-lock',
    'web-share',
    'web-share-files',
    'web-standard-runtime',
    'webmcp-model-context',
    'window-controls-overlay',
  ]) {
    assert.ok(defaultFacts.includes(expected), 'missing fact ' + expected);
  }
  const withCanvas = collectWebAppHostFacts(host, { probeCanvas: true });
  assert.equal(canvasProbed, 1);
  assert.equal(withCanvas.includes('canvas-desynchronized'), true);
});

test('consumeLaunchQueueFiles and openFilesWithFallback enforce bounds and retain writable handles', async () => {
  let consumerFn = null;
  let writtenBlob = null;
  const writableHandle = {
    kind: 'file',
    name: 'notes.md',
    async getFile() { return new File(['# Hello'], 'notes.md', { type: 'text/markdown', lastModified: 1234 }); },
    async createWritable() {
      return {
        async write(blob) { writtenBlob = blob; },
        async close() {},
      };
    },
  };
  const disallowedHandle = {
    kind: 'file',
    name: 'archive.exe',
    async getFile() { return new File(['bin'], 'archive.exe', { type: 'application/octet-stream' }); },
  };
  const oversizedHandle = {
    kind: 'file',
    name: 'huge.md',
    async getFile() { return new File(['x'.repeat(64)], 'huge.md', { type: 'text/markdown' }); },
  };

  assert.deepEqual(consumeLaunchQueueFiles(undefined, () => {}), { supported: false });
  let launched = null;
  const reg = consumeLaunchQueueFiles(
    { setConsumer(fn) { consumerFn = fn; } },
    result => { launched = result; },
    { accept: { 'text/markdown': ['.md'] }, maxBytes: 32, allowedOrigin: 'https://studio.example' },
  );
  assert.deepEqual(reg, { supported: true });
  await consumerFn({ files: [writableHandle, disallowedHandle, oversizedHandle], targetURL: 'https://studio.example/open' });
  assert.equal(launched.targetUrl, 'https://studio.example/open');
  assert.equal(launched.files.length, 1);
  assert.equal(launched.files[0].name, 'notes.md');
  assert.equal(launched.files[0].handle, writableHandle);
  assert.deepEqual(launched.rejected, [
    { name: 'archive.exe', reason: 'unsupported_type' },
    { name: 'huge.md', reason: 'file_too_large' },
  ]);
  const updated = new Blob(['# Updated']);
  assert.equal(await writeBackFileItem(launched.files[0], updated), true);
  assert.equal(writtenBlob, updated);

  await assert.rejects(
    () => consumerFn({ files: [], targetURL: 'https://evil.example/open' }),
    { code: 'PWA_CAP_CROSS_ORIGIN_LAUNCH' },
  );

  // Picker cancellation does not trigger fallback; recoverable SecurityError falls back cleanly.
  let fallbackCalls = 0;
  const cancelled = await openFilesWithFallback({
    host: { showOpenFilePicker() { throw new DOMException('User cancelled', 'AbortError'); } },
    fallbackFiles: () => { fallbackCalls++; return []; },
  });
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.source, 'picker');
  assert.equal(fallbackCalls, 0);

  const recovered = await openFilesWithFallback({
    host: { showOpenFilePicker() { throw new DOMException('Blocked', 'SecurityError'); } },
    fallbackFiles: () => [new File(['a,b\n1,2'], 'table.csv', { type: 'text/csv' })],
    accept: ['.csv'],
  });
  assert.equal(recovered.cancelled, false);
  assert.equal(recovered.source, 'fallback');
  assert.equal(recovered.files.length, 1);
  assert.equal(recovered.files[0].name, 'table.csv');
});

test('shareWithFallback and consumeShareTarget bridge cleanly with createPageCaptureStore', async () => {
  let sharedPayload = null;
  const shared = await shareWithFallback(
    { title: 'Spec', text: 'Read this', url: 'https://example.test/spec' },
    { host: { navigator: { canShare: () => true, share: async data => { sharedPayload = data; } } } },
  );
  assert.equal(shared, 'shared');
  assert.equal(sharedPayload.url, 'https://example.test/spec');

  const aborted = await shareWithFallback(
    { url: 'https://example.test/spec' },
    {
      host: { navigator: { share: async () => { throw new DOMException('', 'AbortError'); } } },
      fallback: () => { assert.fail('AbortError must not trigger fallback'); },
    },
  );
  assert.equal(aborted, '');

  let fallbackUrl = '';
  const fellBack = await shareWithFallback(
    { url: 'https://example.test/spec' },
    { host: {}, fallback: data => { fallbackUrl = data.url; } },
  );
  assert.equal(fellBack, 'fallback');
  assert.equal(fallbackUrl, 'https://example.test/spec');

  const store = createPageCaptureStore({ maxBytes: 4096 });
  const getIntake = await consumeShareTarget('?title=Shared+Doc&text=Check+https%3A%2F%2Fexample.test%2Fpost+now', {
    pageCaptureStore: store,
  });
  assert.equal(getIntake.url, 'https://example.test/post');
  assert.ok(getIntake.stagedCapture);
  const consumed = store.consume(getIntake.stagedCapture.requestUrl);
  assert.equal(consumed.sourceUrl, 'https://example.test/post');
  assert.match(consumed.html, /Check https:\/\/example\.test\/post now/);

  const form = new FormData();
  form.set('title', 'Diagram');
  form.set('text', 'Attached markdown');
  form.set('url', 'https://example.test/diagram');
  form.append('files', new File(['# Graph'], 'graph.md', { type: 'text/markdown' }));
  const postIntake = await consumeShareTarget(form, { pageCaptureStore: store, accept: ['.md'] });
  assert.equal(postIntake.files.length, 1);
  assert.equal(postIntake.files[0].name, 'graph.md');
  assert.equal(store.consume(postIntake.stagedCapture.requestUrl).sourceUrl, 'https://example.test/diagram');
});

test('createInputModeTracker applies O(1) timestamp hysteresis with zero timers', () => {
  let clock = 1_000;
  const tracker = createInputModeTracker({ initialMode: 'gamepad', hysteresisMs: 5_000, now: () => clock });
  assert.equal(tracker.state().mode, 'gamepad');
  assert.equal(tracker.state().acceptsAllInputs, true);

  // Instant upward promotion: gamepad -> keyboard -> touch -> pen
  assert.equal(tracker.observe({ type: 'keydown', key: 'ArrowUp' }, (clock = 1_100)).mode, 'keyboard');
  assert.equal(tracker.observe({ type: 'pointerdown', pointerType: 'touch' }, (clock = 1_200)).mode, 'touch');
  assert.equal(tracker.observe({ type: 'pointerdown', pointerType: 'pen' }, (clock = 1_300)).mode, 'pen');
  assert.equal(tracker.state().pointerType, 'pen');

  // Simultaneous keyboard/gamepad events within 5,000ms do NOT flicker UI away from pen/touch
  assert.equal(tracker.observe({ type: 'keydown', key: 'n' }, (clock = 4_000)).mode, 'pen');
  assert.equal(tracker.observe({ type: 'gamepad' }, (clock = 6_299)).mode, 'pen');

  // After >= 5,000ms without touch/pen (1,300 + 5,000 = 6,300), keyboard steps down cleanly
  assert.equal(tracker.observe({ type: 'keydown', key: 'Enter' }, (clock = 6_300)).mode, 'keyboard');
  // Gamepad still waits 5,000ms after the 6,300 keyboard event
  assert.equal(tracker.observe({ type: 'gamepad' }, (clock = 10_000)).mode, 'keyboard');
  assert.equal(tracker.observe({ type: 'gamepad' }, (clock = 11_300)).mode, 'gamepad');
});

test('readManagedConfiguration filters requested keys, freezes result, and returns null when unmanaged', async () => {
  assert.equal(await readManagedConfiguration(['DisableLoginOptions'], {}), null);
  assert.equal(await readManagedConfiguration(['DisableLoginOptions'], {
    managed: { async getManagedConfiguration() { throw new DOMException('Not managed', 'NotAllowedError'); } },
  }), null);

  const config = await readManagedConfiguration(['DisableLoginOptions', 'DefaultView'], {
    managed: {
      async getManagedConfiguration() {
        return { DisableLoginOptions: ['email'], UnrequestedSecret: 'ignored' };
      },
    },
  });
  assert.deepEqual(config, { DisableLoginOptions: ['email'] });
  assert.ok(Object.isFrozen(config));
  assert.ok(Object.isFrozen(config.DisableLoginOptions));
});

test('web/app-capabilities manifest schemaDigest and resolver routes verify offline', async () => {
  const { schemaDigest, revision, ...schema } = webAppCapabilitiesManifest;
  assert.equal(createHash('sha256').update(JSON.stringify(schema)).digest('hex'), schemaDigest);
  const entry = createWebAppCapabilitiesEntry({}, { revision: 'b'.repeat(40) });
  const resolver = createResolver([entry]);
  const [discovered] = resolver.discover(['web-standard-runtime', 'browser-dom', 'web-share']);
  assert.equal(discovered.routes.find(r => r.route === 'host-facts').available, true);
  assert.equal(discovered.routes.find(r => r.route === 'share').available, true);
  assert.deepEqual(discovered.routes.find(r => r.route === 'file-launch').missing, ['file-handling-launch-queue']);
  const invoked = await resolver.invoke(
    {
      ...entry.manifest,
      route: 'host-facts',
      required: ['host-fact-discovery'],
      acceptedLosses: [...entry.manifest.losses],
    },
    { host: { isSecureContext: true } },
    'local-grant',
  );
  assert.equal(invoked.ok, true);
  assert.ok(invoked.native.includes('secure-context'));
});
