import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { openReferenceIndex } from '../references.mjs';

const read = name => readFileSync(new URL('../references/' + name, import.meta.url), 'utf8');
const index = read('index.json'), pin = JSON.parse(read('pin.json'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const open = async entries => {
  const text = JSON.stringify({schema: 'gateway/reference-index/v1', entries});
  return openReferenceIndex(text, {indexDigest: hash(text)});
};

test('packaged references use known kinds, immutable owner pins and owner route status', async () => {
  const catalog = await openReferenceIndex(index, pin);
  const rows = catalog.list();
  assert.ok(rows.every(r => ['schema', 'skill', 'agent', 'command-catalog', 'route-dictionary', 'guideline'].includes(r.kind)));
  assert.ok(['schema', 'skill', 'command-catalog', 'route-dictionary', 'guideline'].every(kind =>
    rows.some(row => row.kind === kind)));
  assert.deepEqual(rows.find(r => r.id === 'guideline/prd-tad-adr-mvp-gtm').routes,
    [{token: '/prd-tad.create', status: 'metadata-only'}]);
  const commands = rows.find(r => r.kind === 'command-catalog').routes;
  assert.equal(commands.some(r => ['/artifact.create', '/prd-tad.create'].includes(r.token)), false);
  assert.ok(commands.some(r => r.token === '/doctor' && r.status === 'runtime-declared'));
  assert.ok(rows.filter(r => r.routes.some(route => route.token === '/artifact.create')).every(r =>
    r.routes.find(route => route.token === '/artifact.create').status === 'metadata-only'));
  assert.equal(rows.find(r => r.kind === 'schema').owner, 'huijoohwee.github.io');
});

test('list isolates metadata and select hashes the exact returned bytes once', async () => {
  const bytes = Uint8Array.of(0xff, 0x0d, 0x0a);
  const row = {...JSON.parse(index).entries[0], digest: hash(bytes)};
  const catalog = await open([row]);
  let calls = 0;
  catalog.list()[0].path = 'untrusted';
  const readBody = ref => {
    calls++;
    assert.deepEqual(ref, row);
    ref.revision = '';
    return bytes;
  };
  assert.equal(calls, 0);
  for (const key of [row.id, row.aliases[0]]) {
    const result = await catalog.select(key, readBody);
    assert.deepEqual(result.metadata, row);
    assert.deepEqual(result.bytes, bytes);
  }
  assert.equal(calls, 2);
  await assert.rejects(catalog.select('absent', readBody), {code: 'unknown_reference'});
  assert.equal(calls, 2);
  await assert.rejects(catalog.select(row.id, () => 'changed'), {code: 'body_digest_mismatch'});
  await assert.rejects(catalog.select(row.id, () => { throw Error('owner offline'); }), {code: 'owner_unavailable'});
});

test('rejects stale pins, duplicate IDs, alias collisions, body content and invalid metadata', async () => {
  const row = JSON.parse(index).entries[0];
  await assert.rejects(openReferenceIndex(index, {}), {code: 'missing_pin'});
  await assert.rejects(openReferenceIndex(index + ' ', pin), {code: 'stale_pin'});
  await assert.rejects(open([row, row]), {code: 'ambiguous_reference'});
  await assert.rejects(open([row, {...row, id: 'guideline/other'}]), {code: 'ambiguous_reference'});
  for (const patch of [{body: 'owner content'}, {revision: 'main'}, {path: '../outside'}, {routes: [{token: '/x', status: 'invocable'}]}]) {
    await assert.rejects(open([{...row, ...patch}]), {code: 'invalid_reference'});
  }
});

test('accepts a digest-pinned provider-neutral agent reference', async () => {
  const body = '---\nname: "reviewer"\ndescription: "Read-only reviewer role."\n---\n';
  const row = { id: 'agent/reviewer', kind: 'agent', owner: 'agentic-skills', path: 'agents/reviewer/AGENT.md',
    revisionKind: 'git-commit', revision: 'a'.repeat(40), digest: hash(body), version: null, aliases: [], routes: [] };
  const catalog = await open([row]);
  const selected = await catalog.select(row.id, reference => {
    assert.equal(reference.revision, row.revision);
    return body;
  });
  assert.deepEqual(selected.metadata, row);
  assert.equal(new TextDecoder().decode(selected.bytes), body);
});

test('select honors pre-aborted and in-flight AbortSignal without masking AbortError as owner_unavailable', async () => {
  const bytes = Uint8Array.of(0x61, 0x62, 0x63);
  const row = {...JSON.parse(index).entries[0], digest: hash(bytes)};
  const catalog = await open([row]);
  const preAborted = new AbortController();
  preAborted.abort();
  let calls = 0;
  await assert.rejects(catalog.select(row.id, () => { calls++; return bytes; }, {signal: preAborted.signal}), {name: 'AbortError'});
  assert.equal(calls, 0);

  const inFlight = new AbortController();
  await assert.rejects(catalog.select(row.id, (_ref, options) => {
    calls++;
    assert.equal(options.signal, inFlight.signal);
    inFlight.abort();
    inFlight.signal.throwIfAborted();
  }, {signal: inFlight.signal}), {name: 'AbortError'});
  assert.equal(calls, 1);

  const afterRead = new AbortController();
  await assert.rejects(catalog.select(row.id, () => {
    calls++;
    afterRead.abort();
    return bytes;
  }, {signal: afterRead.signal}), {name: 'AbortError'});
  assert.equal(calls, 2);
});
