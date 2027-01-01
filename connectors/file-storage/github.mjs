import { normalizeFileSyncKey } from '../../transfer/file-sync/contract.mjs';
import { FileSyncOperationError } from '../../transfer/file-sync/errors.mjs';
import { computeGitBlobHash } from '../../transfer/file-sync/hashes.mjs';
import { discardStorageRelayResponse, mapStorageRelayUpstreamStatus, readStorageRelayJsonResponse, readStorageRelayResponseBytes, StorageRelayError, } from './operation.mjs';
import { assertExpectedRevision, listSnapshot, runStorageCall, StorageSnapshot } from './sync-support.mjs';
const API = 'https://api.github.com';
const SHA = /^[0-9a-f]{40}$/u;
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');
const encodeBase64 = (bytes) => {
    let binary = '';
    for (let offset = 0; offset < bytes.byteLength; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
};
const fileEntry = (key, sha, sizeBytes, entryType = 'standard') => ({
    key, kind: 'file', entryType, sizeBytes, hashes: [{ algorithm: 'git-blob', value: sha }], revision: sha, modifiedAtMs: null,
});
/**
 * One folder on one branch. Each write or delete is its own commit, and GitHub
 * refuses it if the file moved on. Branch protection still applies.
 */
export const createGitHubSyncProvider = (options) => {
    for (const name of [options.owner, options.repository]) {
        if (!/^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/u.test(name))
            throw new Error('Invalid GitHub repository');
    }
    if (!/^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/u.test(options.branch))
        throw new Error('Invalid GitHub branch');
    const root = normalizeFileSyncKey(options.path ?? '', { allowRoot: true });
    const repository = `${API}/repos/${options.owner}/${options.repository}`;
    const pathOf = (key) => (root ? `${root}/${normalizeFileSyncKey(key)}` : normalizeFileSyncKey(key));
    const message = options.commitMessage ?? ((operation, path) => `${operation === 'save' ? 'Save' : 'Delete'} ${path}`);
    const request = async (operation, url, init = {}) => {
        const headers = new Headers({
            accept: init.accept ?? 'application/vnd.github+json', 'user-agent': 'agentic-gateway', 'x-github-api-version': '2022-11-28',
        });
        const token = await options.token?.();
        if (token)
            headers.set('authorization', `Bearer ${token}`);
        else if (init.method)
            throw new StorageRelayError({ code: 'provider_not_configured', status: 503 });
        if (init.body !== undefined)
            headers.set('content-type', 'application/json');
        return operation.fetch(url, {
            method: init.method ?? 'GET', headers, redirect: 'manual',
            ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        });
    };
    const fail = async (response) => {
        await discardStorageRelayResponse(response);
        // 422 is GitHub's answer when a file exists but the request named no version.
        throw response.status === 422
            ? new StorageRelayError({ code: 'conflict', status: 409 })
            : mapStorageRelayUpstreamStatus(response.status);
    };
    const load = (signal) => runStorageCall(signal, options.fetcher, async (operation) => {
        const nodes = new Map();
        const response = await request(operation, `${repository}/git/trees/${encodeURIComponent(options.branch)}?recursive=1`);
        if (response.status === 409) { // An empty repository has no tree yet.
            await discardStorageRelayResponse(response);
            return nodes;
        }
        if (response.status !== 200)
            return fail(response);
        const body = await readStorageRelayJsonResponse(response, operation.budget);
        if (!Array.isArray(body.tree) || body.truncated !== false) {
            throw new StorageRelayError({ code: 'limit_exceeded', status: 413 });
        }
        for (const item of body.tree) {
            if (typeof item.path !== 'string' || item.type === 'tree')
                continue;
            if (root && !item.path.startsWith(`${root}/`))
                continue;
            if (typeof item.sha !== 'string' || !SHA.test(item.sha))
                throw new StorageRelayError({ code: 'invalid_response', status: 502 });
            const key = normalizeFileSyncKey(root ? item.path.slice(root.length + 1) : item.path);
            const plain = item.type === 'blob' && item.mode !== '120000';
            nodes.set(key, { entry: fileEntry(key, item.sha, plain ? Number(item.size) : 0, plain ? 'standard' : 'shortcut'), detail: null });
        }
        return nodes;
    });
    const snapshot = new StorageSnapshot(load);
    const change = (signal, call) => runStorageCall(signal, options.fetcher, call).catch(error => {
        snapshot.forget();
        throw error;
    });
    return {
        providerId: options.providerId ?? 'github',
        backend: 'github',
        target: 'external-file-storage',
        directories: false,
        async list(prefix, _cursor, signal) {
            return { entries: listSnapshot(await snapshot.refresh(signal), prefix), nextCursor: null, snapshotVersion: 'github', complete: true };
        },
        async stat(key, signal) {
            return (await snapshot.current(signal)).get(key)?.entry ?? null;
        },
        async read(key, signal) {
            const entry = (await snapshot.current(signal)).get(key)?.entry;
            if (!entry?.revision)
                throw new Error('The repository file no longer exists');
            return runStorageCall(signal, options.fetcher, async (operation) => {
                const response = await request(operation, `${repository}/git/blobs/${entry.revision}`, { accept: 'application/vnd.github.raw+json' });
                if (response.status !== 200)
                    return fail(response);
                const bytes = await readStorageRelayResponseBytes(response, operation.budget);
                if ((await computeGitBlobHash(bytes)).value !== entry.revision)
                    throw new StorageRelayError({ code: 'invalid_response', status: 502 });
                return { entry, bytes };
            });
        },
        async write({ entry, bytes, expectedRevision }, signal) {
            if (entry.kind === 'directory')
                throw new FileSyncOperationError('unsupported-entry', 'Git does not store empty folders');
            const nodes = await snapshot.current(signal);
            const current = nodes.get(entry.key)?.entry.revision ?? null;
            assertExpectedRevision(current, expectedRevision);
            const body = bytes ?? new Uint8Array();
            const expected = (await computeGitBlobHash(body)).value;
            const path = pathOf(entry.key);
            return change(signal, async (operation) => {
                const response = await request(operation, `${repository}/contents/${encodePath(path)}`, {
                    method: 'PUT',
                    body: { message: message('save', path), branch: options.branch, content: encodeBase64(body), ...(current ? { sha: current } : {}) },
                });
                if (response.status !== 200 && response.status !== 201)
                    return fail(response);
                const saved = await readStorageRelayJsonResponse(response, operation.budget);
                if (saved.content?.sha !== expected)
                    throw new StorageRelayError({ code: 'invalid_response', status: 502 });
                const written = fileEntry(entry.key, expected, body.byteLength);
                nodes.set(entry.key, { entry: written, detail: null });
                return written;
            });
        },
        async delete(key, signal, expectedRevision) {
            const nodes = await snapshot.current(signal);
            const current = nodes.get(key)?.entry.revision ?? null;
            assertExpectedRevision(current, expectedRevision);
            if (!current)
                return;
            const path = pathOf(key);
            await change(signal, async (operation) => {
                const response = await request(operation, `${repository}/contents/${encodePath(path)}`, {
                    method: 'DELETE', body: { message: message('delete', path), branch: options.branch, sha: current },
                });
                if (response.status !== 200)
                    return fail(response);
                await discardStorageRelayResponse(response);
            });
            nodes.delete(key);
        },
    };
};
