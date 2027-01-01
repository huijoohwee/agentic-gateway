import { type FileSyncProvider } from '../../transfer/file-sync/contract.mjs';
type R2ObjectLike = {
    readonly key: string;
    readonly size: number;
    readonly etag: string;
    readonly uploaded: Date;
    readonly customMetadata?: Record<string, string>;
};
/** The part of a Cloudflare R2 binding this provider uses. */
export type R2BucketLike = {
    list(options: {
        prefix?: string;
        cursor?: string;
        limit?: number;
        include?: 'customMetadata'[];
    }): Promise<{
        objects: R2ObjectLike[];
        truncated: boolean;
        cursor?: string;
    }>;
    head(key: string): Promise<R2ObjectLike | null>;
    get(key: string): Promise<(R2ObjectLike & {
        arrayBuffer(): Promise<ArrayBuffer>;
    }) | null>;
    put(key: string, value: Uint8Array, options: {
        onlyIf: {
            etagMatches: string;
        } | Headers;
        sha256: string;
        customMetadata: Record<string, string>;
    }): Promise<R2ObjectLike | null>;
    delete(key: string): Promise<void>;
};
/**
 * A folder in an R2 bucket. Every call is billable, so pass a bucket that
 * already enforces the host's cost limit.
 */
export declare const createR2SyncProvider: (options: {
    bucket: R2BucketLike;
    /** Keeps one workspace or user apart from the next. */
    path: string;
    providerId?: string;
}) => FileSyncProvider;
export {};
