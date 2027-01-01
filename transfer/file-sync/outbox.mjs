import { FILE_SYNC_LIMITS, normalizeFileSyncKey, normalizeFileSyncProviderId, } from "./contract.mjs";
const DEFAULT_CLAIM_LEASE_MS = 5 * 60_000;
export class FileSyncOutbox {
    store;
    capacity;
    createId;
    now;
    claimOwner;
    claimLeaseMs;
    constructor(store, options = {}) {
        this.store = store;
        this.capacity = options.capacity ?? FILE_SYNC_LIMITS.outboxCapacity;
        this.createId = options.createId ?? defaultOutboxId;
        this.now = options.now ?? Date.now;
        this.claimOwner = options.claimOwner ?? `file-sync-engine:${defaultOutboxId()}`;
        this.claimLeaseMs = options.claimLeaseMs ?? DEFAULT_CLAIM_LEASE_MS;
        if (!Number.isSafeInteger(this.capacity) || this.capacity < 1) {
            throw new Error("Invalid file-sync outbox capacity");
        }
        if (!Number.isSafeInteger(this.claimLeaseMs) || this.claimLeaseMs < 1) {
            throw new Error("Invalid file-sync outbox claim lease");
        }
    }
    async enqueue(intent) {
        const normalizedIntent = normalizeIntent(intent);
        const timestamp = this.now();
        const id = this.createId();
        if (!/^[A-Za-z0-9._:-]{1,128}$/.test(id)) {
            throw new Error("Invalid file-sync outbox id");
        }
        const record = await this.store.enqueue({
            ...normalizedIntent,
            id,
            attempts: 0,
            state: "queued",
            createdAtMs: timestamp,
            updatedAtMs: timestamp,
        }, this.capacity);
        return record
            ? { status: "queued", record: cloneRecord(record) }
            : { status: "capacity", capacity: this.capacity };
    }
    async list() {
        return (await this.store.list())
            .map(cloneRecord)
            .sort((left, right) => left.sequence - right.sequence);
    }
    async update(id, patch) {
        const record = (await this.store.list()).find(candidate => candidate.id === id);
        if (!record)
            return null;
        const updated = { ...record, ...patch, updatedAtMs: this.now() };
        await this.store.update(updated);
        return cloneRecord(updated);
    }
    async requeueFailed() {
        const failed = (await this.store.list()).filter(record => record.state === "failed");
        for (const record of failed) {
            await this.store.update({
                ...record,
                attempts: 0,
                state: "queued",
                lastReason: undefined,
                lastMessage: undefined,
                updatedAtMs: this.now(),
            });
        }
        return failed.length;
    }
    remove(id) {
        return this.store.remove(id);
    }
    claimNext(workspaceId) {
        return this.store.claimNext({
            workspaceId,
            claimOwner: this.claimOwner,
            claimToken: `claim:${defaultOutboxId()}`,
            nowMs: this.now(),
            leaseMs: this.claimLeaseMs,
        });
    }
    async updateClaimed(claim, patch, releaseClaim = false) {
        const updated = { ...claim.record, ...patch, updatedAtMs: this.now() };
        if (!await this.store.updateClaimed(updated, claim.claimToken, releaseClaim))
            return null;
        claim.record = cloneRecord(updated);
        return cloneRecord(updated);
    }
    removeClaimed(claim) {
        return this.store.removeClaimed(claim.record.id, claim.claimToken);
    }
}
export function createInMemoryFileSyncOutboxStore() {
    const records = new Map();
    const claims = new Map();
    let tail = Promise.resolve();
    let sequence = 0;
    const mutate = async (operation) => {
        const previous = tail;
        let release = () => undefined;
        tail = new Promise(resolve => { release = resolve; });
        await previous;
        try {
            return await operation();
        }
        finally {
            release();
        }
    };
    return {
        enqueue(record, capacity) {
            return mutate(() => {
                if (records.has(record.id))
                    return cloneRecord(records.get(record.id));
                if (records.size >= capacity)
                    return null;
                const stored = { ...record, sequence: ++sequence };
                records.set(stored.id, cloneRecord(stored));
                return cloneRecord(stored);
            });
        },
        list: () => mutate(() => [...records.values()].map(cloneRecord)),
        update: record => mutate(() => { records.set(record.id, cloneRecord(record)); }),
        remove: id => mutate(() => { records.delete(id); claims.delete(id); }),
        claimNext(args) {
            return mutate(() => {
                const record = [...records.values()]
                    .filter(candidate => candidate.workspaceId === args.workspaceId
                    && candidate.state !== "failed")
                    .sort((left, right) => left.sequence - right.sequence)[0];
                if (!record)
                    return null;
                const liveClaim = claims.get(record.id);
                if (liveClaim && liveClaim.expiresAtMs > args.nowMs)
                    return null;
                claims.set(record.id, {
                    token: args.claimToken,
                    owner: args.claimOwner,
                    expiresAtMs: args.nowMs + args.leaseMs,
                });
                return { record: cloneRecord(record), claimToken: args.claimToken };
            });
        },
        updateClaimed(record, claimToken, releaseClaim = false) {
            return mutate(() => {
                if (claims.get(record.id)?.token !== claimToken)
                    return false;
                records.set(record.id, cloneRecord(record));
                if (releaseClaim)
                    claims.delete(record.id);
                return true;
            });
        },
        removeClaimed(id, claimToken) {
            return mutate(() => {
                if (claims.get(id)?.token !== claimToken)
                    return false;
                records.delete(id);
                claims.delete(id);
                return true;
            });
        },
    };
}
let fallbackIdSequence = 0;
function defaultOutboxId() {
    if (typeof globalThis.crypto?.randomUUID === "function") {
        return globalThis.crypto.randomUUID();
    }
    fallbackIdSequence += 1;
    return `file-sync-${Date.now().toString(36)}-${fallbackIdSequence.toString(36)}`;
}
function normalizeIntent(intent) {
    if (!intent.workspaceId || intent.workspaceId.length > 256) {
        throw new Error("Invalid file-sync workspace id");
    }
    return {
        workspaceId: intent.workspaceId,
        providerId: normalizeFileSyncProviderId(intent.providerId),
        direction: intent.direction,
        fileKey: normalizeFileSyncKey(intent.fileKey),
    };
}
function cloneRecord(record) {
    return { ...record };
}
