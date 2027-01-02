import { isUnsupportedFileSyncEntry, } from "./contract.mjs";
import { compareFileSyncContent, hasFileSyncSideChanged } from "./hashes.mjs";
/**
 * One rule for preview and execution. The destination is overwritten only when
 * it still matches what this device last synced; anything else is kept.
 */
export function decideFileSyncTransfer(args) {
    const { direction, source, destination, baseline } = args;
    if (isUnsupportedFileSyncEntry(source) ||
        (destination && isUnsupportedFileSyncEntry(destination))) {
        return { action: "unsupported" };
    }
    if (!destination)
        return { action: "copy" };
    const comparison = compareFileSyncContent(source, destination);
    if (comparison.status === "equal") {
        return { action: "unchanged", matchedHash: comparison.hash };
    }
    if (args.onConflict === "take-source")
        return { action: "copy" };
    const synced = baseline
        ? direction === "pull"
            ? baseline.local
            : baseline.remote
        : null;
    return synced && !hasFileSyncSideChanged(destination, synced)
        ? { action: "copy" }
        : { action: "conflict" };
}
/** A destination-only file may be deleted only if it is an unchanged synced copy. */
export function mayDeleteFileSyncDestination(direction, destination, baseline) {
    if (!baseline || baseline.status === "conflict")
        return false;
    const synced = direction === "pull" ? baseline.local : baseline.remote;
    return Boolean(synced) && !hasFileSyncSideChanged(destination, synced);
}
