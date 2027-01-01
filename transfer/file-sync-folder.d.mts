import { type FileSyncProvider } from './file-sync/contract.mjs';
/**
 * A folder on this computer as the local side of a sync. It stays inside `root`,
 * never follows symbolic links, and replaces a file in one step.
 */
export declare const createFolderSyncProvider: (options: {
    root: string;
    providerId?: string;
    /** Names skipped wherever they appear. */
    ignore?: readonly string[];
}) => FileSyncProvider;
