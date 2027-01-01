import { computeQuickXor } from '../../transfer/file-sync/hashes.mjs';
import { StorageRelayError } from './operation.mjs';
export const assertFileSyncResourceId = (value) => {
    if (typeof value !== 'string'
        || !value
        || value.length > 1024
        || /[\u0000-\u001f\u007f]/u.test(value)) {
        throw new StorageRelayError({ code: 'invalid_response', status: 502 });
    }
    return value;
};
export const assertFileSyncName = (value) => {
    if (typeof value !== 'string'
        || !value
        || value.length > 240
        || value !== value.normalize('NFC')
        || value === '.'
        || value === '..'
        || value.includes('/')
        || value.includes('\\')
        || /[\u0000-\u001f\u007f]/u.test(value)) {
        throw new StorageRelayError({ code: 'invalid_request', status: 400 });
    }
    return value;
};
export const assertFileSyncVersionTag = (value, source = 'response') => {
    if (typeof value !== 'string'
        || !value
        || value.length > 512
        || /[\u0000-\u001f\u007f]/u.test(value)) {
        throw new StorageRelayError({
            code: source === 'request' ? 'invalid_request' : 'invalid_response',
            status: source === 'request' ? 400 : 502,
        });
    }
    return value;
};
export const assertFileSyncSize = (value) => {
    const size = Number(value);
    if (!Number.isSafeInteger(size) || size < 0) {
        throw new StorageRelayError({ code: 'invalid_response', status: 502 });
    }
    return size;
};
export const computeFileSyncSha256 = async (bytes) => {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return {
        algorithm: 'sha256',
        value: Array.from(new Uint8Array(digest))
            .map(byte => byte.toString(16).padStart(2, '0'))
            .join(''),
    };
};
export const computeFileSyncQuickXor = (bytes) => ({
    algorithm: 'quickxor',
    value: computeQuickXor(bytes).value,
});
export const assertMatchingFileSyncHash = (expected, actual) => {
    if (!actual
        || expected.algorithm !== actual.algorithm
        || expected.value !== actual.value) {
        throw new StorageRelayError({ code: 'invalid_response', status: 502 });
    }
};
export const assertFileSyncEntry = (entry) => {
    assertFileSyncResourceId(entry.resourceId);
    if (entry.parentResourceId != null)
        assertFileSyncResourceId(entry.parentResourceId);
    assertFileSyncName(entry.name);
    assertFileSyncVersionTag(entry.versionTag);
    if (entry.size != null)
        assertFileSyncSize(entry.size);
    if (entry.kind !== 'file' && entry.kind !== 'directory' && entry.kind !== 'unsupported') {
        throw new StorageRelayError({ code: 'invalid_response', status: 502 });
    }
    if (entry.kind === 'directory' && entry.size != null) {
        throw new StorageRelayError({ code: 'invalid_response', status: 502 });
    }
    return entry;
};
