import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  FILE_SYNC_BACKENDS,
  FileSyncEngine,
  FileSyncOperationError,
  FileSyncOutbox,
  FileSyncProviderRegistry,
  createFileSyncFilter,
  createInMemoryFileSyncOutboxStore,
  createPersistedCacheProvider,
} from 'agentic-gateway/transfer/file-sync';
import { createSyncSettings, shouldAutosave } from 'agentic-gateway/transfer/sync-settings';

const signal = new AbortController().signal;
const text = value => new TextEncoder().encode(value);
const hashes = bytes => [{ algorithm: 'sha256', value: createHash('sha256').update(bytes).digest('hex') }];

function memoryRemote({ backend = 'google-drive', target = 'external-file-storage' } = {}) {
  const files = new Map();
  let revision = 0;
  const remote = {
    providerId: 'remote', backend, target, files, complete: true, writes: 0, deletes: 0, failWrites: 0,
    seed(key, value) {
      const bytes = text(value);
      files.set(key, { bytes, entry: { key, kind: 'file', entryType: 'standard', sizeBytes: bytes.length,
        hashes: hashes(bytes), revision: `r${++revision}`, modifiedAtMs: null } });
    },
    async list(prefix) {
      const entries = [...files.values()].map(file => file.entry)
        .filter(entry => !prefix || entry.key === prefix || entry.key.startsWith(`${prefix}/`));
      return { entries, nextCursor: null, snapshotVersion: 'v1', complete: remote.complete };
    },
    async stat(key) { return files.get(key)?.entry ?? null; },
    async read(key) { return files.get(key); },
    async write({ entry, bytes, expectedRevision }) {
      remote.writes += 1;
      if (remote.failWrites-- > 0) throw new Error('unavailable');
      if (expectedRevision !== undefined && (files.get(entry.key)?.entry.revision ?? null) !== expectedRevision) {
        throw new FileSyncOperationError('conflict', 'changed');
      }
      remote.seed(entry.key, new TextDecoder().decode(bytes));
      return files.get(entry.key).entry;
    },
    async delete(key) { remote.deletes += 1; files.delete(key); },
  };
  return remote;
}

/** One device: its own cache, ledger and outbox against a shared remote. */
function device(remote, options = {}) {
  const records = new Map();
  const bodies = new Map();
  const ledger = new Map();
  const cache = createPersistedCacheProvider({
    workspaceId: 'w',
    hashComputer: { compute: async bytes => hashes(bytes) },
    binaries: {
      read: async key => bodies.get(key) ?? null,
      write: async (key, bytes) => { bodies.set(key, bytes); },
      delete: async key => { bodies.delete(key); },
    },
    collection: {
      listPage: async ({ prefix }) => ({
        records: [...records.values()].filter(r => !prefix || r.key === prefix || r.key.startsWith(`${prefix}/`)),
        nextCursor: null, snapshotVersion: 'c1', complete: true,
      }),
      get: async (_workspace, key) => records.get(key) ?? null,
      put: async record => { records.set(record.key, record); },
      delete: async (_workspace, key) => { records.delete(key); },
    },
  });
  const providers = new FileSyncProviderRegistry();
  assert.equal(providers.register(remote).status, 'registered');
  const outbox = new FileSyncOutbox(createInMemoryFileSyncOutboxStore());
  const engine = new FileSyncEngine({
    workspaceId: 'w', cacheProvider: cache, providers, outbox,
    ledger: { get: async (_w, _p, key) => ledger.get(key) ?? null, put: async record => { ledger.set(record.fileKey, record); } },
    runtime: () => 'dev', sleep: async () => {}, ...options,
  });
  return {
    engine, ledger, outbox,
    async save(key, value) {
      const bytes = text(value);
      const current = await cache.stat(key, signal);
      await cache.write({ bytes, expectedRevision: current?.revision ?? null, entry: { key, kind: 'file', entryType: 'standard',
        sizeBytes: bytes.length, hashes: hashes(bytes), revision: null, modifiedAtMs: null } }, signal);
    },
    async load(key) {
      return await cache.stat(key, signal) ? new TextDecoder().decode((await cache.read(key, signal)).bytes) : null;
    },
    remove: async key => { records.delete(key); },
  };
}
const statuses = result => Object.fromEntries(result.outcomes.map(o => [o.fileKey, o.status]));
const remoteText = (remote, key) => new TextDecoder().decode(remote.files.get(key).bytes);

