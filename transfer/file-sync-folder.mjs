import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readdir, readFile, rename, rm, rmdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { FILE_SYNC_LIMITS, normalizeFileSyncKey } from './file-sync/contract.mjs';
import { FileSyncOperationError } from './file-sync/errors.mjs';
import { computeFileSyncHashes } from './file-sync/hashes.mjs';
const STAGED = /^\.file-sync-[0-9a-f-]{36}$/u;
const missing = (error) => {
    if (error.code === 'ENOENT')
        return null;
    throw error;
};
/**
 * A folder on this computer as the local side of a sync. It stays inside `root`,
 * never follows symbolic links, and replaces a file in one step.
 */
export const createFolderSyncProvider = (options) => {
    const { root } = options;
    if (!isAbsolute(root))
        throw new Error('Give the sync folder as an absolute path');
    const ignored = new Set(options.ignore ?? ['.git', '.DS_Store', 'node_modules']);
    const describe = async (key) => {
        const path = join(root, key);
        const info = await lstat(path).catch(missing);
        if (!info || (!info.isFile() && !info.isDirectory()))
            return null;
        const common = { key, entryType: 'standard', modifiedAtMs: info.mtimeMs };
        if (info.isDirectory())
            return { ...common, kind: 'directory', sizeBytes: 0, hashes: [], revision: null };
        // Too large to copy, so it is not read either. The marker matches nothing remote.
        const hashes = info.size > FILE_SYNC_LIMITS.maxTransferBytes
            ? [{ algorithm: 'local-size', value: `${info.size}-${Math.trunc(info.mtimeMs)}` }]
            : await computeFileSyncHashes(await readFile(path));
        return { ...common, kind: 'file', sizeBytes: info.size, hashes, revision: `${hashes[0].algorithm}:${hashes[0].value}` };
    };
    /** Refuses a path that passes through a link, so a sync cannot leave the folder. */
    const resolveParent = async (key, create) => {
        const segments = key.split('/').slice(0, -1);
        for (let count = 0; count <= segments.length; count += 1) {
            const path = join(root, ...segments.slice(0, count));
            let info = await lstat(path).catch(missing);
            if (!info && create && count > 0) {
                await mkdir(path, { mode: 0o700 }).catch(error => {
                    if (error.code !== 'EEXIST')
                        throw error;
                });
                info = await lstat(path);
            }
            if (!info)
                return;
            if (!info.isDirectory())
                throw new FileSyncOperationError('unsupported-entry', 'Part of this path is not a plain folder');
        }
    };
    const stat = async (rawKey) => {
        const key = normalizeFileSyncKey(rawKey);
        await resolveParent(key, false);
        return describe(key);
    };
    const check = async (key, expected) => {
        if (expected === undefined)
            return;
        if (((await describe(key))?.revision ?? null) !== expected) {
            throw new FileSyncOperationError('conflict', 'The local file changed during sync');
        }
    };
    return {
        providerId: options.providerId ?? 'local-folder',
        target: 'local-cache',
        async list(prefix, _cursor, signal) {
            if (!(await lstat(root)).isDirectory())
                throw new Error('The sync folder is not a plain folder');
            const entries = [];
            const folders = [''];
            for (let folder = folders.shift(); folder !== undefined; folder = folders.shift()) {
                for (const item of await readdir(join(root, folder), { withFileTypes: true })) {
                    if (signal.aborted)
                        throw new FileSyncOperationError('timeout', 'File-sync deadline exceeded');
                    if (ignored.has(item.name) || STAGED.test(item.name))
                        continue;
                    const key = folder ? `${folder}/${item.name}` : item.name;
                    const within = !prefix || key === prefix || key.startsWith(`${prefix}/`);
                    if (item.isDirectory() && (within || prefix.startsWith(`${key}/`)))
                        folders.push(key);
                    const entry = within ? await describe(key) : null;
                    if (entry)
                        entries.push(entry);
                }
            }
            return { entries, nextCursor: null, snapshotVersion: 'folder', complete: true };
        },
        stat,
        async read(key) {
            const entry = await stat(key);
            if (entry?.kind !== 'file')
                throw new Error('The local file no longer exists');
            return { entry, bytes: new Uint8Array(await readFile(join(root, entry.key))) };
        },
        async write({ entry, bytes, expectedRevision }) {
            const key = normalizeFileSyncKey(entry.key);
            await resolveParent(entry.kind === 'directory' ? `${key}/.` : key, true);
            if (entry.kind === 'directory')
                return (await describe(key));
            const path = join(root, key);
            const staged = join(path, '..', `.file-sync-${randomUUID()}`);
            const existing = await lstat(path).catch(missing);
            if (existing && !existing.isFile())
                throw new FileSyncOperationError('unsupported-entry', 'This path is not a plain file');
            try {
                const file = await open(staged, 'wx', existing ? existing.mode & 0o777 : 0o600);
                try {
                    await file.writeFile(bytes ?? new Uint8Array());
                    await file.sync();
                }
                finally {
                    await file.close();
                }
                // Checked last, to leave as little time as possible for another program to write.
                await check(key, expectedRevision);
                await rename(staged, path);
            }
            finally {
                await rm(staged, { force: true });
            }
            return (await describe(key));
        },
        async delete(rawKey, _signal, expectedRevision) {
            const key = normalizeFileSyncKey(rawKey);
            await resolveParent(key, false);
            await check(key, expectedRevision);
            const info = await lstat(join(root, key)).catch(missing);
            // A folder is removed only when it is already empty.
            if (info?.isDirectory())
                await rmdir(join(root, key));
            else if (info?.isFile())
                await rm(join(root, key));
        },
    };
};
