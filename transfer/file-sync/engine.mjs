import { FILE_SYNC_LIMITS, isUnsupportedFileSyncEntry, normalizeFileSyncKey, } from "./contract.mjs";
import { createFileSyncDeadline, FileSyncOperationError, getFileSyncFailureReason, sanitizeFileSyncError, } from "./errors.mjs";
import { hasFileSyncSideChanged } from "./hashes.mjs";
import { compareFileSyncDeletionOrder, validateFileSyncEntry, } from "./operation-support.mjs";
import { decideFileSyncTransfer, mayDeleteFileSyncDestination, } from "./classify.mjs";
import { collectFileSyncListing, listingErrorOutcome, } from "./listing.mjs";
import { FileSyncTransferExecutor } from "./transfer-executor.mjs";
export class FileSyncEngine {
    workspaceId;
    cacheProvider;
    providers;
    ledger;
    outbox;
    runtime;
    allowRemote;
    sleep;
    createDeadline;
    transfers;
    constructor(options) {
        if (!options.workspaceId || options.workspaceId.length > 256) {
            throw new Error("Invalid file-sync workspace id");
        }
        if (options.cacheProvider.target !== "local-cache") {
            throw new Error("File-sync cache provider must target local cache");
        }
        const now = options.now ?? Date.now;
        this.workspaceId = options.workspaceId;
        this.cacheProvider = options.cacheProvider;
        this.providers = options.providers;
        this.ledger = options.ledger;
        this.outbox = options.outbox;
        this.runtime = options.runtime;
        this.allowRemote =
            options.allowRemote ??
                ((remote, runtime) => runtime !== "production" && remote.target === "external-file-storage");
        this.sleep =
            options.sleep ??
                ((delayMs) => new Promise((resolve) => globalThis.setTimeout(resolve, delayMs)));
        this.createDeadline = options.createDeadline ?? createFileSyncDeadline;
        this.transfers = new FileSyncTransferExecutor({
            workspaceId: this.workspaceId,
            cacheProvider: this.cacheProvider,
            ledger: this.ledger,
            now,
            createDeadline: this.createDeadline,
        });
    }
    pull(providerId, options = {}) {
        return this.sync("pull", providerId, options);
    }
    push(providerId, options = {}) {
        return this.sync("push", providerId, options);
    }
    /** Reports what `pull` or `push` would do. Writes nothing, not even the ledger. */
    async preview(direction, providerId, options = {}) {
        const result = {
            providerId,
            direction,
            items: [],
            bytesToCopy: 0,
            complete: false,
            deletionFenced: Boolean(options.deleteExtraneous),
        };
        try {
            const { remote, prefix, filter } = this.resolveBatch(providerId, options);
            options = { ...options, filter };
            const [localListing, remoteListing] = await Promise.all([
                this.list(this.cacheProvider, prefix, options),
                this.list(remote, prefix, options),
            ]);
            result.complete = localListing.complete && remoteListing.complete;
            result.message = localListing.message ?? remoteListing.message;
            const [source, destination] = direction === "pull"
                ? [remoteListing, localListing]
                : [localListing, remoteListing];
            const destinations = byKey(destination);
            for (const entry of source.entries) {
                const { action } = decideFileSyncTransfer({
                    direction,
                    source: entry,
                    destination: destinations.get(entry.key) ?? null,
                    baseline: await this.baseline(remote, entry.key),
                    onConflict: options.onConflict,
                });
                destinations.delete(entry.key);
                result.items.push({ fileKey: entry.key, action, sizeBytes: entry.sizeBytes });
                if (action === "copy")
                    result.bytesToCopy += entry.sizeBytes;
            }
            if (options.deleteExtraneous && result.complete) {
                const extras = [...destinations.values()].sort(compareFileSyncDeletionOrder);
                result.deletionFenced = extras.length > deletionLimit(options);
                for (const entry of extras) {
                    const allowed = !result.deletionFenced &&
                        mayDeleteFileSyncDestination(direction, entry, await this.baseline(remote, entry.key));
                    result.items.push({
                        fileKey: entry.key,
                        action: isUnsupportedFileSyncEntry(entry)
                            ? "unsupported"
                            : allowed
                                ? "delete"
                                : "conflict",
                        sizeBytes: entry.sizeBytes,
                    });
                }
            }
            return result;
        }
        catch (error) {
            return { ...result, message: sanitizeFileSyncError(error) };
        }
    }
    /** Reports what `reconcile` would do. Writes nothing. */
    async previewReconcile(providerId, options = {}) {
        try {
            const { remote, prefix, filter } = this.resolveBatch(providerId, options);
            const plan = await this.planReconcile(remote, prefix, { filter });
            return { providerId, ...plan };
        }
        catch (error) {
            return {
                providerId,
                items: [],
                complete: false,
                message: sanitizeFileSyncError(error),
            };
        }
    }
    /**
     * Two-way sync. Copies each one-sided change across, keeps both versions when
     * both sides changed, and never deletes: a file missing on one side after an
     * earlier sync is reported and kept on the other.
     */
    async reconcile(providerId, options = {}) {
        const outcomes = [];
        try {
            const { remote, prefix, filter } = this.resolveBatch(providerId, options);
            const plan = await this.planReconcile(remote, prefix, { filter });
            if (!plan.complete) {
                outcomes.push({
                    fileKey: prefix || "<list>",
                    status: "error",
                    bytesTransferred: 0,
                    reason: "incomplete-list",
                    message: plan.message,
                    direction: null,
                });
            }
            for (const item of plan.items) {
                const result = item.direction
                    ? await this.transfers.transfer(item.direction, remote, item.fileKey)
                    : {
                        fileKey: item.fileKey,
                        status: "conflict",
                        bytesTransferred: 0,
                        reason: "conflict",
                        message: item.message,
                    };
                outcomes.push({ ...result, direction: item.direction });
            }
            return { providerId, outcomes, complete: plan.complete };
        }
        catch (error) {
            outcomes.push({
                ...toErrorResult(options.prefix || "<policy>", error),
                direction: null,
            });
            return { providerId, outcomes, complete: false };
        }
    }
    async planReconcile(remote, prefix, options) {
        const [local, remoteSide] = await Promise.all([
            this.list(this.cacheProvider, prefix, options),
            this.list(remote, prefix, options),
        ]);
        if (!local.complete || !remoteSide.complete) {
            // An absent file proves nothing in a partial listing.
            return {
                items: [],
                complete: false,
                message: local.message ?? remoteSide.message ?? "File-sync listing is incomplete",
            };
        }
        const locals = byKey(local);
        const remotes = byKey(remoteSide);
        const items = [];
        for (const fileKey of [...new Set([...locals.keys(), ...remotes.keys()])].sort()) {
            const here = locals.get(fileKey) ?? null;
            const there = remotes.get(fileKey) ?? null;
            const baseline = await this.baseline(remote, fileKey);
            if ((!here || !there) && baseline?.local && baseline.remote) {
                items.push({
                    fileKey,
                    direction: null,
                    action: "conflict",
                    sizeBytes: (here ?? there)?.sizeBytes ?? 0,
                    message: here
                        ? "Deleted from remote storage; the local copy is kept"
                        : "Deleted locally; the remote copy is kept",
                });
                continue;
            }
            const pull = !here ||
                (there !== null &&
                    Boolean(baseline?.local) &&
                    !hasFileSyncSideChanged(here, baseline?.local ?? null));
            const source = pull ? there : here;
            if (!source)
                continue;
            const direction = pull ? "pull" : "push";
            const { action } = decideFileSyncTransfer({
                direction,
                source,
                destination: pull ? here : there,
                baseline,
            });
            items.push({ fileKey, direction, action, sizeBytes: source.sizeBytes });
        }
        return { items, complete: true };
    }
    async queueTransfer(providerId, direction, fileKey) {
        let remote;
        try {
            remote = this.providers.require(providerId);
            this.assertRuntimeAllowed(remote);
        }
        catch (error) {
            return toErrorResult(fileKey, error);
        }
        let result;
        try {
            result = await this.outbox.enqueue({
                workspaceId: this.workspaceId,
                providerId: remote.providerId,
                direction,
                fileKey,
            });
        }
        catch (error) {
            return toErrorResult(fileKey, error);
        }
        if (result.status === "capacity") {
            return {
                fileKey,
                status: "error",
                bytesTransferred: 0,
                reason: "queue-capacity",
                message: "File-sync outbox is at capacity",
            };
        }
        return { fileKey, status: "queued", bytesTransferred: 0 };
    }
    async drainOutbox() {
        await this.outbox.requeueFailed();
        const outcomes = [];
        for (;;) {
            const claim = await this.outbox.claimNext(this.workspaceId);
            if (!claim)
                break;
            const record = claim.record;
            let finalResult = null;
            let attempts = record.attempts;
            if (attempts >= FILE_SYNC_LIMITS.maxAttempts) {
                finalResult = {
                    fileKey: record.fileKey,
                    status: "error",
                    bytesTransferred: 0,
                    reason: record.lastReason ?? "failed",
                    message: record.lastMessage ?? "File-sync retry budget exhausted",
                };
                await this.outbox.updateClaimed(claim, {
                    attempts,
                    state: "failed",
                    lastReason: finalResult.reason,
                    lastMessage: finalResult.message,
                }, true);
                outcomes.push(finalResult);
                continue;
            }
            while (attempts < FILE_SYNC_LIMITS.maxAttempts) {
                attempts += 1;
                if (!await this.outbox.updateClaimed(claim, {
                    attempts,
                    state: "retrying",
                }))
                    throw new Error("File-sync outbox claim was lost");
                const remote = this.providers.get(record.providerId);
                if (!remote) {
                    finalResult = toErrorResult(record.fileKey, new Error("Unknown file-sync provider"));
                }
                else {
                    try {
                        this.assertRuntimeAllowed(remote);
                        finalResult = await this.transfers.transfer(record.direction, remote, record.fileKey);
                    }
                    catch (error) {
                        finalResult = toErrorResult(record.fileKey, error);
                    }
                }
                if (finalResult.status === "transferred" ||
                    finalResult.status === "already-synced") {
                    if (!await this.outbox.removeClaimed(claim)) {
                        throw new Error("File-sync outbox acknowledgement was rejected");
                    }
                    break;
                }
                if (!isRetryable(finalResult) ||
                    attempts >= FILE_SYNC_LIMITS.maxAttempts) {
                    if (!await this.outbox.updateClaimed(claim, {
                        attempts,
                        state: "failed",
                        lastReason: finalResult.reason,
                        lastMessage: finalResult.message,
                    }, true))
                        throw new Error("File-sync outbox claim was lost");
                    break;
                }
                if (!await this.outbox.updateClaimed(claim, {
                    attempts,
                    state: "retrying",
                    lastReason: finalResult.reason,
                    lastMessage: finalResult.message,
                }))
                    throw new Error("File-sync outbox claim was lost");
                await this.sleep(FILE_SYNC_LIMITS.retryDelaysMs[attempts - 1]);
            }
            if (finalResult) {
                outcomes.push(finalResult);
            }
        }
        return outcomes;
    }
    async sync(direction, providerId, options) {
        let remote;
        let prefix;
        try {
            const batch = this.resolveBatch(providerId, options);
            ({ remote, prefix } = batch);
            options = { ...options, filter: batch.filter };
        }
        catch (error) {
            return {
                providerId,
                direction,
                outcomes: [toErrorResult(options.prefix ?? "<policy>", error)],
                deletionFenced: Boolean(options.deleteExtraneous),
                snapshotVersion: null,
            };
        }
        if (options.mode === "offline") {
            return this.queueOffline(direction, remote, prefix, options);
        }
        const source = direction === "pull" ? remote : this.cacheProvider;
        const destination = direction === "pull" ? this.cacheProvider : remote;
        const sourceListing = await this.list(source, prefix, options);
        const outcomes = listingErrorOutcome(prefix, sourceListing);
        for (const entry of sourceListing.entries) {
            outcomes.push(await this.transfers.transfer(direction, remote, entry.key, options.onConflict));
        }
        let deletionFenced = Boolean(options.deleteExtraneous) && !sourceListing.complete;
        if (options.deleteExtraneous && sourceListing.complete) {
            const destinationListing = await this.list(destination, prefix, options);
            if (!destinationListing.complete) {
                deletionFenced = true;
                outcomes.push(...listingErrorOutcome(prefix, {
                    ...destinationListing,
                    message: destinationListing.message ??
                        "Destination listing is incomplete; deletion is fenced",
                }));
            }
            else {
                const sourceKeys = new Set(sourceListing.entries.map((entry) => entry.key));
                const extras = destinationListing.entries
                    .filter((entry) => !sourceKeys.has(entry.key))
                    .sort(compareFileSyncDeletionOrder);
                if (extras.length > deletionLimit(options)) {
                    deletionFenced = true;
                    outcomes.push(deletionLimitOutcome(prefix, extras.length));
                }
                else {
                    for (const extra of extras) {
                        outcomes.push(await this.transfers.deleteDestination(direction, remote, extra));
                    }
                }
            }
        }
        return {
            providerId: remote.providerId,
            direction,
            outcomes,
            deletionFenced,
            snapshotVersion: sourceListing.snapshotVersion,
        };
    }
    async queueOffline(direction, remote, prefix, options) {
        let entries = options.plannedEntries ?? null;
        let snapshotVersion = null;
        let deletionFenced = Boolean(options.deleteExtraneous);
        const outcomes = [];
        if (!entries && direction === "push") {
            const listing = await this.list(this.cacheProvider, prefix, options);
            entries = listing.entries;
            snapshotVersion = listing.snapshotVersion;
            deletionFenced ||= !listing.complete;
            outcomes.push(...listingErrorOutcome(prefix, listing));
        }
        if (!entries) {
            return {
                providerId: remote.providerId,
                direction,
                outcomes: [
                    {
                        fileKey: prefix || "<offline>",
                        status: "error",
                        bytesTransferred: 0,
                        reason: "failed",
                        message: "Offline pull requires a previously persisted manifest",
                    },
                ],
                deletionFenced,
                snapshotVersion,
            };
        }
        for (const rawEntry of entries) {
            let entry;
            try {
                entry = validateFileSyncEntry(rawEntry);
            }
            catch (error) {
                outcomes.push(toErrorResult(rawEntry.key || "<entry>", error));
                continue;
            }
            if (isUnsupportedFileSyncEntry(entry)) {
                outcomes.push({
                    fileKey: entry.key,
                    status: "unsupported",
                    bytesTransferred: 0,
                    reason: "unsupported-entry",
                });
            }
            else {
                outcomes.push(await this.queueTransfer(remote.providerId, direction, entry.key));
            }
        }
        return {
            providerId: remote.providerId,
            direction,
            outcomes,
            deletionFenced,
            snapshotVersion,
        };
    }
    resolveBatch(providerId, options) {
        const remote = this.providers.require(providerId);
        this.assertRuntimeAllowed(remote);
        const { filter } = options;
        // Comparing folders with a store that has none would report each as deleted.
        const flat = remote.directories === false || this.cacheProvider.directories === false;
        return {
            remote,
            prefix: normalizeFileSyncKey(options.prefix ?? "", { allowRoot: true }),
            filter: flat
                ? (key, entry) => entry?.kind !== "directory" && (!filter || filter(key, entry))
                : filter,
        };
    }
    list(provider, prefix, options) {
        return collectFileSyncListing(provider, prefix, this.createDeadline, options.filter);
    }
    async baseline(remote, key) {
        const deadline = this.createDeadline(FILE_SYNC_LIMITS.timeoutMs);
        try {
            return await this.ledger.get(this.workspaceId, remote.providerId, key, deadline.signal);
        }
        finally {
            deadline.dispose();
        }
    }
    assertRuntimeAllowed(remote) {
        if (!this.allowRemote(remote, this.runtime())) {
            throw new FileSyncOperationError("runtime-forbidden", "File sync to this storage is not allowed here");
        }
    }
}
function byKey(listing) {
    return new Map(listing.entries.map((entry) => [entry.key, entry]));
}
function deletionLimit(options) {
    const limit = options.maxDeletions ?? FILE_SYNC_LIMITS.maxDeletions;
    return Number.isSafeInteger(limit) && limit >= 0 ? limit : 0;
}
function deletionLimitOutcome(prefix, count) {
    return {
        fileKey: prefix || "<delete>",
        status: "error",
        bytesTransferred: 0,
        reason: "limit-exceeded",
        message: `Nothing was deleted: ${count} files exceed the deletion limit`,
    };
}
function isRetryable(result) {
    return (result.status === "error" &&
        (result.reason === "failed" || result.reason === "timeout"));
}
function toErrorResult(fileKey, error) {
    return {
        fileKey,
        status: "error",
        bytesTransferred: 0,
        reason: getFileSyncFailureReason(error),
        message: sanitizeFileSyncError(error),
    };
}
