import { type FileSyncDirection, type FileSyncEntry, type FileSyncHash, type FileSyncLedgerRecord } from "./contract.mjs";
export type FileSyncConflictPolicy = "retain" | "take-source";
export type FileSyncTransferDecision = {
    action: "unsupported";
} | {
    action: "unchanged";
    matchedHash?: FileSyncHash;
} | {
    action: "conflict";
} | {
    action: "copy";
};
/**
 * One rule for preview and execution. The destination is overwritten only when
 * it still matches what this device last synced; anything else is kept.
 */
export declare function decideFileSyncTransfer(args: {
    direction: FileSyncDirection;
    source: FileSyncEntry;
    destination: FileSyncEntry | null;
    baseline: FileSyncLedgerRecord | null;
    onConflict?: FileSyncConflictPolicy;
}): FileSyncTransferDecision;
/** A destination-only file may be deleted only if it is an unchanged synced copy. */
export declare function mayDeleteFileSyncDestination(direction: FileSyncDirection, destination: FileSyncEntry, baseline: FileSyncLedgerRecord | null): boolean;
