import { type FileSyncEntry, type FileSyncProvider, type FileSyncTransferResult } from "./contract.mjs";
import type { FileSyncFilter } from "./filter.mjs";
import { type FileSyncDeadlineFactory } from "./operation-support.mjs";
export interface FileSyncListing {
    entries: FileSyncEntry[];
    complete: boolean;
    snapshotVersion: string | null;
    message?: string;
}
export declare function collectFileSyncListing(provider: FileSyncProvider, prefix: string, createDeadline: FileSyncDeadlineFactory, filter?: FileSyncFilter): Promise<FileSyncListing>;
export declare function listingErrorOutcome(prefix: string, listing: FileSyncListing): FileSyncTransferResult[];
