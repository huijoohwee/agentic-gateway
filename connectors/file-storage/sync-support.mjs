import { FileSyncOperationError } from '../../transfer/file-sync/errors.mjs';
import { StorageRelayError, StorageRelayOperation } from './operation.mjs';
const SNAPSHOT_TTL_MS = 5 * 60_000;
const toSyncError = (error) => {
    if (!(error instanceof StorageRelayError))
        return error;
    const reason = error.code === 'conflict'
        ? 'conflict'
        : error.code === 'timeout'
            ? 'timeout'
            : error.code === 'limit_exceeded' ? 'limit-exceeded' : 'failed';
    return new FileSyncOperationError(reason, `Storage request failed: ${error.code}`);
};
/** One bounded, abortable provider call with errors the sync engine understands. */
export const runStorageCall = async (signal, fetcher, call) => {
    if (signal.aborted)
        throw new FileSyncOperationError('timeout', 'File-sync deadline exceeded');
    const operation = new StorageRelayOperation({ fetcher });
    try {
        return await call(operation);
    }
    catch (error) {
        throw toSyncError(error);
    }
    finally {
        operation.dispose();
    }
};
/**
 * The last listing, reused to look files up during one batch. Every write still
 * names the version it replaces, so an old listing can only cause a refusal.
 */
export class StorageSnapshot {
    load;
    now;
    nodes = null;
    loadedAt = 0;
    constructor(load, now = Date.now) {
        this.load = load;
        this.now = now;
    }
    async refresh(signal) {
        this.nodes = await this.load(signal);
        this.loadedAt = this.now();
        return this.nodes;
    }
    async current(signal) {
        return this.nodes && this.now() - this.loadedAt < SNAPSHOT_TTL_MS ? this.nodes : this.refresh(signal);
    }
    forget() {
        this.nodes = null;
    }
}
export const listSnapshot = (nodes, prefix) => [...nodes.values()]
    .map(node => node.entry)
    .filter(entry => !prefix || entry.key === prefix || entry.key.startsWith(`${prefix}/`))
    .sort((left, right) => (left.key < right.key ? -1 : 1));
export const assertExpectedRevision = (current, expected) => {
    if (expected !== undefined && current !== expected) {
        throw new FileSyncOperationError('conflict', 'The stored file changed during sync');
    }
};
