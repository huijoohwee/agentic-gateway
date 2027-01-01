export declare const FILE_SYNC_LIMITS: Readonly<{
    timeoutMs: 30000;
    maxTransferBytes: number;
    outboxCapacity: 10000;
    maxAttempts: 3;
    retryDelaysMs: readonly [1000, 2000];
    defaultPageSize: 200;
    maxListPages: 10000;
    maxDeletions: 25;
}>;
/** The only remote backends this engine accepts. */
export declare const FILE_SYNC_BACKENDS: readonly ["cloudflare", "github", "google-drive", "one-drive"];
export type FileSyncBackend = (typeof FILE_SYNC_BACKENDS)[number];
export declare function isFileSyncBackend(value: unknown): value is FileSyncBackend;
export type FileSyncEntryKind = "file" | "directory";
export type FileSyncEntryType = "standard" | "google-native" | "shortcut" | "graph-remote";
export interface FileSyncHash {
    algorithm: string;
    value: string;
}
export interface FileSyncEntry {
    key: string;
    kind: FileSyncEntryKind;
    entryType: FileSyncEntryType;
    sizeBytes: number;
    hashes: FileSyncHash[];
    revision: string | null;
    modifiedAtMs: number | null;
}
export interface FileSyncListPage {
    entries: FileSyncEntry[];
    nextCursor: string | null;
    snapshotVersion: string;
    complete: boolean;
}
export type FileSyncProviderTarget = "local-cache" | "external-file-storage" | "cloudflare-resource" | "production-mirror";
export interface FileSyncProvider {
    readonly providerId: string;
    readonly target: FileSyncProviderTarget;
    /** Required for a remote; a local cache has none. */
    readonly backend?: FileSyncBackend;
    /** False when the store has no folders of its own, such as Git or object storage. */
    readonly directories?: false;
    list(prefix: string, cursor: string | null, signal: AbortSignal): Promise<FileSyncListPage>;
    stat(key: string, signal: AbortSignal): Promise<FileSyncEntry | null>;
    read(key: string, signal: AbortSignal): Promise<{
        entry: FileSyncEntry;
        bytes: Uint8Array;
    }>;
    write(request: {
        entry: FileSyncEntry;
        bytes: Uint8Array | null;
        expectedRevision?: string | null;
        trustedSourceHashes?: readonly FileSyncHash[];
    }, signal: AbortSignal): Promise<FileSyncEntry>;
    delete(key: string, signal: AbortSignal, expectedRevision?: string | null): Promise<void>;
    /** Releases resources retained across one completed outer operation. */
    releaseOperation?(signal: AbortSignal): void;
}
export type FileSyncDirection = "pull" | "push";
export type FileSyncRuntime = "local" | "dev" | "production";
export type FileSyncTransferStatus = "transferred" | "already-synced" | "queued" | "conflict" | "unsupported" | "error";
export type FileSyncFailureReason = "failed" | "timeout" | "limit-exceeded" | "conflict" | "unsupported-entry" | "incomplete-list" | "queue-capacity" | "runtime-forbidden";
export interface FileSyncTransferResult {
    fileKey: string;
    status: FileSyncTransferStatus;
    bytesTransferred: number;
    reason?: FileSyncFailureReason;
    message?: string;
    matchedHash?: FileSyncHash;
}
export interface FileSyncBatchResult {
    providerId: string;
    direction: FileSyncDirection;
    outcomes: FileSyncTransferResult[];
    deletionFenced: boolean;
    snapshotVersion: string | null;
}
export interface FileSyncLedgerSide {
    kind: FileSyncEntryKind;
    sizeBytes: number;
    hashes: FileSyncHash[];
    revision: string | null;
}
export interface FileSyncLedgerRecord {
    workspaceId: string;
    providerId: string;
    fileKey: string;
    local: FileSyncLedgerSide | null;
    remote: FileSyncLedgerSide | null;
    status: FileSyncTransferStatus;
    updatedAtMs: number;
    message?: string;
}
export interface FileSyncLedgerStore {
    get(workspaceId: string, providerId: string, fileKey: string, signal: AbortSignal): Promise<FileSyncLedgerRecord | null>;
    put(record: FileSyncLedgerRecord, signal: AbortSignal): Promise<void>;
}
export type FileSyncOutboxState = "queued" | "retrying" | "failed";
export interface FileSyncOutboxIntent {
    workspaceId: string;
    providerId: string;
    direction: FileSyncDirection;
    fileKey: string;
}
export interface FileSyncOutboxRecord extends FileSyncOutboxIntent {
    id: string;
    sequence: number;
    attempts: number;
    state: FileSyncOutboxState;
    createdAtMs: number;
    updatedAtMs: number;
    lastReason?: FileSyncFailureReason;
    lastMessage?: string;
}
export interface FileSyncOutboxClaim {
    record: FileSyncOutboxRecord;
    claimToken: string;
}
export interface FileSyncOutboxStore {
    enqueue(record: Omit<FileSyncOutboxRecord, "sequence">, capacity: number): Promise<FileSyncOutboxRecord | null>;
    list(): Promise<FileSyncOutboxRecord[]>;
    update(record: FileSyncOutboxRecord): Promise<void>;
    remove(id: string): Promise<void>;
    claimNext(args: {
        workspaceId: string;
        claimOwner: string;
        claimToken: string;
        nowMs: number;
        leaseMs: number;
    }): Promise<FileSyncOutboxClaim | null>;
    updateClaimed(record: FileSyncOutboxRecord, claimToken: string, releaseClaim?: boolean): Promise<boolean>;
    removeClaimed(id: string, claimToken: string): Promise<boolean>;
}
export interface PersistedFileSyncRecord extends FileSyncEntry {
    workspaceId: string;
    binaryKey: string | null;
}
export interface PersistedFileSyncCollection {
    listPage(request: {
        workspaceId: string;
        prefix: string;
        cursor: string | null;
        pageSize: number;
        signal?: AbortSignal;
    }): Promise<{
        records: PersistedFileSyncRecord[];
        nextCursor: string | null;
        snapshotVersion: string;
        complete: boolean;
    }>;
    get(workspaceId: string, key: string, signal?: AbortSignal): Promise<PersistedFileSyncRecord | null>;
    /**
     * The binding must compare and commit atomically. `null` requires absence;
     * `undefined` is unconditional.
     */
    put(record: PersistedFileSyncRecord, expectedRevision: string | null | undefined, signal?: AbortSignal): Promise<void>;
    delete(workspaceId: string, key: string, expectedRevision: string | null | undefined, signal?: AbortSignal): Promise<void>;
}
export interface PersistedFileSyncBinaryStore {
    read(binaryKey: string, signal?: AbortSignal): Promise<Uint8Array | null>;
    write(binaryKey: string, bytes: Uint8Array, signal?: AbortSignal): Promise<void>;
    delete(binaryKey: string, signal?: AbortSignal): Promise<void>;
}
export interface FileSyncHashComputer {
    compute(bytes: Uint8Array, signal?: AbortSignal): Promise<FileSyncHash[]>;
}
export declare const hasFileSyncControlCharacters: (value: string) => boolean;
export declare const replaceFileSyncControlCharacters: (value: string, replacement?: string) => string;
export declare function normalizeFileSyncProviderId(value: string): string;
export declare function normalizeFileSyncKey(value: string, options?: {
    allowRoot?: boolean;
}): string;
export declare function isUnsupportedFileSyncEntry(entry: FileSyncEntry): boolean;
export declare function toFileSyncLedgerSide(entry: FileSyncEntry | null): FileSyncLedgerSide | null;
