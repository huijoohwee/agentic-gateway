// One scenario for every remote: two computers with their own folders and histories share one store.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  GoogleDriveFileSyncProvider, OneDriveFileSyncProvider, computeFileSyncQuickXor, createFileStorageSyncProvider,
  createGitHubSyncProvider, createR2SyncProvider,
} from 'agentic-gateway/connectors/file-storage';
import {
  FileSyncEngine, FileSyncOutbox, FileSyncProviderRegistry, createInMemoryFileSyncLedgerStore, createInMemoryFileSyncOutboxStore,
} from 'agentic-gateway/transfer/file-sync';
import { createFolderSyncProvider } from 'agentic-gateway/transfer/file-sync-folder';

const signal = new AbortController().signal;
const json = (status, value, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } });
const hex = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex');
const gitBlob = bytes => hex('sha1', Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]));

/** Files and folders by ID, as both drives keep them. */
function driveStore() {
  const items = new Map([['root', { id: 'root', folder: true, version: 1 }]]);
  let next = 0;
  return {
    items,
    children: parent => [...items.values()].filter(item => item.parent === parent),
    save(item, patch) {
      const saved = { ...(item ?? { id: `id-${++next}`, version: 0 }), ...patch };
      saved.version += 1;
      items.set(saved.id, saved);
      return saved;
    },
    put(path, text) {
      let parent = 'root';
      const names = path.split('/'), name = names.pop();
      for (const folder of names) parent = (this.children(parent).find(i => i.name === folder) ?? this.save(null, { parent, name: folder, folder: true })).id;
      this.save(this.children(parent).find(i => i.name === name) ?? null, { parent, name, bytes: Buffer.from(text) });
    },
    read(path) {
      let item = items.get('root');
      for (const name of path.split('/')) item = this.children(item.id).find(child => child.name === name) ?? { id: null };
      return item.bytes?.toString() ?? null;
    },
  };
}

