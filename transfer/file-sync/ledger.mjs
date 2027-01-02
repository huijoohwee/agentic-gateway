/** For tests. A ledger that forgets makes every run a first sync. */
export function createInMemoryFileSyncLedgerStore() {
    const records = new Map();
    const idOf = (...parts) => JSON.stringify(parts);
    return {
        async get(workspaceId, providerId, fileKey) {
            const record = records.get(idOf(workspaceId, providerId, fileKey));
            return record ? structuredClone(record) : null;
        },
        async put(record) {
            records.set(idOf(record.workspaceId, record.providerId, record.fileKey), structuredClone(record));
        },
    };
}
