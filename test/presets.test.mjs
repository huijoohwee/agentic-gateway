import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { openPresetCatalog, sha256Text } from '../presets.mjs';
import { createResolver } from '../resolver.mjs';
import { createBrowserExtensionEntry } from '../connectors/browser-extension.mjs';
import { createChromeWebStoreEntry } from '../connectors/chrome-web-store.mjs';

const text = await readFile(new URL('../catalog/index.json',import.meta.url),'utf8');
const pin = JSON.parse(await readFile(new URL('../catalog/pin.json',import.meta.url),'utf8'));

test('list needs metadata only, and selecting by ID or alias reads the same verified body', async () => {
  const catalog = await openPresetCatalog(text,pin);
  let reads=0;
  async function body(hash) {
    reads++;
    return readFile(new URL('../catalog/bodies/'+hash+'.txt',import.meta.url),'utf8');
  }
  const items = catalog.list();
  assert.ok(items.length > 0);
  assert.ok(items.every(x => !Object.hasOwn(x,'prompt')));
  assert.equal(reads,0);
  const selected = await catalog.select('video-agent',body);
  assert.equal(reads,1);
  assert.deepEqual(await catalog.select('/video-prompt-preset',body),selected);
  assert.equal(selected.metadata.runtime_command,'/video-agent');
  assert.equal(await sha256Text(selected.prompt),selected.metadata.bodyDigest);
});

test('missing pins, stale content and ambiguous aliases fail before body selection', async () => {
  await assert.rejects(openPresetCatalog(text,{}),{code:'missing_pin'});
  await assert.rejects(openPresetCatalog(text+' ',pin),{code:'stale_pin'});
  const duplicate = JSON.parse(text);
  duplicate.presets[1].slash_command=duplicate.presets[0].slash_command;
  const bytes=JSON.stringify(duplicate);
  await assert.rejects(openPresetCatalog(bytes,{...pin,indexDigest:await sha256Text(bytes)}),{code:'ambiguous_preset'});
  const catalog=await openPresetCatalog(text,pin);
  await assert.rejects(catalog.select('video-agent',async ()=>'changed'),{code:'body_digest_mismatch'});
});

test('authoring starters select locally and carry editable native flow source', async () => {
  const catalog = await openPresetCatalog(text, pin);
  const starters = catalog.list().filter(entry => entry.authoring_starter);
  assert.equal(starters.length, 6);
  for (const entry of starters) {
    const selected = await catalog.select(entry.id, hash =>
      readFile(new URL('../catalog/bodies/' + hash + '.txt', import.meta.url), 'utf8'));
    assert.equal(entry.runtime_command, '/canvas.project');
    assert.ok(selected.prompt.startsWith(entry.runtime_command + ' '));
    assert.match(selected.prompt, /\n---\n[\s\S]+\nflow:\n {2}nodes:\n[\s\S]+\n {2}edges:\n/);
  }
});

