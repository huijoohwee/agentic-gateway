import { type FileSyncFailureReason, type FileSyncOutboxClaim, type FileSyncOutboxIntent, type FileSyncOutboxRecord, type FileSyncOutboxState, type FileSyncOutboxStore } from "./contract.mjs";
export type FileSyncOutboxEnqueueResult = {
    status: "queued";
    record: FileSyncOutboxRecord;
} | {
    status: "capacity";
    capacity: number;
};
export declare class FileSyncOutbox {
    private readonly store;
    private readonly capacity;
    private readonly createId;
    private readonly now;
    private readonly claimOwner;
    private readonly claimLeaseMs;
    constructor(store: FileSyncOutboxStore, options?: {
        capacity?: number;
        createId?: () => string;
        now?: () => number;
        claimOwner?: string;
        claimLeaseMs?: number;
    });
    enqueue(intent: FileSyncOutboxIntent): Promise<FileSyncOutboxEnqueueResult>;
    list(): Promise<FileSyncOutboxRecord[]>;
    update(id: string, patch: FileSyncOutboxPatch): Promise<FileSyncOutboxRecord | null>;
    requeueFailed(): Promise<number>;
    remove(id: string): Promise<void>;
    claimNext(workspaceId: string): Promise<FileSyncOutboxClaim | null>;
    updateClaimed(claim: FileSyncOutboxClaim, patch: FileSyncOutboxPatch, releaseClaim?: boolean): Promise<FileSyncOutboxRecord | null>;
    removeClaimed(claim: FileSyncOutboxClaim): Promise<boolean>;
}
type FileSyncOutboxPatch = {
    attempts: number;
    state: FileSyncOutboxState;
    lastReason?: FileSyncFailureReason;
    lastMessage?: string;
};
export declare function createInMemoryFileSyncOutboxStore(): FileSyncOutboxStore;
export {};
