import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import test from 'node:test';
import { createResolver, validateManifest } from '../resolver.mjs';
import * as cws from '../connectors/chrome-web-store.mjs';

const {
  chromeWebStore,
  buildChromeWebStoreDetailUrl,
  parseChromeWebStoreUrl,
  buildChromeWebStoreConsoleUrl,
  validateChromeWebStoreListing,
  formatChromeWebStoreItemName,
  parseChromeWebStoreItemName,
  buildChromeWebStoreUploadRequest,
  projectChromeWebStoreUploadResponse,
  buildChromeWebStoreFetchStatusRequest,
  projectChromeWebStoreStatusResponse,
  buildChromeWebStorePublishRequest,
  projectChromeWebStorePublishResponse,
  buildChromeWebStoreCancelSubmissionRequest,
  projectChromeWebStoreCancelSubmissionResponse,
  buildChromeWebStoreSetDeployPercentageRequest,
  projectChromeWebStoreSetDeployPercentageResponse,
  createChromeWebStoreClient,
  chromeWebStoreManifest,
  createChromeWebStoreManifest,
  createChromeWebStoreEntry,
} = cws;

const PUB = 'pub-0123456789';
const ITEM = 'abcdefghijklmnopabcdefghijklmnop';
const ITEM_ALT = 'ponmlkjihgfedcbaponmlkjihgfedcba';
const NAME = `publishers/${PUB}/items/${ITEM}`;
const SAMPLE_ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
const SAMPLE_CRX = new Uint8Array([0x43, 0x72, 0x32, 0x34, 3, 0, 0, 0]);

function expectCode(fn, code) {
  assert.throws(fn, err => err instanceof Error && err.code === code && err.message === code);
}

async function expectRejectCode(promise, code) {
  await assert.rejects(promise, err => err instanceof Error && err.code === code && err.message === code);
}

test('connector is portable Web-standard JS with frozen v2 metadata and matching TypeScript declarations', () => {
  const jsSource = readFileSync(new URL('../connectors/chrome-web-store.mjs', import.meta.url), 'utf8');
  const dtsSource = readFileSync(new URL('../connectors/chrome-web-store.d.mts', import.meta.url), 'utf8');
  assert.doesNotMatch(jsSource, /\bnode:/);
  assert.doesNotMatch(jsSource, /browser-extension/);
  assert.doesNotMatch(jsSource, /\r/);
  assert.doesNotMatch(dtsSource, /\r/);
  const declaredValueExports = [...dtsSource.matchAll(/^export\s+(?:const|function)\s+([A-Za-z0-9_]+)\b/gm)]
    .map(m => m[1])
    .sort();
  assert.deepEqual(declaredValueExports, Object.keys(cws).sort());

  assert.ok(Object.isFrozen(chromeWebStore));
  assert.ok(Object.isFrozen(chromeWebStore.scopes));
  assert.ok(Object.isFrozen(chromeWebStore.categories));
  assert.equal(chromeWebStore.storeOrigin, 'https://chromewebstore.google.com');
  assert.equal(chromeWebStore.legacyStoreOrigin, 'https://chrome.google.com');
  assert.equal(chromeWebStore.devConsoleOrigin, 'https://chrome.google.com/webstore/devconsole');
  assert.equal(chromeWebStore.apiOrigin, 'https://chromewebstore.googleapis.com');
  assert.equal(chromeWebStore.apiVersion, 'v2');
  assert.equal(chromeWebStore.v1SunsetDate, '2026-10-15');
  assert.equal(chromeWebStore.apiCallCostUsd, 0);
  assert.equal(chromeWebStore.consoleRegistrationFeeUsd, 5);
  assert.equal(chromeWebStore.supportsCreateItemViaApi, false);
  assert.equal(chromeWebStore.supportsVisibilityChangeViaApi, false);
  assert.equal(chromeWebStore.categories.length, 11);
});

