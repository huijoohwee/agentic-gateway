import { type FileSyncProvider } from "./contract.mjs";
export type FileSyncProviderRegistration = {
    status: "registered";
    providerId: string;
} | {
    status: "duplicate-id";
    providerId: string;
} | {
    status: "invalid-id";
    providerId: string;
} | {
    status: "unsupported-backend";
    providerId: string;
};
export declare class FileSyncProviderRegistry {
    private readonly providers;
    register(provider: FileSyncProvider): FileSyncProviderRegistration;
    get(providerId: string): FileSyncProvider | null;
    require(providerId: string): FileSyncProvider;
    listProviderIds(): string[];
}
