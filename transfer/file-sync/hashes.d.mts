import type { FileSyncEntry, FileSyncHash, FileSyncLedgerSide } from "./contract.mjs";
export type FileSyncHashComparison = {
    status: "equal";
    hash: FileSyncHash;
} | {
    status: "different";
    algorithm: string;
} | {
    status: "unknown";
};
export declare function normalizeFileSyncHashes(hashes: readonly FileSyncHash[]): FileSyncHash[];
export declare function compareFileSyncHashes(left: readonly FileSyncHash[], right: readonly FileSyncHash[]): FileSyncHashComparison;
export declare function compareFileSyncContent(left: FileSyncEntry | FileSyncLedgerSide | null, right: FileSyncEntry | FileSyncLedgerSide | null): FileSyncHashComparison;
export declare function hasFileSyncSideChanged(current: FileSyncEntry | null, baseline: FileSyncLedgerSide | null): boolean;
/** OneDrive's content hash, so a local file can be compared without downloading. */
export declare const computeQuickXor: (bytes: Uint8Array) => FileSyncHash;
/** Git's own file ID, so a local file can be compared with a repository listing. */
export declare function computeGitBlobHash(bytes: Uint8Array): Promise<FileSyncHash>;
/** Every hash a supported remote can report. A local provider gives all of them. */
export declare function computeFileSyncHashes(bytes: Uint8Array): Promise<FileSyncHash[]>;
