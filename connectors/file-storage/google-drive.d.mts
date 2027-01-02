import { type FileSyncListPageResult, type FileStorageProvider, type FileSyncProviderEntry, type FileSyncWriteRequest } from './entry.mjs';
import { type StorageRelayOperation } from './operation.mjs';
import { type StorageRelayAccessTokenSource } from './access-token.mjs';
export declare class GoogleDriveFileSyncProvider implements FileStorageProvider {
    readonly providerType: "google-drive";
    private readonly accessToken;
    private readonly driveId;
    private readonly idempotencyPropertyKey;
    constructor(args: {
        accessToken: string | StorageRelayAccessTokenSource;
        driveId?: string | null;
        /** Drive appProperties key; a host keeps its own so earlier writes are still recognised. */
        idempotencyPropertyKey?: string;
    });
    private headers;
    listPage(args: {
        parentResourceId: string;
        cursor: string | null;
        limit: number;
        operation: StorageRelayOperation;
    }): Promise<FileSyncListPageResult>;
    read(args: {
        resourceId: string;
        expectedVersion: string | null;
        operation: StorageRelayOperation;
    }): Promise<{
        entry: FileSyncProviderEntry;
        bytes: Uint8Array<ArrayBufferLike>;
    }>;
    createDirectory(args: {
        parentResourceId: string;
        name: string;
        idempotencyKey: string;
        operation: StorageRelayOperation;
    }): Promise<FileSyncProviderEntry>;
    writeFile(args: FileSyncWriteRequest): Promise<FileSyncProviderEntry>;
    trash(args: {
        resourceId: string;
        expectedVersion: string;
        operation: StorageRelayOperation;
    }): Promise<void>;
    private readMetadata;
    private findIdempotentEntry;
}
