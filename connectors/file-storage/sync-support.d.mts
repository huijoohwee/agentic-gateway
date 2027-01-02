import type { FileSyncEntry } from '../../transfer/file-sync/contract.mjs';
import { StorageRelayOperation, type StorageRelayFetch } from './operation.mjs';
/** One bounded, abortable provider call with errors the sync engine understands. */
export declare const runStorageCall: <Value>(signal: AbortSignal, fetcher: StorageRelayFetch | undefined, call: (operation: StorageRelayOperation) => Promise<Value>) => Promise<Value>;
export type StorageNode<Detail> = {
    entry: FileSyncEntry;
    detail: Detail;
};
/**
 * The last listing, reused to look files up during one batch. Every write still
 * names the version it replaces, so an old listing can only cause a refusal.
 */
export declare class StorageSnapshot<Detail> {
    private readonly load;
    private readonly now;
    private nodes;
    private loadedAt;
    constructor(load: (signal: AbortSignal) => Promise<Map<string, StorageNode<Detail>>>, now?: () => number);
    refresh(signal: AbortSignal): Promise<Map<string, StorageNode<Detail>>>;
    current(signal: AbortSignal): Promise<Map<string, StorageNode<Detail>>>;
    forget(): void;
}
export declare const listSnapshot: <Detail>(nodes: Map<string, StorageNode<Detail>>, prefix: string) => FileSyncEntry[];
export declare const assertExpectedRevision: (current: string | null, expected: string | null | undefined) => void;
