import { type FileSyncFailureReason } from "./contract.mjs";
export declare class FileSyncOperationError extends Error {
    readonly reason: FileSyncFailureReason;
    constructor(reason: FileSyncFailureReason, message: string);
}
export declare function getFileSyncFailureReason(error: unknown): FileSyncFailureReason;
export declare function sanitizeFileSyncError(error: unknown): string;
export declare function createFileSyncDeadline(timeoutMs: number): {
    signal: AbortSignal;
    dispose: () => void;
};
