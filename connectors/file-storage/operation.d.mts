export declare const STORAGE_RELAY_MAX_BYTES: number;
export declare const STORAGE_RELAY_TIMEOUT_MS = 30000;
export declare const STORAGE_RELAY_MAX_SUBREQUESTS = 40;
export type StorageRelayErrorCode = 'auth_required' | 'membership_forbidden' | 'provider_not_configured' | 'provider_auth_failed' | 'not_found' | 'conflict' | 'rate_limited' | 'timeout' | 'limit_exceeded' | 'upstream_unavailable' | 'invalid_request' | 'invalid_response';
export declare class StorageRelayError extends Error {
    readonly code: StorageRelayErrorCode;
    readonly retryable: boolean;
    readonly status: number;
    readonly fileKey?: string;
    constructor(args: {
        code: StorageRelayErrorCode;
        status: number;
        retryable?: boolean;
        fileKey?: string;
    });
}
export declare const awaitStorageRelaySignal: <Value>(promise: Promise<Value>, signal: AbortSignal) => Promise<Value>;
export declare class StorageRelayByteBudget {
    private consumedBytes;
    readonly maxBytes: number;
    constructor(maxBytes?: number);
    consume(byteLength: number): void;
    get remainingBytes(): number;
}
export type StorageRelayFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export declare class StorageRelayOperation {
    readonly signal: AbortSignal;
    readonly budget: StorageRelayByteBudget;
    private readonly controller;
    private readonly timeoutHandle;
    private readonly fetcher;
    private subrequestCount;
    constructor(args?: {
        fetcher?: StorageRelayFetch;
        timeoutMs?: number;
        maxBytes?: number;
    });
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
    dispose(): void;
}
export declare const readStorageRelayBytes: (body: ReadableStream<Uint8Array> | null, headers: Headers, budget: StorageRelayByteBudget) => Promise<Uint8Array>;
export declare const readStorageRelayRequestBytes: (request: Request, budget: StorageRelayByteBudget) => Promise<Uint8Array>;
export declare const readStorageRelayResponseBytes: (response: Response, budget: StorageRelayByteBudget) => Promise<Uint8Array>;
export declare const parseStorageRelayJsonBytes: <Value>(bytes: Uint8Array) => Value;
export declare const readStorageRelayJsonRequest: <Value>(request: Request, budget: StorageRelayByteBudget) => Promise<Value>;
export declare const readStorageRelayJsonResponse: <Value>(response: Response, budget: StorageRelayByteBudget) => Promise<Value>;
export declare const discardStorageRelayResponse: (response: Response) => Promise<void>;
export declare const mapStorageRelayUpstreamStatus: (status: number) => StorageRelayError;