test('detail and legacy store URLs canonicalize cleanly and fail closed on unsafe inputs', () => {
  const slugged = buildChromeWebStoreDetailUrl({
    itemId: ITEM,
    slug: 'agentic-clipper',
    hl: 'en-US',
    utm: { source: 'docs', medium: 'referral', campaign: 'mv3-launch', content: 'hero', term: 'clipper' },
    authuser: 2,
  });
  assert.equal(
    slugged,
    `https://chromewebstore.google.com/detail/agentic-clipper/${ITEM}` +
      '?hl=en-US&utm_source=docs&utm_medium=referral&utm_campaign=mv3-launch&utm_content=hero&utm_term=clipper&authuser=2'
  );
  assert.equal(buildChromeWebStoreDetailUrl({ itemId: ITEM }), `https://chromewebstore.google.com/detail/${ITEM}`);

  const parsedModern = parseChromeWebStoreUrl(slugged);
  assert.equal(parsedModern.itemId, ITEM);
  assert.equal(parsedModern.slug, 'agentic-clipper');
  assert.equal(parsedModern.isLegacyHost, false);
  assert.equal(parsedModern.canonicalUrl, slugged);
  assert.equal(parsedModern.query.utm_campaign, 'mv3-launch');

  const parsedLegacy = parseChromeWebStoreUrl(
    `https://chrome.google.com/webstore/detail/agentic-clipper/${ITEM}?hl=ja&authuser=ops@example.com`
  );
  assert.equal(parsedLegacy.isLegacyHost, true);
  assert.equal(parsedLegacy.slug, 'agentic-clipper');
  assert.equal(
    parsedLegacy.canonicalUrl,
    `https://chromewebstore.google.com/detail/agentic-clipper/${ITEM}?hl=ja&authuser=ops%40example.com`
  );
  assert.equal(parseChromeWebStoreUrl(`https://chrome.google.com/webstore/detail/${ITEM}`).slug, null);

  expectCode(() => buildChromeWebStoreDetailUrl({ itemId: 'q'.repeat(32) }), 'CWS_INVALID_ITEM_ID');
  expectCode(() => buildChromeWebStoreDetailUrl({ itemId: ITEM, slug: 'Bad_Slug' }), 'CWS_INVALID_URL');
  expectCode(() => buildChromeWebStoreDetailUrl({ itemId: ITEM, hl: 'en_US' }), 'CWS_INVALID_INPUT');
  expectCode(() => buildChromeWebStoreDetailUrl({ itemId: ITEM, utm: { unknown: 'x' } }), 'CWS_INVALID_INPUT');
  expectCode(() => buildChromeWebStoreDetailUrl({ itemId: ITEM, authuser: 100 }), 'CWS_INVALID_INPUT');

  for (const badUrl of [
    `http://chromewebstore.google.com/detail/${ITEM}`,
    `https://user:pass@chromewebstore.google.com/detail/${ITEM}`,
    `https://chromewebstore.google.com:8443/detail/${ITEM}`,
    `https://chromewebstore.google.com/detail/${ITEM}#install`,
    `https://chromewebstore.google.com/detail/${ITEM}?foo=bar`,
    `https://chromewebstore.google.com/detail/${ITEM}?hl=en&hl=fr`,
    `https://chromewebstore.google.com/detail//${ITEM}`,
    `https://www.googleapis.com/chromewebstore/v1.1/items/${ITEM}`,
    `https://example.com/detail/${ITEM}`,
  ]) {
    expectCode(() => parseChromeWebStoreUrl(badUrl), 'CWS_INVALID_URL');
  }
  expectCode(() => parseChromeWebStoreUrl(`https://chromewebstore.google.com/detail/${'z'.repeat(32)}`), 'CWS_INVALID_ITEM_ID');
});

