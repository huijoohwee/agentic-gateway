/** Shared on/off and scope rules for autosave and storage sync. No timers, no network. */
export interface SyncAccount {
    readonly userId: string;
    readonly workspaceId: string;
}
export interface SyncSettingsStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}
export interface SyncSettingsOptions {
    readonly storage: () => SyncSettingsStorage | null | undefined;
    /** Null means nobody is signed in, so the setting belongs to this browser. */
    readonly account: () => SyncAccount | null;
}
export interface SyncSettings {
    key(baseKey: string): string;
    /** The stored choice, or null when this account has not chosen. */
    readChoice(baseKey: string): boolean | null;
    /** An account that has not chosen is off: signing in never starts sync by itself. */
    readEnabled(baseKey: string, signedOutDefault: boolean): boolean;
    writeEnabled(baseKey: string, enabled: boolean): boolean;
    readPath(baseKey: string): string;
    writePath(baseKey: string, path: string): boolean;
}
export declare function createSyncSettings(options: SyncSettingsOptions): SyncSettings;
/** Saves only the loaded document, only when it changed, and only once typing settles. */
export declare function shouldAutosave(args: {
    enabled: boolean;
    path: string | null | undefined;
    lastLoaded: {
        path: string;
        text: string;
    } | null;
    activeText: string;
    debouncedText: string;
}): boolean;
