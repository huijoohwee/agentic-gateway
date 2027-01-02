export const FILE_SYNC_LIMITS = Object.freeze({
    timeoutMs: 30_000,
    maxTransferBytes: 10 * 1024 * 1024,
    outboxCapacity: 10_000,
    maxAttempts: 3,
    retryDelaysMs: [1_000, 2_000],
    defaultPageSize: 200,
    maxListPages: 10_000,
    maxDeletions: 25,
});
/** The only remote backends this engine accepts. */
export const FILE_SYNC_BACKENDS = Object.freeze([
    "cloudflare",
    "github",
    "google-drive",
    "one-drive",
]);
export function isFileSyncBackend(value) {
    return FILE_SYNC_BACKENDS.includes(value);
}
const isFileSyncControlCharacter = (value) => {
    const codePoint = value.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127;
};
export const hasFileSyncControlCharacters = (value) => Array.from(value).some(isFileSyncControlCharacter);
export const replaceFileSyncControlCharacters = (value, replacement = " ") => Array.from(value, (character) => isFileSyncControlCharacter(character) ? replacement : character).join("");
export function normalizeFileSyncProviderId(value) {
    const normalized = value.normalize("NFC");
    if (!/^[a-z][a-z0-9.-]{0,63}$/.test(normalized)) {
        throw new Error("Invalid file-sync provider id");
    }
    return normalized;
}
export function normalizeFileSyncKey(value, options = {}) {
    const normalized = value.normalize("NFC");
    if (normalized === "" && options.allowRoot) {
        return normalized;
    }
    if (normalized === "" ||
        normalized.startsWith("/") ||
        normalized.endsWith("/") ||
        normalized.includes("\\") ||
        hasFileSyncControlCharacters(normalized)) {
        throw new Error("Invalid file-sync key");
    }
    const segments = normalized.split("/");
    if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
        throw new Error("Invalid file-sync key");
    }
    return normalized;
}
export function isUnsupportedFileSyncEntry(entry) {
    return entry.entryType !== "standard";
}
export function toFileSyncLedgerSide(entry) {
    if (!entry) {
        return null;
    }
    return {
        kind: entry.kind,
        sizeBytes: entry.sizeBytes,
        hashes: entry.hashes.map((hash) => ({ ...hash })),
        revision: entry.revision,
    };
}
