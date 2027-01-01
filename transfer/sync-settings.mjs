const MAX_PATH_LENGTH = 1024;
export function createSyncSettings(options) {
    const key = (baseKey) => {
        const account = options.account();
        return account
            ? `${baseKey}:account:${encodeURIComponent(account.userId)}:${encodeURIComponent(account.workspaceId)}`
            : baseKey;
    };
    const read = (baseKey) => {
        try {
            return options.storage()?.getItem(key(baseKey)) ?? null;
        }
        catch {
            return null;
        }
    };
    const write = (baseKey, value) => {
        try {
            const storage = options.storage();
            if (!storage)
                return false;
            storage.setItem(key(baseKey), value);
            return true;
        }
        catch {
            return false;
        }
    };
    const readChoice = (baseKey) => {
        const value = read(baseKey);
        if (value === "true" || value === "1")
            return true;
        return value === "false" || value === "0" ? false : null;
    };
    return Object.freeze({
        key,
        readChoice,
        readEnabled: (baseKey, signedOutDefault) => readChoice(baseKey) ?? (options.account() ? false : signedOutDefault),
        writeEnabled: (baseKey, enabled) => write(baseKey, String(enabled)),
        readPath: (baseKey) => {
            const value = read(baseKey);
            return value && value.length <= MAX_PATH_LENGTH ? value : "/";
        },
        writePath: (baseKey, path) => write(baseKey, (path || "/").slice(0, MAX_PATH_LENGTH)),
    });
}
/** Saves only the loaded document, only when it changed, and only once typing settles. */
export function shouldAutosave(args) {
    return Boolean(args.enabled &&
        args.path &&
        args.lastLoaded?.path === args.path &&
        args.activeText !== args.lastLoaded.text &&
        args.debouncedText === args.activeText);
}