test('only the four supported backends register', () => {
  assert.deepEqual([...FILE_SYNC_BACKENDS], ['cloudflare', 'github', 'google-drive', 'one-drive']);
  const registry = new FileSyncProviderRegistry();
  for (const backend of ['other', undefined]) {
    assert.equal(registry.register({ ...memoryRemote(), backend }).status, 'unsupported-backend');
  }
  assert.equal(registry.register(memoryRemote()).status, 'registered');
  assert.equal(registry.register(memoryRemote()).status, 'duplicate-id');
});

test('a second device never overwrites a file it has not synced before', async () => {
  const remote = memoryRemote();
  const first = device(remote), second = device(remote);
  await first.save('notes/a.md', 'first');
  assert.deepEqual(statuses(await first.engine.push('remote')), { 'notes/a.md': 'transferred' });
  await second.save('notes/a.md', 'second');
  assert.deepEqual(statuses(await second.engine.push('remote')), { 'notes/a.md': 'conflict' });
  assert.deepEqual(statuses(await second.engine.pull('remote')), { 'notes/a.md': 'conflict' });
  assert.equal(remoteText(remote, 'notes/a.md'), 'first');
  assert.equal(await second.load('notes/a.md'), 'second');
});

test('a conflict stays a conflict until someone chooses a side', async () => {
  const remote = memoryRemote(), local = device(remote);
  await local.save('a.md', 'base');
  await local.engine.push('remote');
  await local.save('a.md', 'mine');
  remote.seed('a.md', 'theirs');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    assert.equal(statuses(await local.engine.push('remote'))['a.md'], 'conflict');
    assert.equal(remoteText(remote, 'a.md'), 'theirs');
  }
  assert.equal(statuses(await local.engine.push('remote', { onConflict: 'take-source' }))['a.md'], 'transferred');
  assert.equal(remoteText(remote, 'a.md'), 'mine');
  assert.equal(statuses(await local.engine.push('remote'))['a.md'], 'already-synced');
});

test('pull keeps a local edit when the remote copy did not change', async () => {
  const remote = memoryRemote(), local = device(remote);
  remote.seed('a.md', 'base');
  await local.engine.pull('remote');
  await local.save('a.md', 'edited');
  assert.equal(statuses(await local.engine.pull('remote'))['a.md'], 'conflict');
  assert.equal(await local.load('a.md'), 'edited');
});

test('reconcile carries one-sided changes both ways and keeps deletions and double edits', async () => {
  const remote = memoryRemote(), one = device(remote), two = device(remote);
  for (const key of ['edit-one.md', 'edit-two.md', 'both.md', 'gone.md']) await one.save(key, 'base');
  await one.engine.reconcile('remote');
  await two.engine.reconcile('remote');
  await one.save('edit-one.md', 'by one');
  await one.save('both.md', 'by one');
  await two.save('edit-two.md', 'by two');
  await two.save('both.md', 'by two');
  await two.save('new.md', 'new');
  await two.remove('gone.md');
  await one.engine.reconcile('remote');
  const writes = remote.writes;
  const plan = await two.engine.previewReconcile('remote');
  assert.equal(remote.writes, writes);
  assert.deepEqual(Object.fromEntries(plan.items.map(item => [item.fileKey, [item.action, item.direction]])), {
    'both.md': ['conflict', 'push'], 'edit-one.md': ['copy', 'pull'], 'edit-two.md': ['copy', 'push'],
    'gone.md': ['conflict', null], 'new.md': ['copy', 'push'],
  });
  const second = await two.engine.reconcile('remote');
  assert.equal(second.complete, true);
  assert.deepEqual(Object.fromEntries(second.outcomes.map(o => [o.fileKey, [o.status, o.direction]])), {
    'both.md': ['conflict', 'push'], 'edit-one.md': ['transferred', 'pull'], 'edit-two.md': ['transferred', 'push'],
    'gone.md': ['conflict', null], 'new.md': ['transferred', 'push'],
  });
  await one.engine.reconcile('remote');
  assert.equal(await two.load('edit-one.md'), 'by one');
  assert.equal(await one.load('edit-two.md'), 'by two');
  assert.equal(await one.load('new.md'), 'new');
  assert.equal(await two.load('both.md'), 'by two');
  assert.equal(remoteText(remote, 'both.md'), 'by one');
  assert.equal(remote.deletes, 0);
});

