import { FILE_SYNC_LIMITS, } from "./contract.mjs";
import { sanitizeFileSyncError } from "./errors.mjs";
import { raceWithFileSyncSignal, validateFileSyncEntry, } from "./operation-support.mjs";
export async function collectFileSyncListing(provider, prefix, createDeadline, filter) {
    const deadline = createDeadline(FILE_SYNC_LIMITS.timeoutMs);
    const entries = new Map();
    const selected = () => [...entries.values()].filter((entry) => !filter || filter(entry.key, entry));
    const seenCursors = new Set();
    let cursor = null;
    let snapshotVersion = null;
    try {
        for (let pageIndex = 0; pageIndex < FILE_SYNC_LIMITS.maxListPages; pageIndex += 1) {
            const page = await raceWithFileSyncSignal(provider.list(prefix, cursor, deadline.signal), deadline.signal);
            if (!page.snapshotVersion ||
                page.snapshotVersion.length > 256 ||
                (snapshotVersion && page.snapshotVersion !== snapshotVersion)) {
                throw new Error("File-sync listing version changed");
            }
            snapshotVersion = page.snapshotVersion;
            for (const rawEntry of page.entries) {
                const entry = validateFileSyncEntry(rawEntry);
                if ((prefix &&
                    entry.key !== prefix &&
                    !entry.key.startsWith(`${prefix}/`)) ||
                    entries.has(entry.key)) {
                    entries.delete(entry.key);
                    throw new Error("File-sync listing contains ambiguous keys");
                }
                entries.set(entry.key, entry);
            }
            if (page.complete && page.nextCursor === null) {
                return {
                    entries: selected(),
                    complete: true,
                    snapshotVersion,
                };
            }
            if (page.complete || page.nextCursor === null) {
                return {
                    entries: selected(),
                    complete: false,
                    snapshotVersion,
                    message: "File-sync listing ended without a complete snapshot",
                };
            }
            if (seenCursors.has(page.nextCursor)) {
                throw new Error("File-sync listing cursor repeated");
            }
            seenCursors.add(page.nextCursor);
            cursor = page.nextCursor;
        }
        throw new Error("File-sync listing page bound exceeded");
    }
    catch (error) {
        return {
            entries: selected(),
            complete: false,
            snapshotVersion,
            message: sanitizeFileSyncError(error),
        };
    }
    finally {
        provider.releaseOperation?.(deadline.signal);
        deadline.dispose();
    }
}
export function listingErrorOutcome(prefix, listing) {
    return listing.message
        ? [
            {
                fileKey: prefix || "<list>",
                status: "error",
                bytesTransferred: 0,
                reason: "incomplete-list",
                message: listing.message,
            },
        ]
        : [];
}
