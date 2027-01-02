import { type FileSyncProvider } from '../../transfer/file-sync/contract.mjs';
import { type StorageRelayFetch } from './operation.mjs';
/**
 * One folder on one branch. Each write or delete is its own commit, and GitHub
 * refuses it if the file moved on. Branch protection still applies.
 */
export declare const createGitHubSyncProvider: (options: {
    owner: string;
    repository: string;
    branch: string;
    /** Folder in the repository. Keys are relative to it. */
    path?: string;
    /** Omit for public, read-only use. */
    token?: () => string | Promise<string>;
    providerId?: string;
    commitMessage?: (operation: "save" | "delete", path: string) => string;
    fetcher?: StorageRelayFetch;
}) => FileSyncProvider;
