export type OffscreenReason =
  | 'AUDIO_PLAYBACK'
  | 'BLOBS'
  | 'CLIPBOARD'
  | 'DISPLAY_MEDIA'
  | 'DOM_PARSER'
  | 'DOM_SCRAPING'
  | 'IFRAME_SCRIPTING'
  | 'LOCAL_STORAGE'
  | 'MATCH_MEDIA'
  | 'TESTING'
  | 'USER_MEDIA'
  | 'WEB_RTC'
  | 'WORKERS'
  | 'BATTERY_STATUS'
  | 'GEOLOCATION';

export type HighScrutinyPermission =
  | 'cookies'
  | 'webRequest'
  | 'declarativeNetRequestWithHostAccess'
  | 'browsingData'
  | 'history'
  | 'bookmarks'
  | 'topSites'
  | 'tabs'
  | 'identity'
  | 'debugger'
  | 'proxy'
  | 'management'
  | 'clipboardRead'
  | 'desktopCapture'
  | 'tabCapture'
  | 'userScripts'
  | '<all_urls>';

export type BroadHostPattern = '<all_urls>' | '*://*/*' | 'http://*/*' | 'https://*/*';
export type ExtensionValidationTarget = 'chrome-web-store' | 'development';
export type BinaryInput = string | Uint8Array | ArrayBuffer;

export const OFFSCREEN_REASONS: readonly OffscreenReason[];
export const HIGH_SCRUTINY_PERMISSIONS: readonly HighScrutinyPermission[];
export const BROAD_HOST_PATTERNS: readonly BroadHostPattern[];

export const browserExtensionLimits: Readonly<{
  manifestVersion: 3;
  extensionIdLength: 32;
  maxNameLength: 75;
  maxShortNameLength: 12;
  maxDescriptionLength: 132;
  maxVersionSegments: 4;
  maxVersionSegmentValue: 65535;
  minUserScriptsChromeVersion: 120;
  maxArchiveBytes: 2147483648;
  maxBridgeMessageBytes: 480000;
  iconSizes: readonly [16, 32, 48, 128];
  staticDnrGuaranteedRules: 30000;
  staticDnrSharedRules: 300000;
  dynamicDnrRules: 30000;
  sessionDnrRules: 5000;
}>;

export function crc32(input: BinaryInput): number;
export function sha256Hex(input: BinaryInput): string;
export function isValidExtensionId(id: unknown): id is string;
export function deriveExtensionIdFromPublicKey(keyInput: BinaryInput): string;
export function buildExtensionOrigin(extensionId: string, path?: string): string;
export function buildChromiumAppRedirectUrl(extensionId: string, path?: string): string;

export interface ParsedExtensionOrigin {
  readonly scheme: 'chrome-extension' | 'https';
  readonly kind: 'extension' | 'chromiumapp-redirect';
  readonly extensionId: string;
  readonly origin: string;
  readonly pathname: string;
  readonly path: string;
  readonly search: string;
  readonly hash: string;
  readonly href: string;
}
export function parseExtensionOrigin(url: string | URL): ParsedExtensionOrigin;

export interface ParsedExtensionVersion {
  readonly raw: string;
  readonly segments: readonly number[];
  readonly normalized: string;
}
export function parseExtensionVersion(version: string): ParsedExtensionVersion;
export function compareExtensionVersions(left: string, right: string): -1 | 0 | 1;

export interface ExtensionManifestValidationOptions {
  target?: ExtensionValidationTarget;
}

export interface ExtensionManifestValidationReport {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly referencedFiles: readonly string[];
  readonly requiredDisclosures: readonly string[];
  readonly permissionJustificationsNeeded: readonly string[];
  readonly derivedExtensionId: string | null;
}

export interface ExtensionManifestV3 {
  manifest_version: 3;
  name: string;
  version: string;
  version_name?: string;
  description?: string;
  short_name?: string;
  minimum_chrome_version?: string;
  default_locale?: string;
  key?: string;
  icons?: Record<string, string>;
  action?: {
    default_popup?: string;
    default_title?: string;
    default_icon?: string | Record<string, string>;
  };
  background?: {
    service_worker: string;
    type?: 'module';
  };
  content_security_policy?: {
    extension_pages?: string;
    sandbox?: string;
  };
  permissions?: string[];
  optional_permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  side_panel?: { default_path: string };
  offscreen?: Record<string, unknown>;
  declarative_net_request?: {
    rule_resources: Array<{ id: string; enabled: boolean; path: string }>;
  };
  web_accessible_resources?: Array<{
    resources: string[];
    matches?: string[];
    extension_ids?: string[];
    use_dynamic_url?: boolean;
  }>;
  content_scripts?: Array<{
    matches: string[];
    js?: string[];
    css?: string[];
    run_at?: 'document_start' | 'document_end' | 'document_idle';
  }>;
  options_page?: string;
  options_ui?: { page: string; open_in_tab?: boolean };
  devtools_page?: string;
  sandbox?: { pages: string[] };
  [key: string]: unknown;
}

export interface ExtensionManifestSpec extends Partial<ExtensionManifestV3> {
  name: string;
  version: string;
  target?: ExtensionValidationTarget;
  serviceWorker?: string;
  versionName?: string;
  shortName?: string;
  minimumChromeVersion?: string;
  defaultLocale?: string;
  optionalPermissions?: string[];
  hostPermissions?: string[];
  optionalHostPermissions?: string[];
  contentScripts?: ExtensionManifestV3['content_scripts'];
  contentSecurityPolicy?: ExtensionManifestV3['content_security_policy'];
  webAccessibleResources?: ExtensionManifestV3['web_accessible_resources'];
  sidePanel?: ExtensionManifestV3['side_panel'];
  declarativeNetRequest?: ExtensionManifestV3['declarative_net_request'];
  optionsPage?: string;
  optionsUi?: ExtensionManifestV3['options_ui'];
}

