import { type FileSyncHashComputer, type FileSyncProvider, type PersistedFileSyncBinaryStore, type PersistedFileSyncCollection } from "./contract.mjs";
export interface PersistedCacheProviderOptions {
    providerId?: string;
    workspaceId: string;
    collection: PersistedFileSyncCollection;
    binaries: PersistedFileSyncBinaryStore;
    hashComputer: FileSyncHashComputer;
    binaryKeyFor?: (workspaceId: string, fileKey: string, revision: string) => string;
    nextRevision?: () => string;
}
export declare function createPersistedCacheProvider(options: PersistedCacheProviderOptions): FileSyncProvider;
