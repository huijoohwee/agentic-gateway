import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, cp, mkdir, mkdtemp, readFile, rm, stat, symlink } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';
import yaml from 'js-yaml';
import { sha256Text } from '../presets.mjs';
import { discoverProviderProfiles } from '../provider-profiles.mjs';
import { createGatewayServer, resolveGatewayRevision } from '../server.mjs';
import { validateWebAppManifest } from '../connectors/web-app-manifest.mjs';
import { DOCUMENT_CSP, RESOURCE_CSP, WORKER_CSP } from '../tools/gateway-http.mjs';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const readRepoText = rel => readFile(new URL('../' + rel, import.meta.url), 'utf8');
const readRepoBytes = rel => readFile(new URL('../' + rel, import.meta.url));

function assertBaseSecurityHeaders(headers) {
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('referrer-policy'), 'no-referrer');
  assert.equal(headers.get('x-frame-options'), 'DENY');
  assert.equal(headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(headers.get('cache-control'), 'no-store');
}

function rawStatus(host, port, path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host, port, path, method }, res => {
      res.resume();
      res.once('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.once('error', reject);
    req.end();
  });
}

test('createGatewayServer serves verified Cloud Run routes, strict CSP, profiles, presets, refusals and graceful drain', { timeout: 15000 }, async t => {
  const [pkgText, refIndexText, refPinText, refBrowseText, presetIndexText, presetPinText] = await Promise.all([
    readRepoText('package.json'),
    readRepoText('references/index.json'),
    readRepoText('references/pin.json'),
    readRepoText('references/browse.json'),
    readRepoText('catalog/index.json'),
    readRepoText('catalog/pin.json'),
  ]);
  const pkg = JSON.parse(pkgText);
  const refIndex = JSON.parse(refIndexText);
  const refPin = JSON.parse(refPinText);
  const presetIndex = JSON.parse(presetIndexText);
  const presetPin = JSON.parse(presetPinText);
  const defaultProfiles = discoverProviderProfiles([]);
  const revision = 'a'.repeat(40);

  const gateway = await createGatewayServer({ host: '127.0.0.1', port: 0, revision });
  t.after(() => gateway.close());

  assert.equal(gateway.host, '127.0.0.1');
  assert.ok(Number.isInteger(gateway.port) && gateway.port > 0);
  assert.equal(gateway.origin, `http://127.0.0.1:${gateway.port}`);
  assert.equal(gateway.url, gateway.origin);
  assert.equal(gateway.service, 'agentic-gateway');
  assert.equal(gateway.version, pkg.version);
  assert.equal(gateway.revision, revision);
  assert.equal(gateway.server.keepAliveTimeout, 65_000);
  assert.equal(gateway.server.headersTimeout, 66_000);
  assert.equal(gateway.server.requestTimeout, 30_000);

  const healthRes = await fetch(gateway.url + '/healthz');
  assert.equal(healthRes.status, 200);
  assertBaseSecurityHeaders(healthRes.headers);
  assert.equal(healthRes.headers.get('content-security-policy'), RESOURCE_CSP);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.service, 'agentic-gateway');
  assert.equal(health.version, pkg.version);
  assert.equal(health.revision, revision);
  assert.ok(Number.isInteger(health.uptimeSeconds) && health.uptimeSeconds >= 0);

  const headHealth = await fetch(gateway.url + '/healthz', { method: 'HEAD' });
  assert.equal(headHealth.status, 200);
  assert.equal(await headHealth.text(), '');

  const readyRes = await fetch(gateway.url + '/readyz');
  assert.equal(readyRes.status, 200);
  assertBaseSecurityHeaders(readyRes.headers);
  assert.equal(readyRes.headers.get('content-security-policy'), RESOURCE_CSP);
  assert.deepEqual(await readyRes.json(), {
    status: 'ready',
    draining: false,
    checks: {
      references: { ok: true, count: refIndex.entries.length, indexDigest: refPin.indexDigest },
      presets: { ok: true, count: presetIndex.presets.length, indexDigest: presetPin.indexDigest },
      profiles: { ok: true, count: defaultProfiles.length },
    },
  });

  const docRes = await fetch(gateway.url + '/');
  assert.equal(docRes.status, 200);
  assertBaseSecurityHeaders(docRes.headers);
  const docPolicy = docRes.headers.get('content-security-policy');
  assert.equal(docPolicy, DOCUMENT_CSP);
  assert.match(docPolicy, /(?:^|; )script-src 'self'(?:;|$)/);
  assert.match(docPolicy, /(?:^|; )manifest-src 'self'(?:;|$)/);
  assert.match(docPolicy, /(?:^|; )worker-src 'self'(?:;|$)/);
  assert.match(docPolicy, /(?:^|; )img-src 'self'(?:;|$)/);
  assert.doesNotMatch(docPolicy, /style-src-elem 'self' 'unsafe-inline'/);
  assert.doesNotMatch(docPolicy, /style-src-elem/);
  assert.equal(docRes.headers.get('content-security-policy-report-only'), null);
  const html = await docRes.text();
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<link rel="icon" href="\/icons\/icon-any\.svg" type="image\/svg\+xml">/);
  assert.match(html, /guideline\/prd-tad-adr-mvp-gtm/);
  assert.ok(html.includes(SELECTION_TARGET_ATTRIBUTE + '="gateway-reference-browser"'));
  assert.ok(!html.includes('127.0.0.1:4180'));
  assert.ok(!html.includes('Design token catalog'));

  const baseCss = new URL(import.meta.resolve('@agentic-base/views-react/browser.css'));
  for (const [routePath, sourceUrl] of [
    ['/reference-view.css', new URL('../tools/reference-view.css', import.meta.url)],
    ['/reference-view.mjs', new URL('../tools/reference-view.mjs', import.meta.url)],
    ['/shared/base.css', baseCss],
    ['/shared/base.js', new URL('./browser-data-view.js', baseCss)],
    ['/shared/annotation-targets.js', new URL(import.meta.resolve('agentic-design-system/annotation-targets'))],
  ]) {
    const assetRes = await fetch(gateway.url + routePath);
    assert.equal(assetRes.status, 200);
    assertBaseSecurityHeaders(assetRes.headers);
    assert.equal(assetRes.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
    assert.equal(assetRes.headers.get('content-security-policy-report-only'), null);
    assert.deepEqual(Buffer.from(await assetRes.arrayBuffer()), await readFile(sourceUrl));
  }

  const manifestRes = await fetch(gateway.url + '/manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  assertBaseSecurityHeaders(manifestRes.headers);
  assert.equal(manifestRes.headers.get('content-security-policy'), RESOURCE_CSP);
  assert.equal(validateWebAppManifest(await manifestRes.text(), { baseUrl: gateway.url + '/manifest.webmanifest' }).installable, true);

  const swRes = await fetch(gateway.url + '/sw.js');
  assert.equal(swRes.status, 200);
  assertBaseSecurityHeaders(swRes.headers);
  assert.equal(swRes.headers.get('content-security-policy'), WORKER_CSP);

  for (const iconPath of ['/icons/icon-any.svg', '/icons/icon-maskable.svg']) {
    const iconRes = await fetch(gateway.url + iconPath);
    assert.equal(iconRes.status, 200);
    assertBaseSecurityHeaders(iconRes.headers);
    assert.match(iconRes.headers.get('content-type'), /^image\/svg\+xml/);
  }

  for (const [routePath, expectedText] of [
    ['/references/index.json', refIndexText],
    ['/references/pin.json', refPinText],
    ['/references/browse.json', refBrowseText],
    ['/presets/index.json', presetIndexText],
    ['/presets/pin.json', presetPinText],
  ]) {
    const res = await fetch(gateway.url + routePath);
    assert.equal(res.status, 200);
    assertBaseSecurityHeaders(res.headers);
    assert.equal(res.headers.get('content-security-policy'), RESOURCE_CSP);
    assert.equal(await res.text(), expectedText);
  }

  const presetsRes = await fetch(gateway.url + '/presets');
  assert.equal(presetsRes.status, 200);
  assertBaseSecurityHeaders(presetsRes.headers);
  const presetsPayload = await presetsRes.json();
  assert.equal(presetsPayload.schema, 'gateway/preset-index/v1');
  assert.deepEqual(presetsPayload.source, presetIndex.source);
  assert.equal(presetsPayload.presets.length, presetIndex.presets.length);
  assert.ok(presetsPayload.presets.every(entry => !Object.hasOwn(entry, 'prompt')));

  const samplePreset = presetIndex.presets.find(entry => entry.id === 'video-agent') ?? presetIndex.presets[0];
  const presetItemRes = await fetch(gateway.url + '/presets/' + samplePreset.id);
  assert.equal(presetItemRes.status, 200);
  const presetItem = await presetItemRes.json();
  assert.deepEqual(presetItem.metadata, samplePreset);
  assert.equal(await sha256Text(presetItem.prompt), samplePreset.bodyDigest);
  assert.equal(presetItem.prompt, await readRepoText('catalog/bodies/' + samplePreset.bodyDigest + '.txt'));
  assert.equal((await fetch(gateway.url + '/presets/unknown-preset-id')).status, 404);

  const bodyRes = await fetch(gateway.url + '/presets/bodies/' + samplePreset.bodyDigest + '.txt');
  assert.equal(bodyRes.status, 200);
  assert.match(bodyRes.headers.get('content-type'), /^text\/plain; charset=utf-8$/);
  const bodyText = await bodyRes.text();
  assert.equal(bodyText, presetItem.prompt);
  assert.equal(await sha256Text(bodyText), samplePreset.bodyDigest);
  assert.equal((await fetch(gateway.url + `/presets/bodies/${'0'.repeat(64)}.txt`)).status, 404);
  assert.equal((await fetch(gateway.url + '/presets/bodies/not-a-valid-sha256.txt')).status, 404);
  assert.equal((await fetch(gateway.url + `/presets/bodies/${'A'.repeat(64)}.txt`)).status, 404);

  const defaultProfilesRes = await fetch(gateway.url + '/profiles');
  assert.equal(defaultProfilesRes.status, 200);
  const defaultProfilesPayload = await defaultProfilesRes.json();
  assert.deepEqual(defaultProfilesPayload.profiles, defaultProfiles);
  assert.ok(defaultProfilesPayload.profiles.every(entry => entry.routes.every(route => route.available === false)));

  const qualifiedProfilesRes = await fetch(
    gateway.url + '/profiles?facts=browser-dom,hyperframes-importer&route=browser',
  );
  assert.equal(qualifiedProfilesRes.status, 200);
  const qualifiedProfiles = (await qualifiedProfilesRes.json()).profiles;
  assert.equal(qualifiedProfiles.length, 1);
  assert.equal(qualifiedProfiles[0].manifest.id, 'media/hyperframes-import');
  assert.deepEqual(qualifiedProfiles[0].routes, [{ route: 'browser', available: true, missing: [] }]);

  const tooManyFacts = Array.from({ length: 33 }, (_, i) => `fact-${i}`).join(',');
  for (const badQuery of [
    '?facts=',
    '?facts=UPPERCASE',
    '?facts=browser-dom&facts=hyperframes-importer',
    `?facts=${tooManyFacts}`,
    '?route=',
    '?route=UPPER_ROUTE',
    '?unknown=1',
    '?bare',
  ]) {
    const badRes = await fetch(gateway.url + '/profiles' + badQuery);
    assert.equal(badRes.status, 400, `Expected 400 for /profiles${badQuery}`);
  }

  for (const method of ['POST', 'PUT', 'DELETE']) {
    const refusedMethod = await fetch(gateway.url + '/', { method });
    assert.equal(refusedMethod.status, 405);
    assert.equal(refusedMethod.headers.get('allow'), 'GET, HEAD');
  }

  for (const forbiddenPath of ['/package.json', '/.git/HEAD', '/.env', '/server.mjs']) {
    const refusedFile = await fetch(gateway.url + forbiddenPath);
    assert.equal(refusedFile.status, 404, `Expected 404 for ${forbiddenPath}`);
  }

  for (const rawTraversal of ['/../package.json', '/%2e%2e/package.json', '/references/../package.json', '//127.0.0.1/']) {
    const { status } = await rawStatus('127.0.0.1', gateway.port, rawTraversal);
    assert.equal(status, 400, `Expected 400 for raw path ${rawTraversal}`);
  }

  gateway.markDraining();
  assert.equal(gateway.isDraining(), true);
  const drainingReady = await fetch(gateway.url + '/readyz');
  assert.equal(drainingReady.status, 503);
  assert.equal(drainingReady.headers.get('connection'), 'close');
  assert.deepEqual(await drainingReady.json(), {
    status: 'draining',
    draining: true,
    checks: {
      references: { ok: true, count: refIndex.entries.length, indexDigest: refPin.indexDigest },
      presets: { ok: true, count: presetIndex.presets.length, indexDigest: presetPin.indexDigest },
      profiles: { ok: true, count: defaultProfiles.length },
    },
  });

  await gateway.close();
  await gateway.close();
  await assert.rejects(fetch(gateway.url + '/healthz'));
});

