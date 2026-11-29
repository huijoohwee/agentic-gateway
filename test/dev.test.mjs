import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';
import test from 'node:test';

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
  assert.match(policy, /(?:^|; )style-src-elem 'self' 'unsafe-inline'(?:;|$)/);
  assert.equal(document.headers.get('content-security-policy-report-only'),
    policy.replace("; style-src-elem 'self' 'unsafe-inline'", ''));
  assert.match(page, /guideline\/prd-tad-adr-mvp-gtm/);
  assert.ok(page.includes(SELECTION_TARGET_ATTRIBUTE + '="gateway-reference-browser"'));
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