test('the local app blueprint is a generic typed authoring prompt, not a build or apply command', async () => {
  const catalog = await openPresetCatalog(text, pin);
  const entry = await catalog.select('local-app-blueprint', hash =>
    readFile(new URL('../catalog/bodies/' + hash + '.txt', import.meta.url), 'utf8'));
  assert.equal(entry.metadata.slash_command, '/local-app-blueprint-prompt-preset');
  assert.equal(entry.metadata.runtime_command, '/canvas.project');
  assert.equal(entry.metadata.mcp_token, '/canvas.project');
  assert.ok(Buffer.byteLength(entry.prompt, 'utf8') <= 1000);
  assert.match(entry.prompt, /agentic-graph\/app-builder-spec\/v1/u);
  assert.match(entry.prompt, /authentication: device-local[\s\S]+database: indexeddb[\s\S]+backend: local-worker/u);
  assert.match(entry.prompt, /Use selected source read-only/u);
  assert.match(entry.prompt, /Preserve terms\/invariants/u);
  assert.match(entry.prompt, /one local workflow improvement/u);
  assert.match(entry.prompt, /```app-spec[\s\S]+schema: agentic-graph\/app-builder-spec\/v1[\s\S]+backend: local-worker[\s\S]+entity:/u);
  assert.doesNotMatch(entry.prompt, /msme-launch|\/Users\/|https?:\/\//u);
});

test('the MSME Launch preset invokes local web-app guidance and preserves project boundaries', async () => {
  const catalog = await openPresetCatalog(text, pin);
  const entry = await catalog.select('msme-launch-local-app', hash =>
    readFile(new URL('../catalog/bodies/' + hash + '.txt', import.meta.url), 'utf8'));
  assert.equal(entry.metadata.slash_command, '/msme-launch-local-app-prompt-preset');
  assert.equal(entry.metadata.runtime_command, '/canvas.project');
  assert.equal(entry.metadata.mcp_token, '/canvas.project');
  assert.ok(Buffer.byteLength(entry.prompt, 'utf8') <= 1000);
  assert.match(entry.prompt, /@skill:web-app/u);
  assert.match(entry.prompt, /\/skill\.load @skill:web-app/u);
  assert.match(entry.prompt, /local full-stack app/u);
  assert.match(entry.prompt, /skills\/msme-launch\/SKILL\.md/u);
  assert.match(entry.prompt, /agentic-graph\/app-builder-spec\/v1/u);
  assert.match(entry.prompt, /authentication: device-local[\s\S]+database: indexeddb[\s\S]+backend: local-worker/u);
  assert.match(entry.prompt, /founder\/ledger data[\s\S]+remote services[\s\S]+hard-\$0/u);
  assert.match(entry.prompt, /never hardcode/u);
  assert.match(entry.prompt, /\/skill\.load @skill:code-review/u);
  assert.doesNotMatch(entry.prompt, /\/Users\/|https?:\/\/|founder@example\.com/u);
});

test('MV3 extension preflight and Chrome Web Store v2 release presets select verified <=1KB bodies and bind resolver entries', async () => {
  const catalog = await openPresetCatalog(text, pin);
  const readBody = hash => readFile(new URL('../catalog/bodies/' + hash + '.txt', import.meta.url), 'utf8');
  for (const [id, alias, runtimeCommand] of [
    ['browser-extension-mv3-preflight', '/browser-extension-mv3-preflight-prompt-preset', '/validation.run'],
    ['chrome-web-store-v2-release', '/chrome-web-store-v2-release-prompt-preset', '/tool.gateway.audit'],
  ]) {
    const byId = await catalog.select(id, readBody);
    const byAlias = await catalog.select(alias, readBody);
    assert.deepEqual(byAlias, byId);
    assert.equal(byId.metadata.runtime_command, runtimeCommand);
    assert.equal(byId.metadata.mcp_token, runtimeCommand);
    assert.equal(byId.metadata.authoring_starter, undefined);
    assert.ok(Buffer.byteLength(byId.prompt, 'utf8') <= 1000);
    assert.equal(await sha256Text(byId.prompt), byId.metadata.bodyDigest);
  }

  const extBytes = await readFile(new URL('../connectors/browser-extension.mjs', import.meta.url));
  const cwsBytes = await readFile(new URL('../connectors/chrome-web-store.mjs', import.meta.url));
  const gitBlob = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  const extRev = gitBlob(extBytes);
  const cwsRev = gitBlob(cwsBytes);
  assert.equal(extRev, 'e13dd7bc322404c750a4134953eccbbf8c8b0f01');
  assert.equal(cwsRev, 'da100ff49958f53c47a1b28ee15d973c7c981985');

  const extEntry = createBrowserExtensionEntry({}, { revision: extRev });
  const cwsEntry = createChromeWebStoreEntry({}, { revision: cwsRev });
  const resolver = createResolver([extEntry, cwsEntry]);
  const discovered = resolver.discover(['web-standard-runtime', 'cws-v2-contract']);
  assert.equal(discovered.length, 2);
  assert.equal(discovered[0].routes.find(r => r.route === 'local').available, true);
  assert.equal(discovered[0].routes.find(r => r.route === 'runtime-bridge').available, false);
  assert.equal(discovered[1].routes.find(r => r.route === 'offline').available, true);
  assert.equal(discovered[1].routes.find(r => r.route === 'api').available, false);
});

test('catalog rejects duplicate bodies, overrides and invalid extension chains', async () => {
  for (const [mutate, code] of [
    [items => { items[1].bodyDigest = items[0].bodyDigest }, 'duplicate_preset_body'],
    [items => { items[0].overrides = 'canvas-sketch' }, 'invalid_preset'],
    [items => { items[0].extends = 'missing' }, 'invalid_preset_extension'],
    [items => { items[0].extends = items[0].id }, 'invalid_preset_extension'],
    [items => { items[0].extends = items[1].id }, 'invalid_preset_extension'],
    [items => { items[0].extends = items[1].id; items[1].extends = items[0].id;
      items[1].runtime_command = items[0].runtime_command }, 'invalid_preset_extension'],
  ]) {
    const index = JSON.parse(text);
    mutate(index.presets);
    const bytes = JSON.stringify(index);
    await assert.rejects(openPresetCatalog(bytes, { ...pin, indexDigest: await sha256Text(bytes) }), { code });
  }
});

test('the migrated procedural asset preserves its native Card Run boundary', async () => {
  const catalog = await openPresetCatalog(text, pin);
  const selected = await catalog.select('procedural-asset', hash =>
    readFile(new URL('../catalog/bodies/' + hash + '.txt', import.meta.url), 'utf8'));
  assert.equal(selected.metadata.execution_surface, 'card-run');
  assert.equal(selected.metadata.runtime_command, '/asset.create');
  assert.match(selected.prompt, /^\/asset\.create @text #procedural-asset/u);
});