test('Developer Console URL builder supports dashboard routes and blocks $5 paid registration', () => {
  assert.equal(buildChromeWebStoreConsoleUrl(), 'https://chrome.google.com/webstore/devconsole');
  assert.equal(buildChromeWebStoreConsoleUrl({ publisherId: PUB }), `https://chrome.google.com/webstore/devconsole/${PUB}`);
  assert.equal(
    buildChromeWebStoreConsoleUrl({ publisherId: PUB, itemId: ITEM }),
    `https://chrome.google.com/webstore/devconsole/${PUB}/${ITEM}/edit`
  );
  for (const section of ['package', 'listing', 'privacy', 'distribution', 'analytics']) {
    assert.equal(
      buildChromeWebStoreConsoleUrl({ publisherId: PUB, itemId: ITEM, section }),
      `https://chrome.google.com/webstore/devconsole/${PUB}/${ITEM}/edit/${section}`
    );
  }
  expectCode(() => buildChromeWebStoreConsoleUrl({ section: 'register' }), 'CWS_PAID_REGISTRATION_DISALLOWED');
  expectCode(() => buildChromeWebStoreConsoleUrl({ publisherId: 'register' }), 'CWS_PAID_REGISTRATION_DISALLOWED');
  expectCode(() => buildChromeWebStoreConsoleUrl({ publisherId: PUB, itemId: ITEM, section: 'register' }), 'CWS_PAID_REGISTRATION_DISALLOWED');
  expectCode(() => buildChromeWebStoreConsoleUrl({ itemId: ITEM }), 'CWS_INVALID_INPUT');
  expectCode(() => buildChromeWebStoreConsoleUrl({ publisherId: PUB, section: 'privacy' }), 'CWS_INVALID_INPUT');
  expectCode(() => buildChromeWebStoreConsoleUrl({ publisherId: PUB, itemId: ITEM, section: 'billing' }), 'CWS_INVALID_INPUT');
});

test('validateChromeWebStoreListing audits copy, dimensions, justifications, privacy URL, and Limited Use', () => {
  const validBase = {
    name: 'Agentic Tab Organizer',
    manifestName: 'Agentic Tab Organizer',
    shortDescription: 'Group and search open research tabs from one keyboard palette.',
    detailedDescription: 'Organize active research tabs into named workspaces with instant local search.',
    category: 'Productivity',
    singlePurpose: 'Groups and searches open browser tabs on user command.',
    storeIcon: { width: 128, height: 128, format: 'png' },
    screenshots: [{ width: 1280, height: 800, format: 'png' }, { width: 640, height: 400, format: 'jpeg' }],
    smallPromoTile: { width: 440, height: 280, format: 'png' },
    marqueePromoTile: { width: 1400, height: 560, format: 'png' },
    requestedPermissions: ['tabs', 'storage'],
    permissionJustifications: {
      tabs: 'Reads tab titles and URLs when the user opens the palette to filter open tabs.',
      storage: 'Saves user-created workspace labels locally on the device.',
    },
    privacyPolicyUrl: 'https://example.com/privacy',
    dataCollected: ['browsingActivity'],
    limitedUseCertified: true,
  };
  const okReport = validateChromeWebStoreListing(validBase);
  assert.deepEqual(okReport, { ok: true, errors: [], warnings: [] });

  const localOnly = validateChromeWebStoreListing({
    name: 'Local Timer',
    shortDescription: 'Simple offline Pomodoro timer.',
    detailedDescription: 'Runs a countdown badge locally without reading page data.',
    category: 'Productivity',
    singlePurpose: 'Displays a local countdown timer in the toolbar.',
    storeIcon: { width: 128, height: 128, format: 'png' },
    screenshots: [{ width: 1280, height: 800 }],
    requestedPermissions: ['alarms'],
    permissionJustifications: { alarms: 'Fires periodic timer ticks while the service worker sleeps.' },
  });
  assert.equal(localOnly.ok, true);

  const failing = validateChromeWebStoreListing({
    ...validBase,
    manifestName: 'Different Name',
    shortDescription: 'x'.repeat(133),
    detailedDescription: 'Mentions manifest_version and service_worker internals.',
    category: 'Unknown',
    storeIcon: { width: 128, height: 128, format: 'svg' },
    screenshots: [{ width: 800, height: 600 }],
    smallPromoTile: { width: 400, height: 280 },
    requestedPermissions: ['cookies', '<all_urls>'],
    permissionJustifications: { cookies: 'needed to work' },
    privacyPolicyUrl: 'http://example.com/privacy',
    usesStorageSync: true,
    dataCollected: [],
    limitedUseCertified: false,
  });
  assert.equal(failing.ok, false);
  for (const needle of [
    'manifestName', 'shortDescription', 'category', 'storeIcon', 'screenshots',
    'smallPromoTile', 'cookies', '<all_urls>', 'privacyPolicyUrl', 'limitedUseCertified',
  ]) {
    assert.ok(failing.errors.some(err => err.includes(needle)), `expected error mentioning ${needle}`);
  }
  assert.ok(failing.warnings.some(w => w.includes('<all_urls>')));
  assert.ok(failing.warnings.some(w => w.includes('usesStorageSync')));
  assert.ok(failing.warnings.some(w => w.includes('detailedDescription')));

  expectCode(() => validateChromeWebStoreListing(null), 'CWS_INVALID_LISTING');
  expectCode(() => validateChromeWebStoreListing({ ...validBase, unexpected: true }), 'CWS_INVALID_LISTING');
});

