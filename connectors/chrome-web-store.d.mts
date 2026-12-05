export type ChromeWebStoreCategory =
  | 'Accessibility'
  | 'Blogging'
  | 'Developer Tools'
  | 'Fun'
  | 'News & Weather'
  | 'Photos'
  | 'Productivity'
  | 'Search Tools'
  | 'Shopping'
  | 'Social & Communication'
  | 'Sports';

export type ChromeWebStoreItemState =
  | 'ITEM_STATE_UNSPECIFIED'
  | 'PENDING_REVIEW'
  | 'STAGED'
  | 'PUBLISHED'
  | 'PUBLISHED_TO_TESTERS'
  | 'REJECTED'
  | 'CANCELLED';

export type ChromeWebStoreUploadState =
  | 'UPLOAD_STATE_UNSPECIFIED'
  | 'SUCCEEDED'
  | 'IN_PROGRESS'
  | 'FAILED'
  | 'NOT_FOUND';

export type ChromeWebStorePublishType =
  | 'PUBLISH_TYPE_UNSPECIFIED'
  | 'DEFAULT_PUBLISH'
  | 'STAGED_PUBLISH';

export type ChromeWebStoreConsoleSection =
  | 'edit'
  | 'package'
  | 'listing'
  | 'privacy'
  | 'distribution'
  | 'analytics';

export type ChromeWebStoreOperation =
  | 'fetchStatus'
  | 'upload'
  | 'publish'
  | 'cancelSubmission'
  | 'setPublishedDeployPercentage';

export interface ChromeWebStoreMetadata {
  readonly storeOrigin: 'https://chromewebstore.google.com';
  readonly legacyStoreOrigin: 'https://chrome.google.com';
  readonly devConsoleOrigin: 'https://chrome.google.com/webstore/devconsole';
  readonly apiOrigin: 'https://chromewebstore.googleapis.com';
  readonly apiVersion: 'v2';
  readonly v1SunsetDate: '2026-10-15';
  readonly scopes: Readonly<{
    readWrite: 'https://www.googleapis.com/auth/chromewebstore';
    readOnly: 'https://www.googleapis.com/auth/chromewebstore.readonly';
  }>;
  readonly apiCallCostUsd: 0;
  readonly consoleRegistrationFeeUsd: 5;
  readonly maxPackageBytes: 2147483648;
  readonly maxResponseBytes: 480000;
  readonly maxTimeoutMs: 30000;
  readonly rolloutMinSevenDayActiveUsers: 10000;
  readonly supportsCreateItemViaApi: false;
  readonly supportsVisibilityChangeViaApi: false;
  readonly categories: readonly ChromeWebStoreCategory[];
  readonly itemStates: readonly ChromeWebStoreItemState[];
  readonly uploadStates: readonly ChromeWebStoreUploadState[];
  readonly publishTypes: readonly ChromeWebStorePublishType[];
  readonly highScrutinyPermissions: readonly string[];
}

export const chromeWebStore: ChromeWebStoreMetadata;

export interface ChromeWebStoreUtmParams {
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  term?: string;
}

export interface ChromeWebStoreDetailUrlInput {
  itemId: string;
  slug?: string | null;
  hl?: string;
  utm?: ChromeWebStoreUtmParams;
  authuser?: number | string;
}

export interface ParsedChromeWebStoreUrl {
  readonly itemId: string;
  readonly slug: string | null;
  readonly canonicalUrl: string;
  readonly isLegacyHost: boolean;
  readonly query: Readonly<{
    hl?: string;
    authuser?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_content?: string;
    utm_term?: string;
  }>;
}

export interface ChromeWebStoreConsoleUrlInput {
  publisherId?: string;
  itemId?: string;
  section?: ChromeWebStoreConsoleSection;
}

export interface ChromeWebStoreImageAsset {
  width: number;
  height: number;
  format?: string;
}

export interface ChromeWebStoreListingInput {
  name: string;
  manifestName?: string;
  shortDescription: string;
  detailedDescription: string;
  category: ChromeWebStoreCategory;
  singlePurpose: string;
  storeIcon: ChromeWebStoreImageAsset & { format: string };
  screenshots: readonly ChromeWebStoreImageAsset[];
  smallPromoTile?: ChromeWebStoreImageAsset;
  marqueePromoTile?: ChromeWebStoreImageAsset;
  requestedPermissions?: readonly string[];
  hostPermissions?: readonly string[];
  permissionJustifications?: Readonly<Record<string, string>>;
  privacyPolicyUrl?: string;
  dataCollected?: readonly string[];
  usesStorageSync?: boolean;
  limitedUseCertified?: boolean;
}

