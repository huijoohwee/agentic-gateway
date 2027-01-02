import { type StorageRelayOperation } from './operation.mjs';
export interface StorageRelayAccessTokenSource {
    readonly mode: 'static' | 'oauth-refresh';
    read(operation: StorageRelayOperation): Promise<string>;
}
export declare const createStaticStorageRelayAccessToken: (accessToken: string) => StorageRelayAccessTokenSource;
export declare const createGoogleStorageRelayAccessToken: (args: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
}) => StorageRelayAccessTokenSource;
export declare const createMicrosoftStorageRelayAccessToken: (args: {
    tenantId: string;
    clientId: string;
    clientSecret: string;
    refreshToken: string;
}) => StorageRelayAccessTokenSource;
export declare const normalizeStorageRelayAccessTokenSource: (value: string | StorageRelayAccessTokenSource) => StorageRelayAccessTokenSource;