test('closing/draining hook and zero-.git revision resolution fail closed and cleanly', async t => {
  const scratch = await mkdtemp(join(tmpdir(), 'gateway-no-git-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));

  assert.equal(resolveGatewayRevision({}, scratch), null);
  assert.equal(resolveGatewayRevision({ K_REVISION: 'agentic-gateway-00001-xyz' }, scratch), 'agentic-gateway-00001-xyz');
  assert.equal(
    resolveGatewayRevision({ AGENTIC_GATEWAY_REVISION: 'c'.repeat(40), K_REVISION: 'ignored' }, scratch),
    'c'.repeat(40),
  );

  let closing = false;
  const gateway = await createGatewayServer({
    host: '127.0.0.1',
    port: 0,
    env: {},
    isDraining: () => closing,
  });
  t.after(() => gateway.close());

  assert.equal((await fetch(gateway.url + '/readyz')).status, 200);
  closing = true;
  const drainingRes = await fetch(gateway.url + '/readyz');
  assert.equal(drainingRes.status, 503);
  assert.equal((await drainingRes.json()).status, 'draining');
});

test('server.mjs CLI binds configured HOST and PORT, serves healthz/readyz, and exits 0 on SIGTERM', { timeout: 15000 }, async t => {
  for (const mode of ['cli-flags', 'env-vars']) {
    const revision = (mode === 'cli-flags' ? 'b' : 'd').repeat(40);
    const args = mode === 'cli-flags' ? ['server.mjs', '--host', '127.0.0.1', '--port', '0'] : ['server.mjs'];
    const env = mode === 'cli-flags'
      ? { ...process.env, AGENTIC_GATEWAY_REVISION: revision }
      : { ...process.env, HOST: '127.0.0.1', PORT: '0', AGENTIC_GATEWAY_REVISION: revision };

    const child = spawn(process.execPath, args, {
      cwd: ROOT_DIR,
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const exited = once(child, 'exit');
    const lines = createInterface({ input: child.stdout });
    t.after(async () => {
      lines.close();
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
        await exited;
      }
    });

    const [line] = await once(lines, 'line');
    const match = /^Gateway server listening at (http:\/\/(127\.0\.0\.1):(\d+))\/$/.exec(line);
    assert.ok(match, `Unexpected startup log line: ${line}`);
    const [, origin, boundHost, boundPort] = match;
    assert.equal(boundHost, '127.0.0.1');
    assert.ok(Number(boundPort) > 0);

    const healthRes = await fetch(origin + '/healthz');
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.service, 'agentic-gateway');
    assert.equal(health.revision, revision);

    const readyRes = await fetch(origin + '/readyz');
    assert.equal(readyRes.status, 200);
    const ready = await readyRes.json();
    assert.equal(ready.status, 'ready');
    assert.equal(ready.draining, false);

    child.kill('SIGTERM');
    const [code, signal] = await exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
  }
});

test('Dockerfile, .dockerignore, and deploy-cloud-run.yml uphold non-root, pinned-SHA, and zero-cost Cloud Run contracts', async () => {
  const [dockerignoreText, dockerfileText, workflowText] = await Promise.all([
    readRepoText('.dockerignore'),
    readRepoText('Dockerfile'),
    readRepoText('.github/workflows/deploy-cloud-run.yml'),
  ]);

  const ignoredEntries = new Set(
    dockerignoreText
      .split(/\r?\n/u)
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#')),
  );
  for (const requiredIgnore of [
    '.git',
    'node_modules',
    '.local-plans',
    'agentic-os-plans',
    'test',
    'qualification',
    'fixtures',
    '*.tgz',
    '.DS_Store',
    '.github',
    '.agentic-os*',
  ]) {
    assert.ok(ignoredEntries.has(requiredIgnore), `.dockerignore missing ${requiredIgnore}`);
  }

  assert.match(dockerfileText, /^FROM node:22\.22\.3-alpine AS deps$/m);
  assert.match(dockerfileText, /^FROM node:22\.22\.3-alpine$/m);
  assert.match(dockerfileText, /^RUN npm ci --ignore-scripts --no-audit --no-fund$/m);
  assert.match(dockerfileText, /\bHOST=0\.0\.0\.0\b/);
  assert.match(dockerfileText, /\bPORT=8080\b/);
  assert.match(dockerfileText, /^EXPOSE 8080$/m);
  assert.match(dockerfileText, /^USER node$/m);
  assert.doesNotMatch(dockerfileText, /^USER (?:root|0)$/m);
  assert.match(dockerfileText, /HEALTHCHECK[\s\S]*\/healthz/);
  assert.match(dockerfileText, /^CMD \["node", "server\.mjs"\]$/m);
  assert.doesNotMatch(dockerfileText, /COPY --from=deps \/app\/node_modules \.\/node_modules$/m);
  assert.doesNotMatch(dockerfileText, /playwright/);
  for (const runtimeOwnerPkg of ['@agentic-base', 'agentic-design-system', 'agentic-os']) {
    assert.ok(
      dockerfileText.includes(`COPY --from=deps /app/node_modules/${runtimeOwnerPkg} ./node_modules/${runtimeOwnerPkg}`),
      `Dockerfile missing selective runtime copy for ${runtimeOwnerPkg}`,
    );
  }

  assert.doesNotMatch(workflowText, /owner-reuse/);
  const workflow = yaml.load(workflowText);
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.deepEqual(workflow.permissions, { contents: 'read', 'id-token': 'write' });

  const inputs = workflow.on.workflow_dispatch.inputs;
  assert.equal(inputs.revision.required, true);
  assert.equal(inputs.revision.type, 'string');
  assert.equal(inputs.service.default, 'agentic-gateway');
  assert.equal(inputs.region.default, 'us-central1');
  assert.equal(inputs.confirm_zero_cost_cap.required, true);
  assert.equal(inputs.confirm_zero_cost_cap.type, 'boolean');
  assert.equal(inputs.confirm_zero_cost_cap.default, false);
  assert.equal(inputs.allow_unauthenticated.required, true);
  assert.equal(inputs.allow_unauthenticated.type, 'boolean');
  assert.equal(inputs.allow_unauthenticated.default, false);

  const steps = Object.values(workflow.jobs).flatMap(job => job.steps ?? []);
  const usedActions = steps.filter(step => step.uses !== undefined).map(step => step.uses);
  for (const action of usedActions) {
    assert.match(action, /^[a-z0-9-]+\/[a-z0-9._/-]+@[0-9a-f]{40}$/, `Unpinned action: ${action}`);
  }
  assert.deepEqual(new Set(usedActions), new Set([
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node@820762786026740c76f36085b0efc47a31fe5020',
    'google-github-actions/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093',
    'google-github-actions/setup-gcloud@aa5489c8933f4cc7a4f7d45035b3b1440c9c10db',
    'google-github-actions/deploy-cloudrun@2028e2d7d30a78c6910e0632e48dd561b064884d',
  ]));

  assert.match(workflowText, /refs\/heads\/main/);
  assert.match(workflowText, /confirm_zero_cost_cap/);
  assert.match(workflowText, /GCP_BILLING_ZERO_CAP_PROOF/);
  assert.match(workflowText, /git merge-base --is-ancestor/);
  assert.match(workflowText, /npm ci --ignore-scripts --no-audit --no-fund/);
  assert.match(workflowText, /npm test && node --test test\/server\.test\.mjs/);

  const deployStep = steps.find(step => step.uses?.startsWith('google-github-actions/deploy-cloudrun@'));
  assert.ok(deployStep, 'Expected deploy-cloudrun step');
  assert.match(deployStep.with.env_vars, /AGENTIC_GATEWAY_REVISION=\$\{\{\s*inputs\.revision\s*\}\}/);
  for (const flag of [
    '--min-instances=0',
    '--max-instances=1',
    '--cpu=1',
    '--memory=256Mi',
    '--concurrency=80',
    '--timeout=30s',
    '--allow-unauthenticated',
    '--no-allow-unauthenticated',
  ]) {
    assert.ok(deployStep.with.flags.includes(flag), `deploy-cloudrun flags missing ${flag}`);
  }
  assert.ok(
    deployStep.with.port === 8080 || deployStep.with.flags.includes('--port=8080'),
    'Expected port 8080 in deploy-cloudrun configuration',
  );

  // Verify raw bytes and line counts stay strictly within the < 600-line and < 500 kB budgets.
  for (const rel of [
    '.dockerignore',
    '.github/workflows/deploy-cloud-run.yml',
    'Dockerfile',
    'README.md',
    'server.mjs',
    'test/server.test.mjs',
    'tools/dev.mjs',
    'tools/gateway-http.mjs',
  ]) {
    const bytes = await readRepoBytes(rel);
    assert.ok(bytes.byteLength < 500_000, `${rel} exceeds 500 kB budget`);
    assert.ok(bytes.toString('utf8').split(/\r?\n/u).length < 600, `${rel} exceeds 600-line budget`);
  }
});

test('Dockerfile runtime closure boots createGatewayServer cleanly without .git or dev-only packages', { timeout: 20000 }, async t => {
  const runtimeStage = await mkdtemp(join(tmpdir(), 'gateway-docker-closure-'));
  t.after(() => rm(runtimeStage, { recursive: true, force: true }));

  const [dockerfileText, dockerignoreText, presetIndexText] = await Promise.all([
    readRepoText('Dockerfile'),
    readRepoText('.dockerignore'),
    readRepoText('catalog/index.json'),
  ]);
  const presetIndex = JSON.parse(presetIndexText);
  const ignoredNames = new Set(
    dockerignoreText
      .split(/\r?\n/u)
      .map(line => line.trim())
      .filter(line => line && !line.startsWith('#') && !line.includes('/') && !line.includes('*')),
  );

  const finalStage = dockerfileText.split(/^FROM\s+/m).at(-1);
  const copyLines = finalStage
    .split(/\r?\n/u)
    .map(line => line.trim())
    .filter(line => line.startsWith('COPY ') && !line.startsWith('COPY --from='));
  assert.ok(copyLines.length > 0, 'Expected runtime COPY instructions in final Dockerfile stage');

  const allowedTopLevel = new Set([
    'package.json',
    'server.json',
    'server.mjs',
    'resolver.mjs',
    'presets.mjs',
    'references.mjs',
    'provider-profiles.mjs',
    'catalog',
    'connectors',
    'mcp',
    'references',
    'skills',
    'transfer',
    'tools',
    'vendor',
  ]);
  const shouldCopyPath = srcPath => {
    const name = basename(srcPath);
    if (name === '.DS_Store' || name.endsWith('.tgz') || name.startsWith('.env') || name.startsWith('.agentic-os')) {
      return false;
    }
    return !ignoredNames.has(name);
  };

  for (const copyLine of copyLines) {
    const tokens = copyLine.slice('COPY '.length).trim().split(/\s+/u);
    const destSpec = tokens.pop();
    const destIsDir = destSpec === './' || destSpec.endsWith('/');
    for (const srcRel of tokens) {
      const topLevel = srcRel.split('/')[0];
      assert.ok(allowedTopLevel.has(topLevel), `Unexpected Dockerfile runtime source: ${srcRel}`);
      assert.ok(shouldCopyPath(srcRel), `Dockerfile copied .dockerignore-excluded path: ${srcRel}`);
      const srcAbs = join(ROOT_DIR, srcRel);
      const srcStat = await stat(srcAbs);
      const cleanDest = destSpec.replace(/^\.\//u, '');
      const destAbs = srcStat.isDirectory()
        ? join(runtimeStage, cleanDest)
        : destIsDir
          ? join(runtimeStage, cleanDest, basename(srcRel))
          : join(runtimeStage, cleanDest);
      await mkdir(dirname(destAbs), { recursive: true });
      await cp(srcAbs, destAbs, { recursive: srcStat.isDirectory(), filter: shouldCopyPath });
    }
  }

  await mkdir(join(runtimeStage, 'node_modules', '@agentic-base'), { recursive: true });
  for (const runtimePkg of ['@agentic-base/views-react', 'agentic-design-system', 'agentic-os']) {
    await symlink(join(ROOT_DIR, 'node_modules', runtimePkg), join(runtimeStage, 'node_modules', runtimePkg), 'dir');
  }

  for (const excluded of ['.git', 'test', '.github', 'Dockerfile', '.dockerignore', 'qualification', '.local-plans', 'tools/dev.mjs']) {
    await assert.rejects(access(join(runtimeStage, excluded)), `Runtime stage unexpectedly included ${excluded}`);
  }
  for (const omittedPkg of ['playwright', 'react', 'react-dom', 'js-yaml']) {
    await assert.rejects(access(join(runtimeStage, 'node_modules', omittedPkg)), `Runtime node_modules included ${omittedPkg}`);
  }

  const stagedServerModule = await import(pathToFileURL(join(runtimeStage, 'server.mjs')).href);
  assert.equal(stagedServerModule.resolveGatewayRevision({}), null);

  const revision = 'e'.repeat(40);
  const stagedGateway = await stagedServerModule.createGatewayServer({
    host: '127.0.0.1',
    port: 0,
    env: { AGENTIC_GATEWAY_REVISION: revision },
  });
  t.after(() => stagedGateway.close());

  for (const route of [
    '/',
    '/manifest.webmanifest',
    '/sw.js',
    '/icons/icon-any.svg',
    '/icons/icon-maskable.svg',
    '/readyz',
    '/healthz',
    '/reference-view.mjs',
    '/references/browse.json',
    '/presets/' + presetIndex.presets[0].id,
    '/profiles',
  ]) {
    const res = await fetch(stagedGateway.url + route);
    assert.equal(res.status, 200, `Expected 200 from staged container closure route ${route}`);
  }
  const stagedHealth = await (await fetch(stagedGateway.url + '/healthz')).json();
  assert.equal(stagedHealth.revision, revision);
  await stagedGateway.close();
});