test('offline API v2 builders and projectors enforce schemas, magic bytes, and rollout invariants', () => {
  assert.equal(formatChromeWebStoreItemName(PUB, ITEM), NAME);
  assert.deepEqual(parseChromeWebStoreItemName(NAME), { name: NAME, publisherId: PUB, itemId: ITEM });
  expectCode(() => parseChromeWebStoreItemName('items/' + ITEM), 'CWS_INVALID_INPUT');
  expectCode(() => formatChromeWebStoreItemName('bad/pub', ITEM), 'CWS_INVALID_PUBLISHER_ID');
  expectCode(() => formatChromeWebStoreItemName(PUB, 'bad-id'), 'CWS_INVALID_ITEM_ID');

  const mutableZip = SAMPLE_ZIP.slice();
  const uploadZip = buildChromeWebStoreUploadRequest({ publisherId: PUB, itemId: ITEM, body: mutableZip });
  mutableZip[0] = 0;
  assert.equal(uploadZip.body[0], 0x50);
  assert.equal(uploadZip.method, 'POST');
  assert.equal(uploadZip.url, `https://chromewebstore.googleapis.com/upload/v2/${NAME}:upload?uploadType=media`);
  assert.equal(uploadZip.headers['Content-Type'], 'application/zip');
  assert.equal(uploadZip.headers['Content-Length'], '8');
  assert.equal(uploadZip.requiredScope, chromeWebStore.scopes.readWrite);

  const uploadCrx = buildChromeWebStoreUploadRequest({ publisherId: PUB, itemId: ITEM, body: SAMPLE_CRX, format: 'crx' });
  assert.equal(uploadCrx.headers['Content-Type'], 'application/x-chrome-extension');
  expectCode(() => buildChromeWebStoreUploadRequest({ publisherId: PUB, itemId: ITEM, body: SAMPLE_CRX, format: 'zip' }), 'CWS_INVALID_PACKAGE');
  expectCode(() => buildChromeWebStoreUploadRequest({ publisherId: PUB, itemId: ITEM, body: new Uint8Array(0) }), 'CWS_INVALID_PACKAGE');

  assert.deepEqual(
    projectChromeWebStoreUploadResponse({ name: NAME, itemId: ITEM, crxVersion: '1.2.0', uploadState: 'SUCCEEDED' }, { publisherId: PUB, itemId: ITEM }),
    { name: NAME, publisherId: PUB, itemId: ITEM, uploadState: 'SUCCEEDED', crxVersion: '1.2.0', asyncPending: false }
  );
  assert.deepEqual(
    projectChromeWebStoreUploadResponse({ name: NAME, itemId: ITEM, uploadState: 'IN_PROGRESS' }),
    { name: NAME, publisherId: PUB, itemId: ITEM, uploadState: 'IN_PROGRESS', crxVersion: null, asyncPending: true }
  );
  expectCode(() => projectChromeWebStoreUploadResponse({ name: NAME, itemId: ITEM_ALT, uploadState: 'SUCCEEDED' }), 'CWS_INVALID_RESPONSE');

  const fetchReq = buildChromeWebStoreFetchStatusRequest({ publisherId: PUB, itemId: ITEM });
  assert.equal(fetchReq.method, 'GET');
  assert.equal(fetchReq.url, `https://chromewebstore.googleapis.com/v2/${NAME}:fetchStatus`);
  assert.equal(fetchReq.requiredScope, chromeWebStore.scopes.readOnly);
  assert.equal(fetchReq.mutating, false);

  const fullStatus = projectChromeWebStoreStatusResponse({
    name: NAME,
    itemId: ITEM,
    publicKey: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A',
    publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ deployPercentage: 25, crxVersion: '1.1.0' }] },
    submittedItemRevisionStatus: { state: 'STAGED', distributionChannels: [{ deployPercentage: 50, crxVersion: '1.2.0' }] },
    lastAsyncUploadState: 'SUCCEEDED',
    takenDown: false,
    warned: true,
  });
  assert.equal(fullStatus.publishedItemRevisionStatus.distributionChannels[0].deployPercentage, 25);
  assert.equal(fullStatus.submittedItemRevisionStatus.state, 'STAGED');
  assert.equal(fullStatus.warned, true);

  const unpublishedStatus = projectChromeWebStoreStatusResponse({ name: NAME, itemId: ITEM });
  assert.equal(unpublishedStatus.publishedItemRevisionStatus, null);
  assert.equal(unpublishedStatus.submittedItemRevisionStatus, null);
  assert.equal(unpublishedStatus.lastAsyncUploadState, null);
  assert.equal(unpublishedStatus.publicKey, null);

  assert.equal(buildChromeWebStorePublishRequest({ publisherId: PUB, itemId: ITEM }).body, '{}');
  const stagedPub = buildChromeWebStorePublishRequest({
    publisherId: PUB, itemId: ITEM, publishType: 'STAGED_PUBLISH', deployPercentage: 10, skipReview: true, blockOnWarnings: true,
  });
  assert.deepEqual(JSON.parse(stagedPub.body), {
    publishType: 'STAGED_PUBLISH',
    deployInfos: [{ deployPercentage: 10 }],
    skipReview: true,
    blockOnWarnings: true,
  });
  expectCode(() => buildChromeWebStorePublishRequest({
    publisherId: PUB, itemId: ITEM, deployPercentage: 10, deployInfos: [{ deployPercentage: 10 }],
  }), 'CWS_INVALID_INPUT');

  const pubResult = projectChromeWebStorePublishResponse({
    name: NAME, itemId: ITEM, state: 'PENDING_REVIEW',
    warningInfo: { warnings: [{ reason: 'BROAD_HOST', description: 'Host scrutiny' }] },
  });
  assert.equal(pubResult.state, 'PENDING_REVIEW');
  assert.deepEqual(pubResult.warnings, [{ reason: 'BROAD_HOST', description: 'Host scrutiny' }]);

  const cancelReq = buildChromeWebStoreCancelSubmissionRequest({ publisherId: PUB, itemId: ITEM });
  assert.equal(cancelReq.url, `https://chromewebstore.googleapis.com/v2/${NAME}:cancelSubmission`);
  assert.deepEqual(projectChromeWebStoreCancelSubmissionResponse({}), {});
  expectCode(() => projectChromeWebStoreCancelSubmissionResponse({ extra: 1 }), 'CWS_INVALID_RESPONSE');

  const rolloutReq = buildChromeWebStoreSetDeployPercentageRequest({
    publisherId: PUB, itemId: ITEM, deployPercentage: 50, currentDeployPercentage: 25, sevenDayActiveUsers: 10_001,
  });
  assert.equal(rolloutReq.url, `https://chromewebstore.googleapis.com/v2/${NAME}:setPublishedDeployPercentage`);
  assert.deepEqual(JSON.parse(rolloutReq.body), { deployPercentage: 50 });
  assert.deepEqual(projectChromeWebStoreSetDeployPercentageResponse({}), {});
  expectCode(() => buildChromeWebStoreSetDeployPercentageRequest({
    publisherId: PUB, itemId: ITEM, deployPercentage: 25, currentDeployPercentage: 25,
  }), 'CWS_NON_MONOTONIC_ROLLOUT');
  expectCode(() => buildChromeWebStoreSetDeployPercentageRequest({
    publisherId: PUB, itemId: ITEM, deployPercentage: 10, currentDeployPercentage: 25,
  }), 'CWS_NON_MONOTONIC_ROLLOUT');
  expectCode(() => buildChromeWebStoreSetDeployPercentageRequest({
    publisherId: PUB, itemId: ITEM, deployPercentage: 50, sevenDayActiveUsers: 10_000,
  }), 'CWS_ROLLOUT_INELIGIBLE_ACTIVE_USERS');
});

