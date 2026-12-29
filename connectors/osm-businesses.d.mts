export const OSM_BUSINESS_ORIGIN: 'https://overpass-api.de';
export const OSM_BUSINESS_ATTRIBUTION: string;
export const OSM_BUSINESS_LICENCE: string;
export const OSM_BUSINESS_LIMITS: Readonly<{
  minRadiusMeters: 100;
  maxRadiusMeters: 5000;
  maxCategories: 3;
  maxBusinesses: 600;
  cacheMs: 3600000;
  timeoutMs: 25000;
  serverSeconds: 20;
}>;

export type OsmBusinessCategory =
  | 'cafe' | 'restaurant' | 'fast-food' | 'food-court' | 'bar' | 'bakery' | 'grocery' | 'fashion' | 'beauty' | 'health'
  | 'fitness' | 'repair' | 'home' | 'services' | 'classes' | 'lodging';
export const OSM_BUSINESS_CATEGORIES: Readonly<Record<OsmBusinessCategory, Readonly<{
  label: string;
  tags: Readonly<Partial<Record<'amenity' | 'shop' | 'tourism' | 'leisure', readonly string[]>>>;
}>>>;

/** A null or empty field means the public record does not hold it. It does not mean the business lacks it. */
export interface OsmBusiness {
  readonly id: string;
  readonly name: string;
  readonly category: OsmBusinessCategory;
  /** The deciding tag, such as “amenity:cafe”. */
  readonly tag: string;
  readonly coords: readonly [number, number];
  readonly phone: string | null;
  readonly website: string | null;
  /** A menu, booking or ordering page recorded apart from the website. */
  readonly orderLink: string | null;
  /** Names of the social apps the record links to. */
  readonly social: readonly string[];
  readonly openingHours: string | null;
  readonly address: string | null;
  readonly brand: string | null;
  readonly editedOn: string | null;
  readonly checkedOn: string | null;
  readonly url: string;
}

interface OsmBusinessAnswer {
  readonly authority: false;
  readonly costUsd: 0;
  readonly retrievedAt: string;
  readonly dataAsOf: string | null;
  readonly attribution: string;
  readonly licence: string;
}

export function businessCategory(tags: Record<string, string> | undefined): { category: OsmBusinessCategory; tag: string } | null;

export function createOsmBusinesses(options?: {
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Readonly<{
  search(query: {
    point: readonly [number, number];
    radiusMeters?: number;
    categories: readonly OsmBusinessCategory[];
    signal?: AbortSignal;
  }): Promise<OsmBusinessAnswer & {
    readonly point: readonly [number, number];
    readonly radiusMeters: number;
    readonly categories: readonly OsmBusinessCategory[];
    readonly truncated: boolean;
    readonly businesses: readonly OsmBusiness[];
  }>;
  get(id: string, options?: { signal?: AbortSignal }): Promise<OsmBusinessAnswer & { readonly business: OsmBusiness | null }>;
}>;
