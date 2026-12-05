export declare const DISPLAY_MODES: readonly ['fullscreen', 'standalone', 'minimal-ui', 'browser'];
export declare const DISPLAY_OVERRIDES: readonly ['fullscreen', 'standalone', 'minimal-ui', 'browser', 'window-controls-overlay', 'tabbed'];
export declare const ICON_PURPOSES: readonly ['any', 'maskable', 'monochrome'];
export declare const ORIENTATIONS: readonly string[];
export declare const LAUNCH_CLIENT_MODES: readonly ['auto', 'focus-existing', 'navigate-existing', 'navigate-new'];
export declare const HANDLE_LINKS_MODES: readonly ['auto', 'preferred', 'not-preferred'];
export declare const SAFELISTED_PROTOCOLS: readonly string[];
export declare const webAppManifestLimits: Readonly<{
  maxManifestBytes: number;
  maxNameLength: number;
  maxShortNameLength: number;
  recommendedShortNameLength: number;
  maxDescriptionLength: number;
  maxIcons: number;
  maxShortcuts: number;
  maxFileHandlers: number;
  maxProtocolHandlers: number;
  minInstallableIconSize: number;
  recommendedInstallableIconSize: number;
}>;

export interface WebAppManifestCapabilities {
  readonly installable: boolean;
  readonly effectiveDisplay: string;
  readonly hasMaskableIcon: boolean;
  readonly windowControlsOverlay: boolean;
  readonly tabbedDisplay: boolean;
  readonly fileHandling: boolean;
  readonly shareTarget: boolean;
  readonly shareTargetFiles: boolean;
  readonly protocolHandling: boolean;
  readonly shortcuts: boolean;
}

export interface WebAppManifestValidationReport {
  readonly ok: boolean;
  readonly installable: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly normalized: Readonly<Record<string, unknown>>;
  readonly capabilities: WebAppManifestCapabilities;
  readonly requiredHostFacts: readonly string[];
}

export interface WebAppManifestOptions {
  baseUrl?: string;
}

export declare function sha256Hex(text: string | Uint8Array): string;
export declare function validateWebAppManifest(manifestInput: string | Record<string, unknown>, options?: WebAppManifestOptions): WebAppManifestValidationReport;
export declare function serializeWebAppManifest(manifestInput: string | Record<string, unknown>, options?: WebAppManifestOptions): string;
export declare function projectWebAppManifestCapabilities(manifestInput: string | Record<string, unknown>, options?: WebAppManifestOptions): Readonly<{
  capabilities: WebAppManifestCapabilities;
  routes: readonly string[];
  requirements: Readonly<Record<string, readonly string[]>>;
}>;
export declare function createWebAppManifestDescriptor(options?: { revision?: string }): Readonly<Record<string, unknown>>;
export declare const webAppManifestDescriptor: Readonly<Record<string, unknown>>;
export declare function createWebAppManifestEntry(bindings?: Record<string, unknown>, options?: { revision?: string }): Readonly<{
  manifest: Readonly<Record<string, unknown>>;
  bindings: Readonly<Record<string, unknown>>;
}>;