test('createChromeWebStoreClient enforces mutation confirmation, atomic $0 grant, scopes, and all 5 endpoints', async () => {
  const nowMs = 1_760_000_000_000;
  const effects = [], calls = [];
  const makeGrant = (effect, scopes = [chromeWebStore.scopes.readWrite]) => ({
    effect,
    freeTier: true,
    providerHardCapUsd: 0,
    reservedCalls: 1,
    expiresAt: nowMs + 15_000,
    bearerToken: 'ya29.cws-token_01',
    scopes,
  });

  const client = createChromeWebStoreClient({
    publisherId: PUB,
    allowedItemIds: [ITEM],
    allowMutations: true,
    now: () => nowMs,
    reserve(effect) {
      assert.ok(Object.isFrozen(effect));
      effects.push(effect);
      return makeGrant(effect, effect.operation === 'fetchStatus' ? [chromeWebStore.scopes.readOnly] : [chromeWebStore.scopes.readWrite]);
    },
    async fetchImpl(url, init) {
      calls.push({ url, init });
      assert.equal(init.redirect, 'error');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.cache, 'no-store');
      assert.equal(init.headers.Authorization, 'Bearer ya29.cws-token_01');
      if (url.endsWith(':fetchStatus')) return Response.json({ name: NAME, itemId: ITEM, lastAsyncUploadState: 'NOT_FOUND' });
      if (url.includes(':upload')) return Response.json({ name: NAME, itemId: ITEM, crxVersion: '2.0.0', uploadState: 'SUCCEEDED' });
      if (url.endsWith(':publish')) return Response.json({ name: NAME, itemId: ITEM, state: 'STAGED' });
      return Response.json({});
    },
  });

  const status = await client.fetchStatus({ itemId: ITEM });
  assert.equal(status.lastAsyncUploadState, 'NOT_FOUND');
  const uploaded = await client.upload({ itemId: ITEM, body: SAMPLE_ZIP }, { confirmMutation: true });
  assert.equal(uploaded.crxVersion, '2.0.0');
  const published = await client.publish({ itemId: ITEM, publishType: 'STAGED_PUBLISH' }, { confirmMutation: true });
  assert.equal(published.state, 'STAGED');
  assert.deepEqual(await client.cancelSubmission({ itemId: ITEM }, { confirmMutation: true }), {});
  assert.deepEqual(await client.setPublishedDeployPercentage(
    { itemId: ITEM, deployPercentage: 75, currentDeployPercentage: 25, sevenDayActiveUsers: 25_000 },
    { confirmMutation: true }
  ), {});
  assert.deepEqual(effects.map(e => e.operation), [
    'fetchStatus', 'upload', 'publish', 'cancelSubmission', 'setPublishedDeployPercentage',
  ]);
  assert.equal(calls.length, 5);

  let reservedCount = 0;
  const readOnlyClient = createChromeWebStoreClient({
    publisherId: PUB,
    allowedItemIds: [ITEM],
    allowMutations: false,
    now: () => nowMs,
    reserve(effect) { reservedCount++; return makeGrant(effect); },
    fetchImpl() { assert.fail('must not fetch'); },
  });
  await expectRejectCode(readOnlyClient.upload({ itemId: ITEM, body: SAMPLE_ZIP }, { confirmMutation: true }), 'CWS_MUTATION_NOT_CONFIRMED');
  await expectRejectCode(client.publish({ itemId: ITEM }), 'CWS_MUTATION_NOT_CONFIRMED');
  await expectRejectCode(client.fetchStatus({ itemId: ITEM_ALT }), 'CWS_SCOPE_INSUFFICIENT');
  await expectRejectCode(client.fetchStatus({ publisherId: 'other-pub', itemId: ITEM }), 'CWS_INVALID_PUBLISHER_ID');
  assert.equal(reservedCount, 0);

  for (const [override, code] of [
    [{ effect: {} }, 'CWS_GRANT_INVALID'],
    [{ reservedCalls: 2 }, 'CWS_GRANT_INVALID'],
    [{ expiresAt: nowMs }, 'CWS_GRANT_INVALID'],
    [{ bearerToken: 'bad token' }, 'CWS_GRANT_INVALID'],
    [{ freeTier: false }, 'CWS_COST_UNPROVEN'],
    [{ providerHardCapUsd: 5 }, 'CWS_COST_UNPROVEN'],
    [{ costUsd: 0.01 }, 'CWS_COST_UNPROVEN'],
    [{ scopes: [] }, 'CWS_SCOPE_INSUFFICIENT'],
  ]) {
    let dispatched = 0;
    const badClient = createChromeWebStoreClient({
      publisherId: PUB,
      allowMutations: true,
      now: () => nowMs,
      reserve: effect => ({ ...makeGrant(effect), ...override }),
      fetchImpl() { dispatched++; },
    });
    await expectRejectCode(badClient.fetchStatus({ itemId: ITEM }), code);
    assert.equal(dispatched, 0);
  }

  const roGrantClient = createChromeWebStoreClient({
    publisherId: PUB,
    allowMutations: true,
    now: () => nowMs,
    reserve: effect => makeGrant(effect, [chromeWebStore.scopes.readOnly]),
    fetchImpl() { assert.fail('readonly scope must not dispatch upload'); },
  });
  await expectRejectCode(roGrantClient.upload({ itemId: ITEM, body: SAMPLE_ZIP }, { confirmMutation: true }), 'CWS_SCOPE_INSUFFICIENT');

  let sharedGrant;
  let concurrentFetches = 0;
  const replayGuardClient = createChromeWebStoreClient({
    publisherId: PUB,
    now: () => nowMs,
    reserve(effect) {
      sharedGrant ??= makeGrant(effect);
      return sharedGrant;
    },
    fetchImpl() {
      concurrentFetches++;
      return Response.json({ name: NAME, itemId: ITEM });
    },
  });
  const [firstCall, replayedCall] = await Promise.allSettled([
    replayGuardClient.fetchStatus({ itemId: ITEM }),
    replayGuardClient.fetchStatus({ itemId: ITEM }),
  ]);
  assert.equal(firstCall.status, 'fulfilled');
  assert.equal(replayedCall.status, 'rejected');
  assert.equal(replayedCall.reason.code, 'CWS_GRANT_INVALID');
  assert.equal(concurrentFetches, 1);
});

