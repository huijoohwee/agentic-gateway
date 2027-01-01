import { type FileSyncProvider } from '../../transfer/file-sync/contract.mjs';
import { type FileStorageProvider } from './entry.mjs';
import type { StorageRelayFetch } from './operation.mjs';
/** Lets a server-side host sync one Google Drive or OneDrive folder with the shared engine. */
export declare const createFileStorageSyncProvider: (options: {
    storage: FileStorageProvider;
    rootResourceId: string;
    providerId?: string;
    fetcher?: StorageRelayFetch;
    createIdempotencyKey?: () => string;
}) => FileSyncProvider;