test('reconcile does nothing on a partial listing', async () => {
  const remote = memoryRemote(), local = device(remote);
  await local.save('a.md', 'a');
  remote.complete = false;
  const result = await local.engine.reconcile('remote');
  assert.equal(result.complete, false);
  assert.equal(remote.writes, 0);
});

test('preview matches the later run and writes nothing', async () => {
  const remote = memoryRemote(), local = device(remote);
  await local.save('docs/synced.md', 'same');
  await local.save('docs/stale.md', 'old');
  await local.engine.push('remote');
  await local.remove('docs/stale.md');
  remote.seed('docs/theirs.md', 'never synced');
  await local.save('docs/new.md', 'new file');
  const ledgerBefore = JSON.stringify([...local.ledger]);
  const writes = remote.writes;
  const options = { prefix: 'docs', deleteExtraneous: true };
  const preview = await local.engine.preview('push', 'remote', options);
  assert.deepEqual(Object.fromEntries(preview.items.map(item => [item.fileKey, item.action])), {
    'docs/new.md': 'copy', 'docs/synced.md': 'unchanged', 'docs/stale.md': 'delete', 'docs/theirs.md': 'conflict',
  });
  assert.equal(preview.bytesToCopy, 8);
  assert.equal(preview.complete, true);
  assert.equal(remote.writes, writes);
  assert.equal(JSON.stringify([...local.ledger]), ledgerBefore);
  assert.deepEqual(statuses(await local.engine.push('remote', options)), {
    'docs/new.md': 'transferred', 'docs/synced.md': 'already-synced', 'docs/stale.md': 'transferred', 'docs/theirs.md': 'conflict',
  });
  assert.deepEqual([...remote.files.keys()].sort(), ['docs/new.md', 'docs/synced.md', 'docs/theirs.md']);
});

test('a batch over the deletion limit deletes nothing', async () => {
  const remote = memoryRemote(), local = device(remote);
  for (const key of ['a.md', 'b.md', 'c.md']) await local.save(key, key);
  await local.engine.push('remote');
  await local.remove('a.md');
  await local.remove('b.md');
  const options = { deleteExtraneous: true, maxDeletions: 1 };
  assert.equal((await local.engine.preview('push', 'remote', options)).deletionFenced, true);
  const result = await local.engine.push('remote', options);
  assert.equal(result.deletionFenced, true);
  assert.equal(result.outcomes.at(-1).reason, 'limit-exceeded');
  assert.equal(remote.files.size, 3);
});

test('filters choose files, exclusions win, and hidden files are never deleted', async () => {
  const filter = createFileSyncFilter({ include: ['docs/**'], exclude: ['**/*.tmp', 'docs/draft-?/**'] });
  assert.deepEqual(['docs/a.md', 'docs/x/a.tmp', 'docs/draft-1/a.md', 'docs/draft-10/a.md', 'other.md'].map(filter),
    [true, false, false, true, false]);
  assert.equal(createFileSyncFilter({})('any/file'), true);
  assert.throws(() => createFileSyncFilter({ include: ['../x'] }));
  const slow = createFileSyncFilter({ include: [`${'*a'.repeat(100)}b`] });
  assert.equal(slow('a'.repeat(1000)), false);
  const remote = memoryRemote(), local = device(remote);
  await local.save('docs/a.tmp', 'x');
  await local.engine.push('remote');
  await local.remove('docs/a.tmp');
  await local.engine.push('remote', { filter, deleteExtraneous: true });
  assert.ok(remote.files.has('docs/a.tmp'));
});