test('transport enforces byte caps, HTTP/JSON checks, cancellation, and redirect refusal on loopback', async t => {
  const nowMs = Date.now();
  const grantFor = effect => ({
    effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
    expiresAt: nowMs + 20_000, bearerToken: 'token-ok', scopes: [chromeWebStore.scopes.readWrite],
  });

  const oversizedHeaderClient = createChromeWebStoreClient({
    publisherId: PUB,
    reserve: grantFor,
    fetchImpl: () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': '480001' } }),
  });
  await expectRejectCode(oversizedHeaderClient.fetchStatus({ itemId: ITEM }), 'CWS_RESPONSE_TOO_LARGE');

  const oversizedStreamClient = createChromeWebStoreClient({
    publisherId: PUB,
    reserve: grantFor,
    fetchImpl: () => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(300_000).fill(0x20));
          controller.enqueue(new Uint8Array(180_001).fill(0x20));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  await expectRejectCode(oversizedStreamClient.fetchStatus({ itemId: ITEM }), 'CWS_RESPONSE_TOO_LARGE');

  const htmlClient = createChromeWebStoreClient({
    publisherId: PUB,
    reserve: grantFor,
    fetchImpl: () => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  });
  await expectRejectCode(htmlClient.fetchStatus({ itemId: ITEM }), 'CWS_INVALID_RESPONSE');

  const httpErrClient = createChromeWebStoreClient({
    publisherId: PUB,
    reserve: grantFor,
    fetchImpl: () => new Response('{}', { status: 429, headers: { 'content-type': 'application/json' } }),
  });
  await assert.rejects(httpErrClient.fetchStatus({ itemId: ITEM }), err => err.code === 'CWS_HTTP_ERROR' && err.status === 429);

  const ac = new AbortController();
  let reserveCalls = 0;
  const abortClient = createChromeWebStoreClient({
    publisherId: PUB,
    reserve(effect) { reserveCalls++; ac.abort(); return grantFor(effect); },
    fetchImpl() { assert.fail('aborted call must not fetch'); },
  });
  await assert.rejects(abortClient.fetchStatus({ itemId: ITEM }, { signal: ac.signal }), { name: 'AbortError' });
  await assert.rejects(abortClient.fetchStatus({ itemId: ITEM }, { signal: ac.signal }), { name: 'AbortError' });
  assert.equal(reserveCalls, 1);

  let serverMode = 'ok';
  const server = createServer((req, res) => {
    if (serverMode === 'redirect') {
      res.writeHead(307, { location: 'http://127.0.0.1:1/other' }).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name: NAME, itemId: ITEM }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const loopbackOrigin = `http://127.0.0.1:${server.address().port}`;
  const loopbackClient = createChromeWebStoreClient({
    publisherId: PUB,
    reserve: grantFor,
    fetchImpl(url, init) {
      return fetch(url.replace(chromeWebStore.apiOrigin, loopbackOrigin), init);
    },
  });
  assert.equal((await loopbackClient.fetchStatus({ itemId: ITEM })).itemId, ITEM);
  serverMode = 'redirect';
  await expectRejectCode(loopbackClient.fetchStatus({ itemId: ITEM }), 'CWS_TRANSPORT_FAILED');
});

test('chromeWebStoreManifest and createChromeWebStoreEntry integrate cleanly with resolver.mjs', async () => {
  assert.equal(validateManifest(chromeWebStoreManifest).id, 'extension/chrome-web-store');
  const { schemaDigest, revision, ...schema } = chromeWebStoreManifest;
  assert.equal(createHash('sha256').update(JSON.stringify(schema)).digest('hex'), schemaDigest);
  assert.match(revision, /^[a-f0-9]{40}$/);

  const customRev = 'a'.repeat(40);
  const entry = createChromeWebStoreEntry({}, { revision: customRev });
  assert.equal(entry.manifest.revision, customRev);
  const resolver = createResolver([entry]);

  const discovered = resolver.discover(['cws-v2-contract']);
  assert.equal(discovered.length, 1);
  assert.deepEqual(discovered[0].configuredRoutes, ['offline']);
  assert.deepEqual(discovered[0].routes, [
    { route: 'offline', available: true, missing: [] },
    { route: 'api', available: false, missing: ['cws-oauth-reservation', 'zero-cost-cap'] },
  ]);

  const basePlan = {
    ...entry.manifest,
    route: 'offline',
    required: ['store-url', 'api-v2-publish'],
    acceptedLosses: [...entry.manifest.losses],
  };
  const invokedUrl = await resolver.invoke(basePlan, { action: 'detailUrl', input: { itemId: ITEM, slug: 'demo-ext' } });
  assert.equal(invokedUrl.ok, true);
  assert.equal(invokedUrl.native, `https://chromewebstore.google.com/detail/demo-ext/${ITEM}`);

  const invokedPub = await resolver.invoke(basePlan, {
    action: 'buildPublish',
    input: { publisherId: PUB, itemId: ITEM, publishType: 'DEFAULT_PUBLISH' },
  });
  assert.equal(invokedPub.ok, true);
  assert.equal(invokedPub.native.url, `https://chromewebstore.googleapis.com/v2/${NAME}:publish`);

  assert.deepEqual(await resolver.invoke({ ...basePlan, route: 'api' }), { ok: false, reason: 'not_configured' });
  assert.deepEqual(await resolver.invoke({ ...basePlan, acceptedLosses: [] }), { ok: false, reason: 'unapproved_loss' });
  assert.deepEqual(await resolver.invoke({ ...basePlan, required: ['create-item'] }), { ok: false, reason: 'missing_feature' });
  assert.deepEqual(await resolver.invoke({ ...basePlan, revision: '0'.repeat(40) }), { ok: false, reason: 'stale_pin' });

  const nonZeroEntry = createChromeWebStoreEntry({ offline: { costUsd: 5, invoke: () => null } });
  const badResolver = createResolver([nonZeroEntry]);
  assert.deepEqual(await badResolver.invoke({
    ...nonZeroEntry.manifest,
    route: 'offline',
    required: [],
    acceptedLosses: [...nonZeroEntry.manifest.losses],
  }), { ok: false, reason: 'cost_or_locality_unknown' });

  await expectRejectCode(resolver.invoke(basePlan, { action: 'createItem', input: {} }), 'CWS_UNSUPPORTED_OPERATION');
  expectCode(() => createChromeWebStoreManifest({ revision: 'not-a-sha1' }), 'CWS_INVALID_INPUT');
});
