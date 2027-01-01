import { FILE_SYNC_LIMITS, normalizeFileSyncKey } from '../../transfer/file-sync/contract.mjs';
import { FileSyncOperationError } from '../../transfer/file-sync/errors.mjs';
import { computeFileSyncSha256 } from './entry.mjs';
import { assertExpectedRevision } from './sync-support.mjs';
/**
 * A folder in an R2 bucket. Every call is billable, so pass a bucket that
 * already enforces the host's cost limit.
 */
export const createR2SyncProvider = (options) => {
    const { bucket } = options;
    const root = `${normalizeFileSyncKey(options.path)}/`;
    const nameOf = (key) => root + normalizeFileSyncKey(key);
    const toEntry = (object) => {
        const sha256 = object.customMetadata?.sha256;
        return {
            key: normalizeFileSyncKey(object.key.slice(root.length)), kind: 'file', entryType: 'standard', sizeBytes: object.size,
            // An object saved by something else has no recorded hash, so it is never overwritten unseen.
            hashes: [/^[0-9a-f]{64}$/u.test(sha256 ?? '') ? { algorithm: 'sha256', value: sha256 } : { algorithm: 'etag', value: object.etag }],
            revision: object.etag, modifiedAtMs: object.uploaded.getTime(),
        };
    };
    const stat = async (key) => {
        const object = await bucket.head(nameOf(key));
        return object ? toEntry(object) : null;
    };
    return {
        providerId: options.providerId ?? 'cloudflare',
        backend: 'cloudflare',
        target: 'cloudflare-resource',
        directories: false,
        async list(prefix, cursor) {
            const page = await bucket.list({
                prefix: root + prefix, limit: FILE_SYNC_LIMITS.defaultPageSize, include: ['customMetadata'], ...(cursor ? { cursor } : {}),
            });
            return {
                entries: page.objects.filter(object => !object.key.endsWith('/')).map(toEntry)
                    .filter(entry => !prefix || entry.key === prefix || entry.key.startsWith(`${prefix}/`)),
                nextCursor: page.truncated ? page.cursor ?? null : null, snapshotVersion: 'r2', complete: !page.truncated,
            };
        },
        stat,
        async read(key) {
            const object = await bucket.get(nameOf(key));
            if (!object)
                throw new Error('The stored file no longer exists');
            if (object.size > FILE_SYNC_LIMITS.maxTransferBytes) {
                throw new FileSyncOperationError('limit-exceeded', 'File exceeds the transfer size bound');
            }
            return { entry: toEntry(object), bytes: new Uint8Array(await object.arrayBuffer()) };
        },
        async write({ entry, bytes, expectedRevision }) {
            if (entry.kind === 'directory')
                throw new FileSyncOperationError('unsupported-entry', 'Object storage has no folders');
            const body = bytes ?? new Uint8Array();
            const sha256 = (await computeFileSyncSha256(body)).value;
            const current = expectedRevision === undefined ? (await stat(entry.key))?.revision ?? null : expectedRevision;
            const saved = await bucket.put(nameOf(entry.key), body, {
                onlyIf: current === null ? new Headers({ 'if-none-match': '*' }) : { etagMatches: current },
                sha256, customMetadata: { sha256 },
            });
            if (!saved)
                throw new FileSyncOperationError('conflict', 'The stored file changed during sync');
            return toEntry({ ...pick(saved), customMetadata: { sha256 } });
        },
        async delete(key, _signal, expectedRevision) {
            // R2 has no conditional delete. This narrows the gap; it cannot close it.
            assertExpectedRevision((await stat(key))?.revision ?? null, expectedRevision);
            await bucket.delete(nameOf(key));
        },
    };
};
const pick = ({ key, size, etag, uploaded }) => ({ key, size, etag, uploaded });
