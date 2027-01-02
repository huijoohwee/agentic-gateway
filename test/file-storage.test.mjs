import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GoogleDriveFileSyncProvider, OneDriveFileSyncProvider, StorageRelayError, StorageRelayOperation, computeFileSyncQuickXor, computeFileSyncSha256, createGoogleStorageRelayAccessToken, } from 'agentic-gateway/connectors/file-storage';
const jsonResponse = (status, value, headers) => new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
});
test('Google Drive listing preserves pagination and marks native records unsupported', async () => {
    let observedUrl = null;
    const operation = new StorageRelayOperation({
        fetcher: async (input) => {
            observedUrl = new URL(String(input));
            return jsonResponse(200, {
                incompleteSearch: false,
                nextPageToken: 'raw-google-next-page',
                files: [
                    {
                        id: 'binary-id',
                        name: 'asset.bin',
                        mimeType: 'application/octet-stream',
                        size: '4',
                        version: '7',
                        sha256Checksum: 'a'.repeat(64),
                        parents: ['root-id'],
                        trashed: false,
                    },
                    {
                        id: 'native-id',
                        name: 'Native Document',
                        mimeType: 'application/vnd.google-apps.document',
                        version: '8',
                        parents: ['root-id'],
                        trashed: false,
                    },
                    {
                        id: 'shortcut-id',
                        name: 'Shortcut',
                        mimeType: 'application/vnd.google-apps.shortcut',
                        version: '9',
                        parents: ['root-id'],
                        trashed: false,
                    },
                ],
            });
        },
    });
    try {
        const page = await new GoogleDriveFileSyncProvider({
            accessToken: 'google-secret',
            driveId: 'drive-id',
        }).listPage({
            parentResourceId: 'root-id',
            cursor: null,
            limit: 100,
            operation,
        });
        assert.equal(page.nextCursor, 'raw-google-next-page');
        assert.equal(page.incomplete, false);
        assert.equal(page.entries[0]?.hash?.algorithm, 'sha256');
        assert.equal(page.entries[1]?.unsupportedReason, 'native-document');
        assert.equal(page.entries[2]?.unsupportedReason, 'shortcut');
        const capturedUrl = observedUrl;
        assert.ok(capturedUrl);
        assert.equal(capturedUrl.searchParams.get('driveId'), 'drive-id');
        assert.match(capturedUrl.searchParams.get('q') || '', /'root-id' in parents/);
    }
    finally {
        operation.dispose();
    }
});
test('Google Drive incompleteSearch fails without issuing a complete page', async () => {
    const operation = new StorageRelayOperation({
        fetcher: async () => jsonResponse(200, {
            incompleteSearch: true,
            files: [],
        }),
    });
    try {
        await assert.rejects(new GoogleDriveFileSyncProvider({ accessToken: 'google-secret' }).listPage({
            parentResourceId: 'root-id',
            cursor: null,
            limit: 100,
            operation,
        }), (error) => error instanceof StorageRelayError
            && error.code === 'limit_exceeded');
    }
    finally {
        operation.dispose();
    }
});
test('Google Drive refresh credentials stay server-side and reuse one renewed token per relay request', async () => {
    let refreshCalls = 0;
    let providerCalls = 0;
    const operation = new StorageRelayOperation({
        fetcher: async (input, init = {}) => {
            const url = String(input);
            if (url === 'https://oauth2.googleapis.com/token') {
                refreshCalls += 1;
                const body = new URLSearchParams(String(init.body));
                assert.equal(body.get('client_id'), 'google-client');
                assert.equal(body.get('client_secret'), 'google-client-secret');
                assert.equal(body.get('refresh_token'), 'google-refresh-secret');
                return jsonResponse(200, {
                    access_token: 'renewed-google-access',
                    expires_in: 3600,
                    token_type: 'Bearer',
                });
            }
            providerCalls += 1;
            assert.equal(new Headers(init.headers).get('authorization'), 'Bearer renewed-google-access');
            return jsonResponse(200, { incompleteSearch: false, files: [] });
        },
    });
    try {
        const provider = new GoogleDriveFileSyncProvider({
            accessToken: createGoogleStorageRelayAccessToken({
                clientId: 'google-client',
                clientSecret: 'google-client-secret',
                refreshToken: 'google-refresh-secret',
            }),
        });
        await provider.listPage({ parentResourceId: 'root-id', cursor: null, limit: 100, operation });
        await provider.listPage({ parentResourceId: 'root-id', cursor: null, limit: 100, operation });
        assert.equal(refreshCalls, 1);
        assert.equal(providerCalls, 2);
    }
    finally {
        operation.dispose();
    }
});
test('Google Drive resumable update uses an ETag and keeps the upload URL token-only', async () => {
    const bytes = new TextEncoder().encode('updated content');
    const expectedHash = await computeFileSyncSha256(bytes);
    let callIndex = 0;
    const fetcher = async (input, init = {}) => {
        callIndex += 1;
        const url = String(input);
        if (callIndex === 1) {
            assert.match(url, /\/drive\/v3\/files\/file-id/);
            return jsonResponse(200, {
                id: 'file-id',
                name: 'document.md',
                mimeType: 'text/markdown',
                size: '3',
                version: '4',
                sha256Checksum: 'b'.repeat(64),
                parents: ['root-id'],
                trashed: false,
            }, { etag: '"etag-old"' });
        }
        if (callIndex === 2) {
            assert.equal(init.method, 'PATCH');
            assert.equal(new Headers(init.headers).get('if-match'), '"etag-old"');
            assert.equal(new Headers(init.headers).get('authorization'), 'Bearer google-secret');
            return new Response(null, {
                status: 200,
                headers: {
                    location: 'https://www.googleapis.com/upload/drive/v3/files/file-id?upload_id=worker-only-secret',
                },
            });
        }
        assert.equal(callIndex, 3);
        assert.match(url, /upload_id=worker-only-secret/);
        assert.equal(init.method, 'PUT');
        assert.equal(new Headers(init.headers).has('authorization'), false);
        return jsonResponse(200, {
            id: 'file-id',
            name: 'document.md',
            mimeType: 'text/markdown',
            size: String(bytes.byteLength),
            version: '5',
            sha256Checksum: expectedHash.value,
            parents: ['root-id'],
            trashed: false,
        });
    };
    const operation = new StorageRelayOperation({ fetcher });
    try {
        const entry = await new GoogleDriveFileSyncProvider({
            accessToken: 'google-secret',
        }).writeFile({
            resourceId: 'file-id',
            parentResourceId: 'root-id',
            name: 'document.md',
            expectedVersion: 'google-version:4',
            mimeType: 'text/markdown',
            bytes,
            expectedHash,
            idempotencyKey: 'write-1',
            operation,
        });
        assert.equal(entry.versionTag, 'google-version:5');
        assert.equal(callIndex, 3);
    }
    finally {
        operation.dispose();
    }
});
test('OneDrive nextLink is reduced to a cursor and rejects a foreign host', async () => {
    const driveId = 'drive-id';
    const parentId = 'root-id';
    const expectedPath = `/v1.0/drives/${driveId}/items/${parentId}/children`;
    const provider = new OneDriveFileSyncProvider({
        accessToken: 'graph-secret',
        driveId,
    });
    const operation = new StorageRelayOperation({
        fetcher: async () => jsonResponse(200, {
            value: [{
                    id: 'remote-id',
                    name: 'Shared item',
                    size: 0,
                    eTag: '"remote-etag"',
                    remoteItem: {},
                    parentReference: { id: parentId },
                }],
            '@odata.nextLink': `https://graph.microsoft.com${expectedPath}?$skiptoken=raw-graph-cursor`,
        }),
    });
    try {
        const page = await provider.listPage({
            parentResourceId: parentId,
            cursor: null,
            limit: 100,
            operation,
        });
        assert.equal(page.nextCursor, 'raw-graph-cursor');
        assert.equal(page.entries[0]?.unsupportedReason, 'remote-item');
    }
    finally {
        operation.dispose();
    }
    const maliciousOperation = new StorageRelayOperation({
        fetcher: async () => jsonResponse(200, {
            value: [],
            '@odata.nextLink': 'https://attacker.example/steal?$skiptoken=secret',
        }),
    });
    try {
        await assert.rejects(provider.listPage({
            parentResourceId: parentId,
            cursor: null,
            limit: 100,
            operation: maliciousOperation,
        }), (error) => error instanceof StorageRelayError
            && error.code === 'invalid_response');
    }
    finally {
        maliciousOperation.dispose();
    }
});
test('OneDrive download and upload session URLs never receive Worker authorization', async () => {
    const bytes = new TextEncoder().encode('onedrive content');
    const expectedHash = computeFileSyncQuickXor(bytes);
    const baseItem = {
        id: 'file-id',
        name: 'document.md',
        size: bytes.byteLength,
        eTag: '"etag-old"',
        file: {
            mimeType: 'text/markdown',
            hashes: { quickXorHash: expectedHash.value },
        },
        parentReference: { id: 'root-id' },
    };
    let readCall = 0;
    const readOperation = new StorageRelayOperation({
        fetcher: async (input, init = {}) => {
            readCall += 1;
            if (readCall === 1)
                return jsonResponse(200, baseItem);
            if (readCall === 2) {
                assert.equal(new Headers(init.headers).get('authorization'), 'Bearer graph-secret');
                return new Response(null, {
                    status: 302,
                    headers: { location: 'https://download.example/file?worker-only=1' },
                });
            }
            assert.equal(String(input), 'https://download.example/file?worker-only=1');
            assert.equal(new Headers(init.headers).has('authorization'), false);
            return new Response(bytes);
        },
    });
    const provider = new OneDriveFileSyncProvider({
        accessToken: 'graph-secret',
        driveId: 'drive-id',
    });
    try {
        const result = await provider.read({
            resourceId: 'file-id',
            expectedVersion: 'onedrive-etag:"etag-old"',
            operation: readOperation,
        });
        assert.deepEqual(result.bytes, bytes);
        assert.equal(readCall, 3);
    }
    finally {
        readOperation.dispose();
    }
    let writeCall = 0;
    const writeOperation = new StorageRelayOperation({
        fetcher: async (input, init = {}) => {
            writeCall += 1;
            if (writeCall === 1)
                return jsonResponse(200, baseItem);
            if (writeCall === 2) {
                assert.equal(new Headers(init.headers).get('if-match'), '"etag-old"');
                return jsonResponse(200, {
                    uploadUrl: 'https://upload.example/session?worker-only=1',
                });
            }
            assert.equal(String(input), 'https://upload.example/session?worker-only=1');
            assert.equal(new Headers(init.headers).has('authorization'), false);
            assert.equal(new Headers(init.headers).get('content-range'), `bytes 0-${bytes.byteLength - 1}/${bytes.byteLength}`);
            return jsonResponse(201, {
                ...baseItem,
                eTag: '"etag-new"',
            });
        },
    });
    try {
        const entry = await provider.writeFile({
            resourceId: 'file-id',
            parentResourceId: 'root-id',
            name: 'document.md',
            expectedVersion: 'onedrive-etag:"etag-old"',
            mimeType: 'text/markdown',
            bytes,
            expectedHash,
            idempotencyKey: 'write-1',
            operation: writeOperation,
        });
        assert.equal(entry.versionTag, 'onedrive-etag:"etag-new"');
        assert.equal(writeCall, 3);
    }
    finally {
        writeOperation.dispose();
    }
});
test('OneDrive zero-byte writes use the simple content endpoint with create-only preconditions', async () => {
    const bytes = new Uint8Array();
    const expectedHash = computeFileSyncQuickXor(bytes);
    let calls = 0;
    const operation = new StorageRelayOperation({
        fetcher: async (input, init = {}) => {
            calls += 1;
            const url = String(input);
            if (calls === 1) {
                assert.match(url, /items\/root-id:\/empty\.txt/);
                return new Response(null, { status: 404 });
            }
            assert.equal(calls, 2);
            assert.match(url, /items\/root-id:\/empty\.txt:\/content/);
            assert.equal(url.includes('createUploadSession'), false);
            assert.equal(init.method, 'PUT');
            const headers = new Headers(init.headers);
            assert.equal(headers.get('if-none-match'), '*');
            assert.equal(headers.get('content-length'), '0');
            return jsonResponse(201, {
                id: 'empty-file-id',
                name: 'empty.txt',
                size: 0,
                eTag: '"empty-etag"',
                file: {
                    mimeType: 'text/plain',
                    hashes: { quickXorHash: expectedHash.value },
                },
                parentReference: { id: 'root-id' },
            });
        },
    });
    try {
        const result = await new OneDriveFileSyncProvider({
            accessToken: 'graph-secret',
            driveId: 'drive-id',
        }).writeFile({
            resourceId: null,
            parentResourceId: 'root-id',
            name: 'empty.txt',
            expectedVersion: null,
            mimeType: 'text/plain',
            bytes,
            expectedHash,
            idempotencyKey: 'empty-file-write',
            operation,
        });
        assert.equal(result.size, 0);
        assert.equal(calls, 2);
    }
    finally {
        operation.dispose();
    }
});

test('a host keeps its own Google Drive idempotency key name', async () => {
    const queries = [];
    const operation = new StorageRelayOperation({
        fetcher: async (input, init = {}) => {
            queries.push(init.method === 'POST' ? JSON.parse(init.body).appProperties : new URL(String(input)).searchParams.get('q'));
            return jsonResponse(200, init.method === 'POST'
                ? { id: 'folder', name: 'Notes', mimeType: 'application/vnd.google-apps.folder', version: '1', parents: ['root'] }
                : { files: [] });
        },
    });
    try {
        const args = { parentResourceId: 'root', name: 'Notes', idempotencyKey: 'once', operation };
        await new GoogleDriveFileSyncProvider({ accessToken: 't', idempotencyPropertyKey: 'hostKey' }).createDirectory(args);
        assert.match(queries[0], /key='hostKey' and value='once'/);
        assert.deepEqual(queries[1], { hostKey: 'once' });
        assert.throws(() => new GoogleDriveFileSyncProvider({ accessToken: 't', idempotencyPropertyKey: "x' or '" }), StorageRelayError);
    }
    finally {
        operation.dispose();
    }
});
