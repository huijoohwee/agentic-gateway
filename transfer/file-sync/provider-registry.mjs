import { isFileSyncBackend, normalizeFileSyncProviderId, } from "./contract.mjs";
export class FileSyncProviderRegistry {
    providers = new Map();
    register(provider) {
        let providerId;
        try {
            providerId = normalizeFileSyncProviderId(provider.providerId);
        }
        catch {
            return { status: "invalid-id", providerId: provider.providerId };
        }
        if (!isFileSyncBackend(provider.backend)) {
            return { status: "unsupported-backend", providerId };
        }
        if (this.providers.has(providerId)) {
            return { status: "duplicate-id", providerId };
        }
        this.providers.set(providerId, provider);
        return { status: "registered", providerId };
    }
    get(providerId) {
        try {
            return (this.providers.get(normalizeFileSyncProviderId(providerId)) ?? null);
        }
        catch {
            return null;
        }
    }
    require(providerId) {
        const provider = this.get(providerId);
        if (!provider) {
            throw new Error("Unknown file-sync provider");
        }
        return provider;
    }
    listProviderIds() {
        return [...this.providers.keys()].sort();
    }
}