function googleDrive() {
  const store = driveStore(), uploads = new Map();
  const show = item => ({ id: item.id, name: item.name, parents: [item.parent], version: String(item.version), trashed: false,
    ...(item.folder ? { mimeType: 'application/vnd.google-apps.folder' }
      : { mimeType: 'application/octet-stream', size: String(item.bytes.length), sha256Checksum: hex('sha256', item.bytes) }) });
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input)), id = /\/files\/([^/]+)$/.exec(url.pathname)?.[1], item = id && store.items.get(id), method = init.method ?? 'GET';
    if (method === 'PUT') { const { item: old, meta } = uploads.get(url.searchParams.get('upload_id'));
      return json(200, show(store.save(old, { name: meta.name, ...(old ? {} : { parent: meta.parents[0] }), bytes: Buffer.from(init.body) }))); }
    if (url.pathname.startsWith('/upload/')) { const key = String(uploads.size); uploads.set(key, { item, meta: JSON.parse(init.body) });
      return new Response(null, { status: 200, headers: { location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${key}` } }); }
    if (method === 'POST') { const meta = JSON.parse(init.body); return json(200, show(store.save(null, { name: meta.name, parent: meta.parents[0], folder: true }))); }
    if (method === 'PATCH') { store.items.delete(id); return json(200, { ...show(item), trashed: false }); }
    if (!id) { const query = url.searchParams.get('q'); return json(200, { incompleteSearch: false,
      files: query.includes('appProperties') ? [] : store.children(/^'([^']+)'/.exec(query)[1]).map(show) }); }
    if (!item) return json(404, {});
    return url.searchParams.get('alt') === 'media' ? new Response(item.bytes) : json(200, show(item), { etag: `"${item.version}"` });
  };
  return { store, provider: () => createFileStorageSyncProvider({ storage: new GoogleDriveFileSyncProvider({ accessToken: 't' }), rootResourceId: 'root', fetcher }) };
}

function oneDrive() {
  const store = driveStore(), uploads = new Map();
  const show = item => ({ id: item.id, name: item.name, eTag: `"${item.id},${item.version}"`, parentReference: { id: item.parent }, size: item.bytes?.length ?? 0,
    ...(item.folder ? { folder: {} } : { file: { mimeType: 'text/plain', hashes: { quickXorHash: computeFileSyncQuickXor(item.bytes).value } } }) });
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input)), method = init.method ?? 'GET';
    if (url.hostname === 'up.example') { const { item, parent, name } = uploads.get(url.pathname); return json(200, show(store.save(item, { parent, name, bytes: Buffer.from(init.body) }))); }
    if (url.hostname === 'down.example') return new Response(store.items.get(url.pathname.slice(1)).bytes);
    const [, id, rest] = /\/items\/([^/:]+)(.*)$/.exec(url.pathname), named = /^:\/([^:/]+)(?::(.*))?$/.exec(rest), item = store.items.get(id);
    if (rest === '/children' && method === 'GET') return json(200, { value: store.children(id).map(show) });
    if (rest === '/children') return json(201, show(store.save(null, { parent: id, name: JSON.parse(init.body).name, folder: true })));
    if (rest === '/content') return new Response(null, { status: 302, headers: { location: `https://down.example/${id}` } });
    if (rest.endsWith('createUploadSession')) { const key = `/${uploads.size}`;
      uploads.set(key, named ? { item: null, parent: id, name: decodeURIComponent(named[1]) } : { item, parent: item.parent, name: item.name });
      return json(200, { uploadUrl: `https://up.example${key}` }); }
    if (named) { const child = store.children(id).find(c => c.name === decodeURIComponent(named[1])); return child ? json(200, show(child)) : json(404, {}); }
    if (method === 'DELETE') { store.items.delete(id); return new Response(null, { status: 204 }); }
    return item ? json(200, show(item)) : json(404, {});
  };
  return { store, provider: () => createFileStorageSyncProvider({ storage: new OneDriveFileSyncProvider({ accessToken: 't', driveId: 'd' }), rootResourceId: 'root', fetcher }) };
}

function gitHub() {
  const files = new Map([['other/keep.md', Buffer.from('outside the folder')]]), commits = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input)), method = init.method ?? 'GET', headers = new Headers(init.headers);
    assert.equal(url.origin, 'https://api.github.com');
    if (url.pathname.includes('/git/trees/')) return json(200, { truncated: false, tree: [{ path: 'synced', type: 'tree', mode: '040000', sha: 'a'.repeat(40) },
      ...[...files].map(([path, bytes]) => ({ path, type: 'blob', mode: '100644', sha: gitBlob(bytes), size: bytes.length }))] });
    if (url.pathname.includes('/git/blobs/')) return new Response([...files.values()].find(bytes => url.pathname.endsWith(gitBlob(bytes))));
    const path = decodeURIComponent(url.pathname.split('/contents/')[1]), body = JSON.parse(init.body), old = files.get(path);
    assert.equal(headers.get('authorization'), 'Bearer t');
    if (old && !body.sha) return json(422, {});
    if (old ? gitBlob(old) !== body.sha : body.sha) return json(409, {});
    commits.push(body.message);
    if (method === 'DELETE') { files.delete(path); return json(200, {}); }
    files.set(path, Buffer.from(body.content, 'base64'));
    return json(old ? 200 : 201, { content: { sha: gitBlob(files.get(path)) } });
  };
  const provider = (options = {}) => createGitHubSyncProvider({ owner: 'o', repository: 'r', branch: 'main', path: 'synced', token: () => 't', fetcher, ...options });
  return { files, commits, provider, store: { put: (path, text) => files.set(`synced/${path}`, Buffer.from(text)), read: path => files.get(`synced/${path}`)?.toString() ?? null } };
}

function r2() {
  const objects = new Map();
  let etag = 0;
  const show = object => object && { ...object, arrayBuffer: async () => new Uint8Array(object.bytes).buffer };
  const save = (key, bytes, customMetadata) => { const object = { key, bytes: Buffer.from(bytes), size: bytes.length, etag: `e${++etag}`, uploaded: new Date(0), customMetadata }; objects.set(key, object); return object; };
  const bucket = {
    async list({ prefix, cursor, limit }) {
      const all = [...objects.values()].filter(o => o.key.startsWith(prefix)).sort((a, b) => a.key < b.key ? -1 : 1), start = Number(cursor ?? 0), size = Math.min(limit, 2);
      return { objects: all.slice(start, start + size), truncated: start + size < all.length, cursor: String(start + size) };
    },
    head: async key => show(objects.get(key)) ?? null, get: async key => show(objects.get(key)) ?? null,
    async put(key, bytes, { onlyIf, customMetadata, sha256 }) {
      assert.equal(hex('sha256', bytes), sha256);
      const current = objects.get(key);
      if (onlyIf instanceof Headers ? current : current?.etag !== onlyIf.etagMatches) return null;
      return show(save(key, bytes, customMetadata));
    },
    delete: async key => { objects.delete(key); },
  };
  return { objects, provider: () => createR2SyncProvider({ bucket, path: 'team/one' }),
    store: { put: (path, text) => save(`team/one/${path}`, Buffer.from(text), { sha256: hex('sha256', text) }), read: path => objects.get(`team/one/${path}`)?.bytes.toString() ?? null } };
}

