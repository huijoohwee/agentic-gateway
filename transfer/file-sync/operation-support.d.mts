import { type FileSyncEntry } from "./contract.mjs";
export type FileSyncDeadlineFactory = (timeoutMs: number) => {
    signal: AbortSignal;
    dispose: () => void;
};
export declare function validateFileSyncEntry(entry: FileSyncEntry): FileSyncEntry;
export declare function compareFileSyncDeletionOrder(left: FileSyncEntry, right: FileSyncEntry): number;
export declare function raceWithFileSyncSignal<T>(operation: Promise<T>, signal: AbortSignal): Promise<T>;