export function validateExtensionManifest(
  manifest: unknown,
  options?: ExtensionManifestValidationOptions,
): ExtensionManifestValidationReport;

export function buildExtensionManifest(spec: ExtensionManifestSpec): Readonly<ExtensionManifestV3>;

export interface OffscreenDocumentRequest {
  url: string;
  reasons: readonly string[];
  justification: string;
}

export interface ValidationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export function validateOffscreenDocumentRequest(request: OffscreenDocumentRequest): ValidationResult;

export interface LocaleMessageEntry {
  message: string;
  description?: string;
  placeholders?: Record<string, { content: string; example?: string }>;
}

export interface LocaleValidationInput {
  defaultLocale?: string;
  locales?: Record<string, Record<string, LocaleMessageEntry> | string>;
  manifest?: Record<string, unknown>;
}

export interface LocaleValidationReport extends ValidationResult {
  readonly locales: readonly string[];
  readonly referencedMessages: readonly string[];
}

export function validateExtensionLocales(input?: LocaleValidationInput): LocaleValidationReport;

export type ArchiveFileEntries =
  | Record<string, BinaryInput>
  | Iterable<readonly [string, BinaryInput]>;

export interface PackedExtensionArchive {
  readonly bytes: Uint8Array;
  readonly byteLength: number;
  readonly fileCount: number;
  readonly paths: readonly string[];
  readonly sha256Hex: string;
}

export function packExtensionArchive(files: ArchiveFileEntries): PackedExtensionArchive;

export interface ArchiveIconMetadata {
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

export interface ExtensionArchiveInspectionReport extends ValidationResult {
  readonly format: 'zip' | 'file-map';
  readonly byteLength: number;
  readonly fileCount: number;
  readonly paths: readonly string[];
  readonly manifest: Record<string, unknown> | null;
  readonly manifestReport: ExtensionManifestValidationReport | null;
  readonly localeReport: LocaleValidationReport | null;
  readonly icons: Readonly<Record<string, ArchiveIconMetadata>>;
  readonly referencedFiles: readonly string[];
  readonly missingFiles: readonly string[];
  readonly forbiddenFiles: readonly string[];
}

export function inspectExtensionArchive(
  zipBytesOrFileMap: Uint8Array | ArrayBuffer | ArchiveFileEntries,
  options?: ExtensionManifestValidationOptions,
): ExtensionArchiveInspectionReport;

export interface ExtensionRuntimeSender {
  id?: string;
  url?: string;
  origin?: string;
  tab?: unknown;
  frameId?: number;
}

export interface ExtensionBridgeOptions {
  resolver: {
    discover(hostFacts?: Iterable<string>, options?: { route?: string }): unknown[];
    invoke(request: Record<string, unknown>, nativeRequest?: unknown, grant?: unknown): Promise<Record<string, unknown>>;
  };
  allowedExtensionIds: Iterable<string>;
  allowContentScripts?: boolean;
  maxBytes?: number;
  now?: () => number;
}

export interface ExtensionMessageBridge {
  dispatch(message: Record<string, unknown>, sender: ExtensionRuntimeSender, grant?: Record<string, unknown>): Promise<Record<string, unknown>>;
  createRuntimeListener(
    grantFactory?: (message: Record<string, unknown>, sender: ExtensionRuntimeSender) => unknown | Promise<unknown>,
  ): (message: Record<string, unknown>, sender: ExtensionRuntimeSender, sendResponse: (reply: Record<string, unknown>) => void) => boolean;
}

export function createExtensionMessageBridge(options: ExtensionBridgeOptions): ExtensionMessageBridge;

export interface BrowserExtensionCapabilityManifest {
  readonly id: 'extension/browser-extension';
  readonly major: 1;
  readonly owner: 'agentic-gateway';
  readonly operation: string;
  readonly input: string;
  readonly output: string;
  readonly mode: string;
  readonly fidelity: string;
  readonly locality: 'device';
  readonly features: readonly string[];
  readonly losses: readonly string[];
  readonly routes: readonly ('local' | 'runtime-bridge')[];
  readonly requirements: Readonly<Record<'local' | 'runtime-bridge', readonly string[]>>;
  readonly schemaDigest: string;
  readonly revision: string;
}

export function createBrowserExtensionManifest(options?: { revision?: string }): BrowserExtensionCapabilityManifest;
export const browserExtensionManifest: BrowserExtensionCapabilityManifest;

export interface BrowserExtensionRouteBinding {
  invoke(nativeRequest?: unknown, grant?: unknown): unknown | Promise<unknown>;
}

export function createBrowserExtensionEntry(
  bindings?: {
    local?: BrowserExtensionRouteBinding['invoke'] | BrowserExtensionRouteBinding;
    'runtime-bridge'?: BrowserExtensionRouteBinding['invoke'] | BrowserExtensionRouteBinding;
  },
  options?: { revision?: string },
): Readonly<{
  manifest: BrowserExtensionCapabilityManifest;
  bindings: Readonly<Record<string, Readonly<{
    revision: string;
    schemaDigest: string;
    costUsd: 0;
    offline: true;
    invoke: BrowserExtensionRouteBinding['invoke'];
  }>>>;
}>;
