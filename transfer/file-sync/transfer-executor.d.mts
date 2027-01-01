import { type FileSyncDirection, type FileSyncEntry, type FileSyncLedgerStore, type FileSyncProvider, type FileSyncTransferResult } from "./contract.mjs";
import { type FileSyncConflictPolicy } from "./classify.mjs";
import { type FileSyncDeadlineFactory } from "./operation-support.mjs";
export interface FileSyncTransferExecutorOptions {
    workspaceId: string;
    cacheProvider: FileSyncProvider;
    ledger: FileSyncLedgerStore;
    now: () => number;
    createDeadline: FileSyncDeadlineFactory;
}
export declare class FileSyncTransferExecutor {
    private readonly options;
    constructor(options: FileSyncTransferExecutorOptions);
    transfer(direction: FileSyncDirection, remote: FileSyncProvider, fileKey: string, onConflict?: FileSyncConflictPolicy): Promise<FileSyncTransferResult>;
    deleteDestination(direction: FileSyncDirection, remote: FileSyncProvider, destinationEntry: FileSyncEntry): Promise<FileSyncTransferResult>;
    /** Keeps the last agreed baseline, so a conflict stays a conflict until resolved. */
    private recordConflict;
    private readBoundedBody;
    private recordTerminal;
    private putLedger;
}