async function computer(t, remote) {
  const root = await mkdtemp(join(tmpdir(), 'file-sync-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const providers = new FileSyncProviderRegistry();
  assert.equal(providers.register(remote).status, 'registered');
  const engine = new FileSyncEngine({ workspaceId: 'w', cacheProvider: createFolderSyncProvider({ root }), providers, ledger: createInMemoryFileSyncLedgerStore(),
    outbox: new FileSyncOutbox(createInMemoryFileSyncOutboxStore()), runtime: () => 'local', allowRemote: () => true, sleep: async () => {} });
  return {
    root, engine, id: remote.providerId,
    save: async (key, text) => { await mkdir(join(root, key, '..'), { recursive: true }); await writeFile(join(root, key), text); },
    load: key => readFile(join(root, key), 'utf8').catch(() => null),
    sync: async () => Object.fromEntries((await engine.reconcile(remote.providerId)).outcomes
      .filter(o => o.status !== 'already-synced').map(o => [o.fileKey, [o.status, o.direction ?? 'both', ...(o.status === 'error' ? [o.message] : [])].join(' ')])),
  };
}
const files = result => Object.fromEntries(Object.entries(result).filter(([key]) => key.includes('.')));

for (const [name, create] of Object.entries({ 'Google Drive': googleDrive, OneDrive: oneDrive, GitHub: gitHub, 'Cloudflare R2': r2 })) {
  test(`${name}: two computers share files without losing either one's work`, async t => {
    const remote = create();
    const one = await computer(t, remote.provider()), two = await computer(t, remote.provider());
    await one.save('notes/plan.md', '# Plan 保留');
    await one.save('notes/deep/data file.csv', 'a,b\n1,2\n');
    await two.save('notes/plan.md', 'a different plan');
    remote.store.put('from-remote.md', 'remote');
    assert.deepEqual(files(await one.sync()), { 'from-remote.md': 'transferred pull', 'notes/deep/data file.csv': 'transferred push', 'notes/plan.md': 'transferred push' });
    assert.equal(remote.store.read('notes/plan.md'), '# Plan 保留');
    assert.deepEqual(await one.sync(), {});
    assert.deepEqual(files(await two.sync()), { 'from-remote.md': 'transferred pull', 'notes/deep/data file.csv': 'transferred pull', 'notes/plan.md': 'conflict push' });
    assert.equal(await two.load('notes/plan.md'), 'a different plan');
    await two.save('notes/deep/data file.csv', 'a,b\n3,4\n');
    assert.equal((await two.sync())['notes/deep/data file.csv'], 'transferred push');
    assert.equal((await one.sync())['notes/deep/data file.csv'], 'transferred pull');
    assert.equal(await one.load('notes/deep/data file.csv'), 'a,b\n3,4\n');
    await rm(join(one.root, 'from-remote.md'));
    assert.deepEqual(files(await one.sync()), { 'from-remote.md': 'conflict both' });
    assert.equal(remote.store.read('from-remote.md'), 'remote');
    const pushed = await one.engine.push(one.id, { deleteExtraneous: true });
    assert.deepEqual(pushed.outcomes.filter(o => o.status !== 'already-synced').map(o => [o.fileKey, o.status]), [['from-remote.md', 'transferred']]);
    assert.equal(remote.store.read('from-remote.md'), null);
  });

  test(`${name}: a file changed after it was listed is refused, not overwritten`, async () => {
    const remote = create(), provider = remote.provider();
    remote.store.put('a.md', 'first');
    const [listed] = (await provider.list('', null, signal)).entries;
    remote.store.put('a.md', 'someone else');
    const bytes = Buffer.from('mine');
    await assert.rejects(provider.write({ entry: { ...listed, sizeBytes: 4 }, bytes, expectedRevision: listed.revision }, signal), { reason: 'conflict' });
    assert.equal(remote.store.read('a.md'), 'someone else');
  });
}

test('GitHub stays in its folder, writes one commit per file and needs a token to write', async () => {
  const remote = gitHub();
  const provider = remote.provider();
  await provider.list('', null, signal);
  await provider.write({ entry: { key: 'a b.md', kind: 'file' }, bytes: Buffer.from('x'), expectedRevision: null }, signal);
  assert.deepEqual(remote.commits, ['Save synced/a b.md']);
  assert.equal(remote.files.get('other/keep.md').toString(), 'outside the folder');
  await assert.rejects(remote.provider({ token: undefined }).write({ entry: { key: 'b.md', kind: 'file' }, bytes: Buffer.from('x'), expectedRevision: null }, signal));
  assert.throws(() => remote.provider({ owner: '..' }));
  assert.throws(() => remote.provider({ path: '../up' }));
  const partial = remote.provider({ fetcher: async () => json(200, { truncated: true, tree: [] }) });
  await assert.rejects(partial.list('', null, signal), { reason: 'limit-exceeded' });
});

test('R2 keeps one folder and never overwrites an object saved by another program unseen', async t => {
  const remote = r2();
  await remote.provider().write({ entry: { key: 'a.md', kind: 'file' }, bytes: Buffer.from('x'), expectedRevision: null }, signal);
  remote.objects.set('team/one-more/b.md', { ...remote.objects.get('team/one/a.md'), key: 'team/one-more/b.md' });
  remote.objects.get('team/one/a.md').customMetadata = {};
  assert.deepEqual((await remote.provider().list('', null, signal)).entries.map(entry => entry.key), ['a.md']);
  const here = await computer(t, remote.provider());
  await here.save('a.md', 'mine');
  assert.deepEqual(await here.sync(), { 'a.md': 'conflict push' });
});

test('the folder provider stays inside its folder and replaces files in one step', async t => {
  const here = await computer(t, r2().provider()), outside = await mkdtemp(join(tmpdir(), 'file-sync-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'secret.md'), 'secret');
  await symlink(outside, join(here.root, 'link'));
  await symlink(join(outside, 'secret.md'), join(here.root, 'file-link.md'));
  await here.save('.git/config', 'x');
  await here.save('ok.md', 'ok');
  const folder = createFolderSyncProvider({ root: here.root });
  assert.deepEqual((await folder.list('', null, signal)).entries.map(entry => entry.key), ['ok.md']);
  for (const key of ['link/secret.md', 'link/new.md']) {
    await assert.rejects(folder.write({ entry: { key, kind: 'file' }, bytes: Buffer.from('x') }, signal), { reason: 'unsupported-entry' });
    await assert.rejects(folder.read(key, signal));
  }
  await assert.rejects(folder.write({ entry: { key: 'file-link.md', kind: 'file' }, bytes: Buffer.from('x') }, signal), { reason: 'unsupported-entry' });
  await assert.rejects(folder.write({ entry: { key: '../up.md', kind: 'file' }, bytes: Buffer.from('x') }, signal));
  const entry = await folder.stat('ok.md', signal);
  await writeFile(join(here.root, 'ok.md'), 'edited meanwhile');
  await assert.rejects(folder.write({ entry, bytes: Buffer.from('late'), expectedRevision: entry.revision }, signal), { reason: 'conflict' });
  await assert.rejects(folder.delete('ok.md', signal, entry.revision), { reason: 'conflict' });
  await folder.write({ entry: { key: 'new/file.md', kind: 'file' }, bytes: Buffer.from('new'), expectedRevision: null }, signal);
  assert.equal((await stat(join(here.root, 'new/file.md'))).mode & 0o777, 0o600);
  assert.deepEqual((await readdir(here.root)).filter(name => name.startsWith('.file-sync-')), []);
  assert.equal(await readFile(join(outside, 'secret.md'), 'utf8'), 'secret');
  assert.throws(() => createFolderSyncProvider({ root: 'relative' }));
});

test('one oversized file is reported and the others still sync', async t => {
  const remote = r2(), here = await computer(t, remote.provider());
  await here.save('small.csv', 'a');
  await writeFile(join(here.root, 'large.csv'), Buffer.alloc(10 * 1024 * 1024 + 1));
  const result = await here.sync();
  assert.equal(result['small.csv'], 'transferred push');
  assert.match(result['large.csv'], /^error push File exceeds/);
});
