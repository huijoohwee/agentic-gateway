export const STORAGE_RELAY_MAX_BYTES = 10 * 1024 * 1024;
export const STORAGE_RELAY_TIMEOUT_MS = 30_000;
export const STORAGE_RELAY_MAX_SUBREQUESTS = 40;
export class StorageRelayError extends Error {
    code;
    retryable;
    status;
    fileKey;
    constructor(args) {
        super(args.code);
        this.name = 'StorageRelayError';
        this.code = args.code;
        this.status = args.status;
        this.retryable = Boolean(args.retryable);
        this.fileKey = args.fileKey;
    }
}
export const awaitStorageRelaySignal = async (promise, signal) => {
    if (signal.aborted) {
        throw new StorageRelayError({ code: 'timeout', status: 504, retryable: true });
    }
    let abortListener = null;
    const abortPromise = new Promise((_resolve, reject) => {
        abortListener = () => reject(new StorageRelayError({ code: 'timeout', status: 504, retryable: true }));
        signal.addEventListener('abort', abortListener, { once: true });
    });
    try {
        return await Promise.race([promise, abortPromise]);
    }
    finally {
        if (abortListener)
            signal.removeEventListener('abort', abortListener);
    }
};
export class StorageRelayByteBudget {
    consumedBytes = 0;
    maxBytes;
    constructor(maxBytes = STORAGE_RELAY_MAX_BYTES) {
        this.maxBytes = Math.max(1, Math.min(STORAGE_RELAY_MAX_BYTES, Math.floor(maxBytes)));
    }
    consume(byteLength) {
        if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
            throw new StorageRelayError({ code: 'invalid_response', status: 502 });
        }
        this.consumedBytes += byteLength;
        if (this.consumedBytes > this.maxBytes) {
            throw new StorageRelayError({ code: 'limit_exceeded', status: 413 });
        }
    }
    get remainingBytes() {
        return Math.max(0, this.maxBytes - this.consumedBytes);
    }
}
export class StorageRelayOperation {
    signal;
    budget;
    controller = new AbortController();
    timeoutHandle;
    fetcher;
    subrequestCount = 0;
    constructor(args = {}) {
        const timeoutMs = Math.max(1, Math.min(STORAGE_RELAY_TIMEOUT_MS, args.timeoutMs ?? STORAGE_RELAY_TIMEOUT_MS));
        this.signal = this.controller.signal;
        this.budget = new StorageRelayByteBudget(args.maxBytes);
        this.fetcher = args.fetcher ?? fetch;
        this.timeoutHandle = setTimeout(() => this.controller.abort(), timeoutMs);
    }
    async fetch(input, init = {}) {
        if (this.signal.aborted) {
            throw new StorageRelayError({ code: 'timeout', status: 504, retryable: true });
        }
        this.subrequestCount += 1;
        if (this.subrequestCount > STORAGE_RELAY_MAX_SUBREQUESTS) {
            throw new StorageRelayError({ code: 'limit_exceeded', status: 413 });
        }
        try {
            return await this.fetcher(input, { ...init, signal: this.signal });
        }
        catch (error) {
            if (this.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
                throw new StorageRelayError({ code: 'timeout', status: 504, retryable: true });
            }
            throw new StorageRelayError({ code: 'upstream_unavailable', status: 502, retryable: true });
        }
    }
    dispose() {
        clearTimeout(this.timeoutHandle);
    }
}
const readDeclaredLength = (headers) => {
    const raw = headers.get('content-length');
    if (raw == null || raw.trim() === '')
        return null;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new StorageRelayError({ code: 'invalid_response', status: 502 });
    }
    return value;
};
export const readStorageRelayBytes = async (body, headers, budget) => {
    const declaredLength = readDeclaredLength(headers);
    if (declaredLength != null && declaredLength > budget.remainingBytes) {
        throw new StorageRelayError({ code: 'limit_exceeded', status: 413 });
    }
    if (!body) {
        if (declaredLength && declaredLength > 0) {
            throw new StorageRelayError({ code: 'invalid_response', status: 502 });
        }
        return new Uint8Array();
    }
    const reader = body.getReader();
    const chunks = [];
    let totalLength = 0;
    try {
        while (true) {
            const result = await reader.read();
            if (result.done)
                break;
            const chunk = result.value;
            budget.consume(chunk.byteLength);
            chunks.push(chunk);
            totalLength += chunk.byteLength;
        }
    }
    catch (error) {
        await reader.cancel().catch(() => undefined);
        throw error;
    }
    finally {
        reader.releaseLock();
    }
    const bytes = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
};
export const readStorageRelayRequestBytes = (request, budget) => readStorageRelayBytes(request.body, request.headers, budget);
export const readStorageRelayResponseBytes = (response, budget) => readStorageRelayBytes(response.body, response.headers, budget);
export const parseStorageRelayJsonBytes = (bytes) => {
    try {
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    }
    catch {
        throw new StorageRelayError({ code: 'invalid_request', status: 400 });
    }
};
export const readStorageRelayJsonRequest = async (request, budget) => parseStorageRelayJsonBytes(await readStorageRelayRequestBytes(request, budget));
export const readStorageRelayJsonResponse = async (response, budget) => {
    const bytes = await readStorageRelayResponseBytes(response, budget);
    try {
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    }
    catch {
        throw new StorageRelayError({ code: 'invalid_response', status: 502 });
    }
};
export const discardStorageRelayResponse = async (response) => {
    await response.body?.cancel().catch(() => undefined);
};
export const mapStorageRelayUpstreamStatus = (status) => {
    if (status === 401 || status === 403) {
        return new StorageRelayError({ code: 'provider_auth_failed', status: 502 });
    }
    if (status === 404)
        return new StorageRelayError({ code: 'not_found', status: 404 });
    if (status === 409 || status === 412)
        return new StorageRelayError({ code: 'conflict', status: 409 });
    if (status === 413)
        return new StorageRelayError({ code: 'limit_exceeded', status: 413 });
    if (status === 429)
        return new StorageRelayError({ code: 'rate_limited', status: 503, retryable: true });
    if (status >= 500)
        return new StorageRelayError({ code: 'upstream_unavailable', status: 502, retryable: true });
    return new StorageRelayError({ code: 'invalid_response', status: 502 });
};
