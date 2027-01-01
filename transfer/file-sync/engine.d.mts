import { type FileSyncBatchResult, type FileSyncDirection, type FileSyncEntry, type FileSyncLedgerStore, type FileSyncProvider, type FileSyncRuntime, type FileSyncTransferResult } from "./contract.mjs";
import { type FileSyncDeadlineFactory } from "./operation-support.mjs";
import { type FileSyncConflictPolicy } from "./classify.mjs";
import type { FileSyncFilter } from "./filter.mjs";
import { FileSyncOutbox } from "./outbox.mjs";
import { FileSyncProviderRegistry } from "./provider-registry.mjs";
export interface FileSyncEngineOptions {
    workspaceId: string;
    cacheProvider: FileSyncProvider;
    providers: FileSyncProviderRegistry;
    ledger: FileSyncLedgerStore;
    outbox: FileSyncOutbox;
    runtime: () => FileSyncRuntime;
    /** Replaces the default Dev-only external-storage rule; the host owns this decision. */
    allowRemote?: (remote: FileSyncProvider, runtime: FileSyncRuntime) => boolean;
    now?: () => number;
    sleep?: (delayMs: number) => Promise<void>;
    createDeadline?: FileSyncDeadlineFactory;
}
export interface FileSyncBatchOptions {
    prefix?: string;
    deleteExtraneous?: boolean;
    mode?: "online" | "offline";
    plannedEntries?: FileSyncEntry[];
    filter?: FileSyncFilter;
    /** `retain` (default) keeps both versions; `take-source` is an explicit choice. */
    onConflict?: FileSyncConflictPolicy;
    /** A batch that would delete more than this deletes nothing. */
    maxDeletions?: number;
}
export type FileSyncPreviewAction = "copy" | "unchanged" | "conflict" | "unsupported" | "delete";
export interface FileSyncPreviewItem {
    fileKey: string;
    action: FileSyncPreviewAction;
    sizeBytes: number;
}
export interface FileSyncPreview {
    providerId: string;
    direction: FileSyncDirection;
    items: FileSyncPreviewItem[];
    bytesToCopy: number;
    complete: boolean;
    deletionFenced: boolean;
    message?: string;
}
export type FileSyncReconcileOptions = Pick<FileSyncBatchOptions, "prefix" | "filter">;
export interface FileSyncReconcileItem extends FileSyncPreviewItem {
    /** Null when a deletion on one side is kept on the other. */
    direction: FileSyncDirection | null;
    message?: string;
}
export interface FileSyncReconcilePreview {
    providerId: string;
    items: FileSyncReconcileItem[];
    complete: boolean;
    message?: string;
}
export interface FileSyncReconcileOutcome extends FileSyncTransferResult {
    direction: FileSyncDirection | null;
}
export interface FileSyncReconcileResult {
    providerId: string;
    outcomes: FileSyncReconcileOutcome[];
    complete: boolean;
}
export declare class FileSyncEngine {
    private readonly workspaceId;
    private readonly cacheProvider;
    private readonly providers;
    private readonly ledger;
    private readonly outbox;
    private readonly runtime;
    private readonly allowRemote;
    private readonly sleep;
    private readonly createDeadline;
    private readonly transfers;
    constructor(options: FileSyncEngineOptions);
    pull(providerId: string, options?: FileSyncBatchOptions): Promise<FileSyncBatchResult>;
    push(providerId: string, options?: FileSyncBatchOptions): Promise<FileSyncBatchResult>;
    /** Reports what `pull` or `push` would do. Writes nothing, not even the ledger. */
    preview(direction: FileSyncDirection, providerId: string, options?: FileSyncBatchOptions): Promise<FileSyncPreview>;
    /** Reports what `reconcile` would do. Writes nothing. */
    previewReconcile(providerId: string, options?: FileSyncReconcileOptions): Promise<FileSyncReconcilePreview>;
    /**
     * Two-way sync. Copies each one-sided change across, keeps both versions when
     * both sides changed, and never deletes: a file missing on one side after an
     * earlier sync is reported and kept on the other.
     */
    reconcile(providerId: string, options?: FileSyncReconcileOptions): Promise<FileSyncReconcileResult>;
    private planReconcile;
    queueTransfer(providerId: string, direction: FileSyncDirection, fileKey: string): Promise<FileSyncTransferResult>;
    drainOutbox(): Promise<FileSyncTransferResult[]>;
    private sync;
    private queueOffline;
    private resolveBatch;
    private list;
    private baseline;
    private assertRuntimeAllowed;
}
