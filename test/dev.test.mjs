import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';
import test from 'node:test';
import { validateWebAppManifest } from '../connectors/web-app-manifest.mjs';
import {
  buildGatewayAppIcons,
  buildGatewayDocumentCsp,
  buildGatewayServiceWorker,
  buildGatewayWebManifest,
  GATEWAY_PRECACHE_PATHS,
} from '../tools/pwa-surface.mjs';

test('pwa-surface builds a valid installable manifest, separate any/maskable icons, 200-only SW, and strict CSP', () => {
  const manifestJson = buildGatewayWebManifest({ baseUrl: 'http://127.0.0.1:4178/manifest.webmanifest' });
  const report = validateWebAppManifest(manifestJson, { baseUrl: 'http://127.0.0.1:4178/manifest.webmanifest' });
  assert.equal(report.ok, true);
  assert.equal(report.installable, true);
  assert.equal(report.capabilities.hasMaskableIcon, true);
  assert.equal(report.capabilities.windowControlsOverlay, true);
  assert.equal(report.capabilities.shareTarget, true);
  assert.deepEqual(report.warnings, []);

  const { anySvg, maskableSvg } = buildGatewayAppIcons();
  assert.match(anySvg, /<svg\b/);
  assert.match(maskableSvg, /width="64" height="64"/);
  assert.notEqual(anySvg, maskableSvg);

  const sw = buildGatewayServiceWorker({ cacheVersion: 'pin-1234567890abcdef' });
  assert.match(sw, /gateway-references-pin-1234567890abcdef/);
  assert.match(sw, /response\.status === 200/);
  assert.match(sw, /request\.headers\.has\('range'\)/);
  for (const routePath of GATEWAY_PRECACHE_PATHS) assert.ok(sw.includes(JSON.stringify(routePath)));
  assert.throws(() => buildGatewayServiceWorker({ cacheVersion: 'bad;injection' }), /cacheVersion/);

  const csp = buildGatewayDocumentCsp();
  assert.match(csp, /(?:^|; )manifest-src 'self'(?:;|$)/);
  assert.match(csp, /(?:^|; )worker-src 'self'(?:;|$)/);
  assert.match(csp, /(?:^|; )img-src 'self'(?:;|$)/);
  assert.equal(csp.includes("'unsafe-inline'"), true);
  assert.equal(/script-src[^;]*unsafe-inline/.test(csp), false);
  assert.equal(/style-src-elem/.test(csp), false);
});

test('dev serves the verified index, pin and browser view on loopback', { timeout: 10000 }, async t => {
  const child = spawn(process.execPath, ['tools/dev.mjs', '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  const [line] = await once(createInterface({ input: child.stdout }), 'line');
  const url = line.match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  const document = await fetch(url);
  const page = await document.text();
  const policy = document.headers.get('content-security-policy');
  assert.match(policy, /(?:^|; )script-src 'self'(?:;|$)/);
  assert.match(policy, /(?:^|; )manifest-src 'self'(?:;|$)/);
  assert.match(policy, /(?:^|; )worker-src 'self'(?:;|$)/);
  assert.match(policy, /(?:^|; )img-src 'self'(?:;|$)/);
  assert.match(policy, /(?:^|; )style-src-elem 'self' 'unsafe-inline'(?:;|$)/);
  assert.equal(document.headers.get('content-security-policy-report-only'),
    policy.replace("; style-src-elem 'self' 'unsafe-inline'", ''));
  assert.match(page, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(page, /<link rel="icon" href="\/icons\/icon-any\.svg" type="image\/svg\+xml">/);
  assert.match(page, /guideline\/prd-tad-adr-mvp-gtm/);
  assert.ok(page.includes(SELECTION_TARGET_ATTRIBUTE + '="gateway-reference-browser"'));

  const manifestRes = await fetch(url + 'manifest.webmanifest');
  assert.equal(manifestRes.status, 200);
  assert.match(manifestRes.headers.get('content-type'), /^application\/manifest\+json/);
  assert.equal(validateWebAppManifest(await manifestRes.text(), { baseUrl: url + 'manifest.webmanifest' }).installable, true);

  const swRes = await fetch(url + 'sw.js');
  assert.equal(swRes.status, 200);
  assert.equal(swRes.headers.get('content-security-policy'), "default-src 'none'; connect-src 'self'; frame-ancestors 'none'");
  assert.match(await swRes.text(), /gateway-references-pin-/);

  for (const iconPath of ['icons/icon-any.svg', 'icons/icon-maskable.svg']) {
    const iconRes = await fetch(url + iconPath);
    assert.equal(iconRes.status, 200);
    assert.match(iconRes.headers.get('content-type'), /^image\/svg\+xml/);
  }
  const baseCss = new URL(import.meta.resolve('@agentic-base/views-react/browser.css'));
  for (const [path, ownerAsset] of [
    ['shared/base.css', baseCss],
    ['shared/base.js', new URL('./browser-data-view.js', baseCss)],
    ['shared/annotation-targets.js', new URL(import.meta.resolve('agentic-design-system/annotation-targets'))],
  ]) {
    const asset = await fetch(url + path);
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
    assert.equal(asset.headers.get('content-security-policy-report-only'), null);
    assert.deepEqual(Buffer.from(await asset.arrayBuffer()), await readFile(ownerAsset));
  }
  for (const name of ['index.json', 'pin.json', 'browse.json']) {
    assert.equal(await (await fetch(url + 'references/' + name)).text(), await readFile('references/' + name, 'utf8'));
  }
  assert.equal((await fetch(url + 'package.json')).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
});
