import { FILE_SYNC_LIMITS, normalizeFileSyncKey, } from '../../transfer/file-sync/contract.mjs';
import { computeFileSyncQuickXor, computeFileSyncSha256 } from './entry.mjs';
import { assertExpectedRevision, listSnapshot, runStorageCall, StorageSnapshot } from './sync-support.mjs';
const entryTypeOf = (entry) => entry.kind !== 'unsupported'
    ? 'standard'
    : entry.unsupportedReason === 'shortcut'
        ? 'shortcut'
        : entry.unsupportedReason === 'native-document' ? 'google-native' : 'graph-remote';
const toSyncEntry = (key, entry) => ({
    key,
    kind: entry.kind === 'directory' ? 'directory' : 'file',
    entryType: entryTypeOf(entry),
    sizeBytes: entry.size ?? 0,
    // Some uploads carry no content hash. The version then marks it as unknown, which never overwrites.
    hashes: entry.kind === 'directory' ? [] : [entry.hash ?? { algorithm: 'version', value: entry.versionTag.replace(/\s/gu, '_') }],
    revision: entry.versionTag,
    modifiedAtMs: null,
});
/** Lets a server-side host sync one Google Drive or OneDrive folder with the shared engine. */
export const createFileStorageSyncProvider = (options) => {
    const { storage, rootResourceId, fetcher } = options;
    const createKey = options.createIdempotencyKey ?? (() => crypto.randomUUID());
    const load = async (signal) => {
        const nodes = new Map();
        const folders = [{ path: '', resourceId: rootResourceId }];
        for (let folder = folders.shift(); folder; folder = folders.shift()) {
            const { path, resourceId } = folder;
            let cursor = null;
            do {
                const page = await runStorageCall(signal, fetcher, operation => storage.listPage({
                    parentResourceId: resourceId, cursor, limit: FILE_SYNC_LIMITS.defaultPageSize, operation,
                }));
                if (page.incomplete)
                    throw new Error('Storage returned a partial listing');
                for (const detail of page.entries) {
                    const key = normalizeFileSyncKey(path ? `${path}/${detail.name}` : detail.name);
                    if (nodes.has(key))
                        throw new Error('Two stored files share one path');
                    nodes.set(key, { entry: toSyncEntry(key, detail), detail });
                    if (detail.kind === 'directory')
                        folders.push({ path: key, resourceId: detail.resourceId });
                }
                if (nodes.size > FILE_SYNC_LIMITS.outboxCapacity)
                    throw new Error('The storage folder holds too many files');
                cursor = page.nextCursor;
            } while (cursor !== null);
        }
        return nodes;
    };
    const snapshot = new StorageSnapshot(load);
    const guarded = async (work) => {
        try {
            return await work();
        }
        catch (error) {
            snapshot.forget();
            throw error;
        }
    };
    const ensureFolder = async (path, signal) => {
        if (!path)
            return rootResourceId;
        const nodes = await snapshot.current(signal);
        const known = nodes.get(path);
        if (known) {
            if (known.detail.kind !== 'directory')
                throw new Error('A stored file has the name of this folder');
            return known.detail.resourceId;
        }
        const index = path.lastIndexOf('/');
        const parentResourceId = await ensureFolder(path.slice(0, Math.max(index, 0)), signal);
        const detail = await runStorageCall(signal, fetcher, operation => storage.createDirectory({
            parentResourceId, name: path.slice(index + 1), idempotencyKey: createKey(), operation,
        }));
        nodes.set(path, { entry: toSyncEntry(path, detail), detail });
        return detail.resourceId;
    };
    return {
        providerId: options.providerId ?? storage.providerType,
        backend: storage.providerType,
        target: 'external-file-storage',
        async list(prefix, _cursor, signal) {
            return {
                entries: listSnapshot(await snapshot.refresh(signal), prefix),
                nextCursor: null, snapshotVersion: 'storage', complete: true,
            };
        },
        async stat(key, signal) {
            return (await snapshot.current(signal)).get(key)?.entry ?? null;
        },
        read: (key, signal) => guarded(async () => {
            const node = (await snapshot.current(signal)).get(key);
            if (!node)
                throw new Error('The stored file no longer exists');
            const result = await runStorageCall(signal, fetcher, operation => storage.read({
                resourceId: node.detail.resourceId, expectedVersion: node.detail.versionTag, operation,
            }));
            return { entry: toSyncEntry(key, result.entry), bytes: result.bytes };
        }),
        write: ({ entry, bytes, expectedRevision }, signal) => guarded(async () => {
            const nodes = await snapshot.current(signal);
            const current = nodes.get(entry.key) ?? null;
            assertExpectedRevision(current?.entry.revision ?? null, expectedRevision);
            if (entry.kind === 'directory') {
                await ensureFolder(entry.key, signal);
                return nodes.get(entry.key).entry;
            }
            const index = entry.key.lastIndexOf('/');
            const parentResourceId = await ensureFolder(entry.key.slice(0, Math.max(index, 0)), signal);
            const body = bytes ?? new Uint8Array();
            const expectedHash = storage.providerType === 'one-drive'
                ? computeFileSyncQuickXor(body)
                : await computeFileSyncSha256(body);
            const detail = await runStorageCall(signal, fetcher, operation => storage.writeFile({
                resourceId: current?.detail.resourceId ?? null, parentResourceId, name: entry.key.slice(index + 1),
                expectedVersion: current?.detail.versionTag ?? null, mimeType: 'application/octet-stream',
                bytes: body, expectedHash, idempotencyKey: createKey(), operation,
            }));
            const written = toSyncEntry(entry.key, detail);
            nodes.set(entry.key, { entry: written, detail });
            return written;
        }),
        /** Moves the file to the provider's trash. */
        delete: (key, signal, expectedRevision) => guarded(async () => {
            const nodes = await snapshot.current(signal);
            const node = nodes.get(key);
            assertExpectedRevision(node?.entry.revision ?? null, expectedRevision);
            if (!node)
                return;
            await runStorageCall(signal, fetcher, operation => storage.trash({
                resourceId: node.detail.resourceId, expectedVersion: node.detail.versionTag, operation,
            }));
            nodes.delete(key);
        }),
    };
};
