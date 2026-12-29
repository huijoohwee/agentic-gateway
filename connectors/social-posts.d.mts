export const SOCIAL_POST_LIMITS: Readonly<{
  maxQueries: 4;
  maxTags: 4;
  maxDays: 365;
  maxPosts: 60;
  maxTextLength: 300;
  cacheMs: 900000;
  timeoutMs: 10000;
  thumbnailMaxBytes: 1000000;
  clipMaxBytes: 40000000;
  clipSeconds: 12;
}>;

export type SocialNetwork = 'bluesky' | 'mastodon';
export const SOCIAL_NETWORKS: Readonly<Record<SocialNetwork, Readonly<{ label: string; origin: string }>>>;

export interface SocialPost {
  readonly id: string;
  readonly network: SocialNetwork;
  readonly url: string;
  readonly text: string;
  readonly author: { readonly name: string; readonly handle: string };
  readonly postedAt: string;
  readonly likes: number;
  readonly reposts: number;
  readonly replies: number;
  /** likes + reposts + replies. Neither network reports views. */
  readonly reactions: number;
  readonly picture: { readonly url: string; readonly kind: 'photo' | 'video' | 'link'; readonly alt: string } | null;
  /** A clip to preview over the picture. Pass its url to clip(). */
  readonly clip: { readonly url: string } | null;
}

export interface SocialPostsResult {
  readonly authority: false;
  readonly costUsd: 0;
  readonly days: number;
  readonly retrievedAt: string;
  readonly posts: readonly SocialPost[];
  readonly networks: readonly {
    readonly network: SocialNetwork;
    readonly label: string;
    readonly status: 'ok' | 'partial' | 'busy' | 'unavailable' | 'not-asked';
    readonly shown: number;
  }[];
}

export interface SocialPostsQuery {
  queries?: readonly { phrase?: string; words?: readonly string[] }[];
  tags?: readonly string[];
  days?: number;
  limit?: number;
  perAuthor?: number;
  pictured?: boolean;
  signal?: AbortSignal;
}

export function hashtagOf(name: string): string;
export function mentions(text: string, terms: readonly string[]): boolean;
export function thumbnailUrl(value: unknown): string | null;
export function clipUrl(value: unknown): string | null;

export type SocialClip =
  | { type: 'application/vnd.apple.mpegurl'; parts: { url: string; seconds: number }[] }
  | { type: 'video/mp4' | 'video/mp2t'; status: 200 | 206; length: number | null; contentRange: string | null; body: ReadableStream<Uint8Array> };
export function socialSearchLinks(text: string): { label: string; url: string }[];

export function createSocialPosts(options?: {
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Readonly<{
  search(query: SocialPostsQuery): Promise<SocialPostsResult>;
  thumbnail(url: string, options?: { signal?: AbortSignal }): Promise<{ type: string; bytes: Uint8Array }>;
  clip(url: string, options?: { range?: string; signal?: AbortSignal }): Promise<SocialClip>;
}>;