export interface ChromeWebStoreListingValidation {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface ChromeWebStoreItemIdentity {
  readonly name: string;
  readonly publisherId: string;
  readonly itemId: string;
}

export interface ChromeWebStoreExpectedItem {
  publisherId?: string;
  itemId?: string;
}

export interface ChromeWebStoreBuiltRequest<Body = string | Uint8Array | null> {
  readonly operation: ChromeWebStoreOperation;
  readonly mutating: boolean;
  readonly costUsd: 0;
  readonly publisherId: string;
  readonly itemId: string;
  readonly name: string;
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly requiredScope: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Body;
  readonly bodyByteLength: number;
}

export interface ChromeWebStoreUploadInput {
  publisherId: string;
  itemId: string;
  body: Uint8Array;
  format?: 'zip' | 'crx';
  uploadType?: 'media';
}

export interface ChromeWebStoreUploadResult {
  readonly name: string;
  readonly publisherId: string;
  readonly itemId: string;
  readonly uploadState: ChromeWebStoreUploadState;
  readonly crxVersion: string | null;
  readonly asyncPending: boolean;
}

export interface ChromeWebStoreFetchStatusInput {
  publisherId: string;
  itemId: string;
}

export interface ChromeWebStoreDistributionChannel {
  readonly deployPercentage: number;
  readonly crxVersion: string;
}

export interface ChromeWebStoreRevisionStatus {
  readonly state: ChromeWebStoreItemState;
  readonly distributionChannels: readonly ChromeWebStoreDistributionChannel[];
}

export interface ChromeWebStoreStatusResult {
  readonly name: string;
  readonly publisherId: string;
  readonly itemId: string;
  readonly publicKey: string | null;
  readonly publishedItemRevisionStatus: ChromeWebStoreRevisionStatus | null;
  readonly submittedItemRevisionStatus: ChromeWebStoreRevisionStatus | null;
  readonly lastAsyncUploadState: ChromeWebStoreUploadState | null;
  readonly takenDown: boolean;
  readonly warned: boolean;
}

export interface ChromeWebStoreDeployInfo {
  deployPercentage: number;
}

export interface ChromeWebStorePublishInput {
  publisherId: string;
  itemId: string;
  publishType?: ChromeWebStorePublishType;
  deployInfos?: readonly ChromeWebStoreDeployInfo[];
  deployPercentage?: number;
  skipReview?: boolean;
  blockOnWarnings?: boolean;
}

export interface ChromeWebStorePublishWarning {
  readonly reason: string;
  readonly description: string;
}

export interface ChromeWebStorePublishResult {
  readonly name: string;
  readonly publisherId: string;
  readonly itemId: string;
  readonly state: ChromeWebStoreItemState;
  readonly warnings: readonly ChromeWebStorePublishWarning[];
}

export interface ChromeWebStoreCancelSubmissionInput {
  publisherId: string;
  itemId: string;
}

export interface ChromeWebStoreSetDeployPercentageInput {
  publisherId: string;
  itemId: string;
  deployPercentage: number;
  currentDeployPercentage?: number;
  sevenDayActiveUsers?: number;
}

export interface ChromeWebStoreReservationEffect {
  readonly provider: 'chrome-web-store';
  readonly publisherId: string;
  readonly itemId: string;
  readonly operation: ChromeWebStoreOperation;
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly requiredScope: string;
  readonly bodyByteLength: number;
  readonly costUsd: 0;
}

export interface ChromeWebStoreReservationGrant {
  effect: ChromeWebStoreReservationEffect;
  freeTier: true;
  providerHardCapUsd: 0;
  costUsd?: 0;
  reservedCalls: 1;
  expiresAt: number;
  bearerToken: string;
  scopes: readonly string[];
}

export interface ChromeWebStoreCallOptions {
  signal?: AbortSignal;
  confirmMutation?: boolean;
}

export interface ChromeWebStoreClientConfig {
  publisherId: string;
  allowedItemIds?: readonly string[];
  allowMutations?: boolean;
  reserve(effect: ChromeWebStoreReservationEffect): ChromeWebStoreReservationGrant | Promise<ChromeWebStoreReservationGrant>;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface ChromeWebStoreClient {
  fetchStatus(
    input: { itemId: string; publisherId?: string },
    options?: ChromeWebStoreCallOptions
  ): Promise<ChromeWebStoreStatusResult>;
  upload(
    input: Omit<ChromeWebStoreUploadInput, 'publisherId'> & { publisherId?: string },
    options?: ChromeWebStoreCallOptions
  ): Promise<ChromeWebStoreUploadResult>;
  publish(
    input: Omit<ChromeWebStorePublishInput, 'publisherId'> & { publisherId?: string },
    options?: ChromeWebStoreCallOptions
  ): Promise<ChromeWebStorePublishResult>;
  cancelSubmission(
    input: { itemId: string; publisherId?: string },
    options?: ChromeWebStoreCallOptions
  ): Promise<Readonly<Record<string, never>>>;
  setPublishedDeployPercentage(
    input: Omit<ChromeWebStoreSetDeployPercentageInput, 'publisherId'> & { publisherId?: string },
    options?: ChromeWebStoreCallOptions
  ): Promise<Readonly<Record<string, never>>>;
}

export interface ChromeWebStoreManifest {
  readonly id: 'extension/chrome-web-store';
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
  readonly routes: readonly ('offline' | 'api')[];
  readonly requirements: Readonly<Record<'offline' | 'api', readonly string[]>>;
  readonly schemaDigest: string;
  readonly revision: string;
}

export interface ChromeWebStoreRouteBinding {
  readonly revision: string;
  readonly schemaDigest: string;
  readonly costUsd: number;
  readonly offline: boolean;
  invoke(nativeRequest: unknown, grant?: unknown): unknown | Promise<unknown>;
}

export type ChromeWebStoreBindingInput =
  | ((nativeRequest: unknown, grant?: unknown) => unknown | Promise<unknown>)
  | Partial<ChromeWebStoreRouteBinding> & Pick<ChromeWebStoreRouteBinding, 'invoke'>;

export function buildChromeWebStoreDetailUrl(input: ChromeWebStoreDetailUrlInput): string;
export function parseChromeWebStoreUrl(url: string): ParsedChromeWebStoreUrl;
export function buildChromeWebStoreConsoleUrl(input?: ChromeWebStoreConsoleUrlInput): string;
export function validateChromeWebStoreListing(listing: ChromeWebStoreListingInput): ChromeWebStoreListingValidation;

export function formatChromeWebStoreItemName(publisherId: string, itemId: string): string;
export function parseChromeWebStoreItemName(name: string): ChromeWebStoreItemIdentity;

export function buildChromeWebStoreUploadRequest(input: ChromeWebStoreUploadInput): ChromeWebStoreBuiltRequest<Uint8Array>;
export function projectChromeWebStoreUploadResponse(payload: unknown, expected?: ChromeWebStoreExpectedItem): ChromeWebStoreUploadResult;

export function buildChromeWebStoreFetchStatusRequest(input: ChromeWebStoreFetchStatusInput): ChromeWebStoreBuiltRequest<null>;
export function projectChromeWebStoreStatusResponse(payload: unknown, expected?: ChromeWebStoreExpectedItem): ChromeWebStoreStatusResult;

export function buildChromeWebStorePublishRequest(input: ChromeWebStorePublishInput): ChromeWebStoreBuiltRequest<string>;
export function projectChromeWebStorePublishResponse(payload: unknown, expected?: ChromeWebStoreExpectedItem): ChromeWebStorePublishResult;

export function buildChromeWebStoreCancelSubmissionRequest(input: ChromeWebStoreCancelSubmissionInput): ChromeWebStoreBuiltRequest<string>;
export function projectChromeWebStoreCancelSubmissionResponse(payload: unknown): Readonly<Record<string, never>>;

export function buildChromeWebStoreSetDeployPercentageRequest(input: ChromeWebStoreSetDeployPercentageInput): ChromeWebStoreBuiltRequest<string>;
export function projectChromeWebStoreSetDeployPercentageResponse(payload: unknown): Readonly<Record<string, never>>;

export function createChromeWebStoreClient(config: ChromeWebStoreClientConfig): ChromeWebStoreClient;

export const chromeWebStoreManifest: ChromeWebStoreManifest;
export function createChromeWebStoreManifest(options?: { revision?: string }): ChromeWebStoreManifest;
export function createChromeWebStoreEntry(
  bindings?: { offline?: ChromeWebStoreBindingInput | null; api?: ChromeWebStoreBindingInput | null },
  options?: { revision?: string }
): Readonly<{
  manifest: ChromeWebStoreManifest;
  bindings: Readonly<Partial<Record<'offline' | 'api', ChromeWebStoreRouteBinding>>>;
}>;
