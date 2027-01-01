import { FILE_SYNC_LIMITS, isUnsupportedFileSyncEntry, normalizeFileSyncKey, toFileSyncLedgerSide, } from "./contract.mjs";
import { FileSyncOperationError, getFileSyncFailureReason, sanitizeFileSyncError, } from "./errors.mjs";
import { decideFileSyncTransfer, mayDeleteFileSyncDestination, } from "./classify.mjs";
import { compareFileSyncContent } from "./hashes.mjs";
import { raceWithFileSyncSignal, validateFileSyncEntry, } from "./operation-support.mjs";
export class FileSyncTransferExecutor {
    options;
    constructor(options) {
        this.options = options;
    }
    async transfer(direction, remote, fileKey, onConflict) {
        const key = normalizeFileSyncKey(fileKey);
        const deadline = this.options.createDeadline(FILE_SYNC_LIMITS.timeoutMs);
        const local = this.options.cacheProvider;
        const source = direction === "pull" ? remote : local;
        const destination = direction === "pull" ? local : remote;
        try {
            const [sourceEntry, destinationEntry, baseline] = await Promise.all([
                raceWithFileSyncSignal(source.stat(key, deadline.signal), deadline.signal),
                raceWithFileSyncSignal(destination.stat(key, deadline.signal), deadline.signal),
                raceWithFileSyncSignal(this.options.ledger.get(this.options.workspaceId, remote.providerId, key, deadline.signal), deadline.signal),
            ]);
            if (!sourceEntry) {
                throw new Error("File-sync source entry no longer exists");
            }
            const validatedSource = validateFileSyncEntry(sourceEntry);
            const validatedDestination = destinationEntry
                ? validateFileSyncEntry(destinationEntry)
                : null;
            const currentLocal = direction === "pull" ? validatedDestination : validatedSource;
            const currentRemote = direction === "pull" ? validatedSource : validatedDestination;
            const decision = decideFileSyncTransfer({
                direction,
                source: validatedSource,
                destination: validatedDestination,
                baseline,
                onConflict,
            });
            if (decision.action === "conflict") {
                return await this.recordConflict(remote, key, baseline, deadline.signal);
            }
            if (decision.action !== "copy") {
                return await this.recordTerminal(remote, key, currentLocal, currentRemote, deadline.signal, decision.action === "unchanged"
                    ? {
                        fileKey: key,
                        status: "already-synced",
                        bytesTransferred: 0,
                        matchedHash: decision.matchedHash,
                    }
                    : {
                        fileKey: key,
                        status: "unsupported",
                        bytesTransferred: 0,
                        reason: "unsupported-entry",
                    });
            }
            const bytes = await this.readBoundedBody(source, validatedSource, deadline.signal);
            const written = validateFileSyncEntry(await raceWithFileSyncSignal(destination.write({
                entry: validatedSource,
                bytes,
                expectedRevision: validatedDestination?.revision ?? null,
                trustedSourceHashes: validatedSource.hashes,
            }, deadline.signal), deadline.signal));
            const writtenComparison = compareFileSyncContent(validatedSource, written);
            if (writtenComparison.status === "different") {
                throw new Error("Destination did not persist the transferred content");
            }
            return await this.recordTerminal(remote, key, direction === "pull" ? written : validatedSource, direction === "pull" ? validatedSource : written, deadline.signal, {
                fileKey: key,
                status: "transferred",
                bytesTransferred: bytes?.byteLength ?? 0,
                matchedHash: writtenComparison.status === "equal"
                    ? writtenComparison.hash
                    : undefined,
            });
        }
        catch (error) {
            return toTransferError(key, deadline.signal.aborted
                ? new FileSyncOperationError("timeout", "File-sync deadline exceeded")
                : error);
        }
        finally {
            releaseProviderOperations(deadline.signal, source, destination);
            deadline.dispose();
        }
    }
    async deleteDestination(direction, remote, destinationEntry) {
        const entry = validateFileSyncEntry(destinationEntry);
        if (isUnsupportedFileSyncEntry(entry)) {
            return {
                fileKey: entry.key,
                status: "unsupported",
                bytesTransferred: 0,
                reason: "unsupported-entry",
            };
        }
        const destination = direction === "pull" ? this.options.cacheProvider : remote;
        const deadline = this.options.createDeadline(FILE_SYNC_LIMITS.timeoutMs);
        try {
            const baseline = await raceWithFileSyncSignal(this.options.ledger.get(this.options.workspaceId, remote.providerId, entry.key, deadline.signal), deadline.signal);
            if (!mayDeleteFileSyncDestination(direction, entry, baseline)) {
                return await this.recordConflict(remote, entry.key, baseline, deadline.signal);
            }
            await raceWithFileSyncSignal(destination.delete(entry.key, deadline.signal, entry.revision), deadline.signal);
            await this.putLedger(remote, entry.key, null, null, "transferred", deadline.signal);
            return {
                fileKey: entry.key,
                status: "transferred",
                bytesTransferred: 0,
            };
        }
        catch (error) {
            return toTransferError(entry.key, deadline.signal.aborted
                ? new FileSyncOperationError("timeout", "File-sync deadline exceeded")
                : error);
        }
        finally {
            releaseProviderOperations(deadline.signal, destination);
            deadline.dispose();
        }
    }
    /** Keeps the last agreed baseline, so a conflict stays a conflict until resolved. */
    async recordConflict(remote, key, baseline, signal) {
        await raceWithFileSyncSignal(this.options.ledger.put({
            workspaceId: this.options.workspaceId,
            providerId: remote.providerId,
            fileKey: key,
            local: baseline?.local ?? null,
            remote: baseline?.remote ?? null,
            status: "conflict",
            updatedAtMs: this.options.now(),
        }, signal), signal);
        return { fileKey: key, status: "conflict", bytesTransferred: 0, reason: "conflict" };
    }
    async readBoundedBody(source, sourceEntry, signal) {
        if (sourceEntry.kind === "directory") {
            return null;
        }
        if (sourceEntry.sizeBytes > FILE_SYNC_LIMITS.maxTransferBytes) {
            throw new FileSyncOperationError("limit-exceeded", "File exceeds the transfer size bound");
        }
        const body = await raceWithFileSyncSignal(source.read(sourceEntry.key, signal), signal);
        const bodyEntry = validateFileSyncEntry(body.entry);
        const bytes = new Uint8Array(body.bytes);
        if (bodyEntry.key !== sourceEntry.key ||
            bodyEntry.kind !== "file" ||
            bytes.byteLength !== bodyEntry.sizeBytes ||
            bytes.byteLength > FILE_SYNC_LIMITS.maxTransferBytes ||
            compareFileSyncContent(sourceEntry, bodyEntry).status !== "equal") {
            throw new FileSyncOperationError("limit-exceeded", "File body changed or violates the cumulative transfer bound");
        }
        return bytes;
    }
    async recordTerminal(remote, key, local, remoteEntry, signal, result) {
        await this.putLedger(remote, key, local, remoteEntry, result.status, signal, result.message);
        return result;
    }
    putLedger(remote, key, local, remoteEntry, status, signal, message) {
        const record = {
            workspaceId: this.options.workspaceId,
            providerId: remote.providerId,
            fileKey: key,
            local: toFileSyncLedgerSide(local),
            remote: toFileSyncLedgerSide(remoteEntry),
            status,
            updatedAtMs: this.options.now(),
            message: message ? sanitizeFileSyncError(message) : undefined,
        };
        return raceWithFileSyncSignal(this.options.ledger.put(record, signal), signal);
    }
}
function releaseProviderOperations(signal, ...providers) {
    const released = new Set();
    for (const provider of providers) {
        if (released.has(provider))
            continue;
        released.add(provider);
        provider.releaseOperation?.(signal);
    }
}
function toTransferError(fileKey, error) {
    return {
        fileKey,
        status: "error",
        bytesTransferred: 0,
        reason: getFileSyncFailureReason(error),
        message: sanitizeFileSyncError(error),
    };
}
