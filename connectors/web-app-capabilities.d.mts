import type { SaveFilePickerHandle } from '../transfer/browser-files.d.mts';
import type { PageCapture, StagedPageCapture } from '../transfer/copied-page.d.mts';

export declare const WEB_APP_HOST_FACTS: readonly string[];
export declare const INPUT_MODE_PRIORITIES: Readonly<{
  touch: 3;
  pen: 3;
  keyboard: 2;
  mouse: 2;
  gamepad: 1;
}>;
export declare const webAppCapabilityLimits: Readonly<{
  maxFiles: number;
  defaultMaxFileBytes: number;
  ceilingMaxFileBytes: number;
  defaultMaxShareBytes: number;
  maxManagedConfigKeys: number;
  maxManagedConfigBytes: number;
  defaultInputHysteresisMs: number;
}>;

export type InputMode = keyof typeof INPUT_MODE_PRIORITIES;

export interface OpenedFileItem {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly lastModified: number;
  readonly file: File;
  readonly handle: SaveFilePickerHandle | null;
}

export interface RejectedFileItem {
  readonly name: string;
  readonly reason: 'max_files_exceeded' | 'invalid_file' | 'file_too_large' | 'unsupported_type';
}

export interface LaunchQueueResult {
  readonly files: readonly OpenedFileItem[];
  readonly rejected: readonly RejectedFileItem[];
  readonly targetUrl: string | null;
}

export interface OpenFilesResult {
  readonly cancelled: boolean;
  readonly source: 'picker' | 'fallback' | 'unavailable';
  readonly files: readonly OpenedFileItem[];
  readonly rejected: readonly RejectedFileItem[];
}

export interface SharePayload {
  title?: string;
  text?: string;
  url?: string;
  files?: File[];
}

export interface ConsumedShareTarget {
  readonly title: string;
  readonly text: string;
  readonly url: string;
  readonly files: readonly OpenedFileItem[];
  readonly rejected: readonly RejectedFileItem[];
  readonly stagedCapture: StagedPageCapture | null;
}

export interface InputModeSnapshot {
  readonly mode: InputMode;
  readonly pointerType: 'touch' | 'pen' | 'mouse' | null;
  readonly priority: number;
  readonly acceptsAllInputs: true;
  readonly lastUpdatedAt: number | null;
}

export declare function collectWebAppHostFacts(host?: unknown, options?: { probeCanvas?: boolean }): readonly string[];
export declare function consumeLaunchQueueFiles(
  launchQueue: { setConsumer?(consumer: (params: unknown) => void | Promise<void>): void } | undefined,
  onLaunch: (result: LaunchQueueResult) => void | Promise<void>,
  options?: { accept?: Record<string, string[]> | readonly string[]; maxFiles?: number; maxBytes?: number; allowedOrigin?: string },
): Readonly<{ supported: boolean }>;
export declare function openFilesWithFallback(options?: {
  host?: unknown;
  fallbackFiles?: () => Iterable<unknown> | Promise<Iterable<unknown> | null> | null;
  description?: string;
  accept?: Record<string, string[]> | readonly string[];
  multiple?: boolean;
  maxFiles?: number;
  maxBytes?: number;
}): Promise<OpenFilesResult>;
export declare function writeBackFileItem(item: OpenedFileItem, blob: Blob): Promise<boolean>;
export declare function shareWithFallback(
  payload: SharePayload,
  options?: { host?: unknown; fallback?: (data: SharePayload) => void | Promise<void>; maxBytes?: number },
): Promise<'shared' | 'fallback' | '' | null>;
export declare function consumeShareTarget(
  input: FormData | URLSearchParams | URL | string | { searchParams: URLSearchParams },
  options?: {
    pageCaptureStore?: { stage(url: string, html: string, text?: string): StagedPageCapture; consume(url: string): PageCapture | null };
    accept?: Record<string, string[]> | readonly string[];
    maxFiles?: number;
    maxBytes?: number;
  },
): Promise<ConsumedShareTarget>;
export declare function createInputModeTracker(options?: {
  initialMode?: InputMode;
  hysteresisMs?: number;
  now?: () => number;
}): Readonly<{
  observe(event: unknown, timestamp?: number): InputModeSnapshot;
  state(): InputModeSnapshot;
}>;
export declare function readManagedConfiguration(
  keys: readonly string[],
  navigatorLike?: unknown,
  options?: { maxBytes?: number },
): Promise<Readonly<Record<string, unknown>> | null>;
export declare function createWebAppCapabilitiesManifest(options?: { revision?: string }): Readonly<Record<string, unknown>>;
export declare const webAppCapabilitiesManifest: Readonly<Record<string, unknown>>;
export declare function createWebAppCapabilitiesEntry(
  bindings?: Record<string, unknown>,
  options?: { revision?: string },
): Readonly<{ manifest: Readonly<Record<string, unknown>>; bindings: Readonly<Record<string, unknown>> }>;