test('the host decides which remotes may run; the default allows Dev external storage only', async () => {
  for (const [remote, options] of [
    [memoryRemote(), { runtime: () => 'production' }],
    [memoryRemote({ backend: 'cloudflare', target: 'cloudflare-resource' }), {}],
  ]) {
    remote.seed('a.md', 'a');
    const blocked = device(remote, options);
    assert.equal((await blocked.engine.pull('remote')).outcomes[0].reason, 'runtime-forbidden');
    assert.match((await blocked.engine.preview('pull', 'remote')).message, /not allowed/);
    assert.equal((await blocked.engine.reconcile('remote')).outcomes[0].reason, 'runtime-forbidden');
    const allowed = device(remote, { ...options, allowRemote: candidate => candidate.backend === remote.backend });
    assert.equal(statuses(await allowed.engine.pull('remote'))['a.md'], 'transferred');
  }
});

test('offline transfers replay in order with bounded retries, and failures are retained', async () => {
  const sleeps = [];
  const remote = memoryRemote(), local = device(remote, { sleep: async ms => { sleeps.push(ms); } });
  await local.save('a.md', 'a');
  await local.save('b.md', 'b');
  await local.engine.push('remote', { mode: 'offline' });
  assert.equal(remote.writes, 0);
  remote.failWrites = 2;
  assert.deepEqual((await local.engine.drainOutbox()).map(o => [o.fileKey, o.status]), [['a.md', 'transferred'], ['b.md', 'transferred']]);
  assert.deepEqual(sleeps, [1000, 2000]);
  await local.save('a.md', 'a2');
  await local.engine.queueTransfer('remote', 'push', 'a.md');
  remote.failWrites = 3;
  assert.equal((await local.engine.drainOutbox())[0].status, 'error');
  assert.equal((await local.outbox.list())[0].state, 'failed');
});

test('errors never carry credentials or provider addresses', async () => {
  const remote = memoryRemote(), local = device(remote);
  remote.seed('a.md', 'a');
  remote.stat = async () => { throw new Error('Bearer abc.def token=hunter22 https://private.example/x?sig=1'); };
  const serialized = JSON.stringify(await local.engine.pull('remote'));
  assert.doesNotMatch(serialized, /abc\.def|hunter22|private\.example/);
  assert.match(serialized, /redacted/);
});

test('sync choices belong to one account and workspace, and a new account starts off', () => {
  const values = new Map();
  let account = null;
  const settings = createSyncSettings({
    account: () => account,
    storage: () => ({ getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } }),
  });
  assert.equal(settings.readEnabled('sync', true), true);
  account = { userId: 'u:1', workspaceId: 'w' };
  assert.equal(settings.readEnabled('sync', true), false);
  assert.equal(settings.writeEnabled('sync', true), true);
  assert.equal(settings.writePath('path', '/notes'), true);
  assert.equal(settings.readEnabled('sync', true), true);
  account = { userId: 'u', workspaceId: '1:w' };
  assert.equal(settings.readChoice('sync'), null);
  assert.equal(settings.readPath('path'), '/');
  const broken = createSyncSettings({ account: () => null, storage: () => { throw new Error('denied'); } });
  assert.equal(broken.readEnabled('sync', true), true);
  assert.equal(broken.writeEnabled('sync', true), false);
});

test('autosave waits for the loaded document to change and settle', () => {
  const base = { enabled: true, path: '/a.md', lastLoaded: { path: '/a.md', text: 'old' }, activeText: 'new', debouncedText: 'new' };
  assert.equal(shouldAutosave(base), true);
  for (const change of [{ enabled: false }, { path: null }, { path: '/b.md' }, { lastLoaded: null },
    { activeText: 'old', debouncedText: 'old' }, { debouncedText: 'ne' }]) {
    assert.equal(shouldAutosave({ ...base, ...change }), false);
  }
});
