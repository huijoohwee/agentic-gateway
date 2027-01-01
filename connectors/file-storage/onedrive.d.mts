import { type FileSyncListPageResult, type FileStorageProvider, type FileSyncProviderEntry, type FileSyncWriteRequest } from './entry.mjs';
import { type StorageRelayOperation } from './operation.mjs';
import { type StorageRelayAccessTokenSource } from './access-token.mjs';
export declare class OneDriveFileSyncProvider implements FileStorageProvider {
    readonly providerType: "one-drive";
    private readonly accessToken;
    private readonly driveId;
    constructor(args: {
        accessToken: string | StorageRelayAccessTokenSource;
        driveId: string;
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
    private writeEmptyFile;
    trash(args: {
        resourceId: string;
        expectedVersion: string;
        operation: StorageRelayOperation;
    }): Promise<void>;
    private itemUrl;
    private readMetadata;
    private readChildByName;
}
