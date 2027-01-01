import { type StorageRelayOperation } from './operation.mjs';
export type FileStorageHash = {
    algorithm: 'sha256' | 'quickxor';
    value: string;
};
export type FileSyncEntryKind = 'file' | 'directory' | 'unsupported';
export type FileSyncProviderEntry = {
    resourceId: string;
    parentResourceId: string | null;
    name: string;
    kind: FileSyncEntryKind;
    size: number | null;
    versionTag: string;
    hash: FileStorageHash | null;
    mimeType: string | null;
    unsupportedReason?: 'native-document' | 'shortcut' | 'remote-item' | 'package';
};
export type FileSyncListPageResult = {
    entries: FileSyncProviderEntry[];
    nextCursor: string | null;
    incomplete: boolean;
};
export type FileSyncReadResult = {
    entry: FileSyncProviderEntry;
    bytes: Uint8Array;
};
export type FileSyncWriteRequest = {
    resourceId: string | null;
    parentResourceId: string;
    name: string;
    expectedVersion: string | null;
    mimeType: string;
    bytes: Uint8Array;
    expectedHash: FileStorageHash;
    idempotencyKey: string;
    operation: StorageRelayOperation;
};
export type FileStorageProviderType = 'google-drive' | 'one-drive';
export interface FileStorageProvider {
    readonly providerType: FileStorageProviderType;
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
    }): Promise<FileSyncReadResult>;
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
}
export declare const assertFileSyncResourceId: (value: unknown) => string;
export declare const assertFileSyncName: (value: unknown) => string;
export declare const assertFileSyncVersionTag: (value: unknown, source?: "request" | "response") => string;
export declare const assertFileSyncSize: (value: unknown) => number;
export declare const computeFileSyncSha256: (bytes: Uint8Array) => Promise<FileStorageHash>;
export declare const computeFileSyncQuickXor: (bytes: Uint8Array) => FileStorageHash;
export declare const assertMatchingFileSyncHash: (expected: FileStorageHash, actual: FileStorageHash | null) => void;
export declare const assertFileSyncEntry: (entry: FileSyncProviderEntry) => FileSyncProviderEntry;
