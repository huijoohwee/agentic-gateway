// Named businesses near a point, from the live OpenStreetMap record. Needs no account, key or fee. Reads only, and stores nothing.
import { createOpenDataCache, createOpenDataHttpClient } from './open-data-http.mjs';

export const OSM_BUSINESS_ORIGIN = 'https://overpass-api.de';
export const OSM_BUSINESS_ATTRIBUTION = '© OpenStreetMap contributors';
export const OSM_BUSINESS_LICENCE = 'ODbL-1.0 https://opendatacommons.org/licenses/odbl/1-0/';
export const OSM_BUSINESS_LIMITS = Object.freeze({
  minRadiusMeters: 100, maxRadiusMeters: 5_000, maxCategories: 3, maxBusinesses: 600, cacheMs: 3_600_000, timeoutMs: 25_000, serverSeconds: 20,
});

const category = (label, tags) => Object.freeze({ label, tags: Object.freeze(tags) });
/** What a person can search for, and the OpenStreetMap tags each one covers. A search takes these names and never a raw tag. */
export const OSM_BUSINESS_CATEGORIES = Object.freeze({
  cafe: category('Cafés', { amenity: ['cafe'] }),
  restaurant: category('Restaurants', { amenity: ['restaurant'] }),
  'fast-food': category('Fast food', { amenity: ['fast_food'] }),
  'food-court': category('Food courts', { amenity: ['food_court'] }),
  bar: category('Bars and pubs', { amenity: ['bar', 'pub'] }),
  bakery: category('Bakeries and sweets', { shop: ['bakery', 'pastry', 'confectionery'] }),
  grocery: category('Groceries and fresh food', { shop: ['convenience', 'supermarket', 'greengrocer', 'butcher', 'seafood'] }),
  fashion: category('Clothes, shoes and jewellery', { shop: ['clothes', 'shoes', 'boutique', 'tailor', 'jewelry', 'bag'] }),
  beauty: category('Hair, beauty and massage', { shop: ['hairdresser', 'beauty', 'massage', 'cosmetics'] }),
  health: category('Clinics, dentists and pharmacies', { amenity: ['clinic', 'dentist', 'doctors', 'pharmacy', 'veterinary'] }),
  fitness: category('Gyms and studios', { leisure: ['fitness_centre', 'dance'] }),
  repair: category('Vehicle and device repair', { shop: ['car_repair', 'motorcycle_repair', 'bicycle', 'mobile_phone', 'electronics'], amenity: ['car_wash'] }),
  home: category('Home, hardware and flowers', { shop: ['furniture', 'hardware', 'doityourself', 'interior_decoration', 'florist'] }),
  services: category('Laundry, print, travel and opticians', { shop: ['laundry', 'dry_cleaning', 'copyshop', 'photo', 'travel_agency', 'optician', 'pet_grooming'] }),
  classes: category('Classes and tuition', { amenity: ['language_school', 'music_school', 'driving_school', 'prep_school'] }),
  lodging: category('Hotels and guest houses', { tourism: ['hotel', 'hostel', 'guest_house'] }),
});

const ID = /^osm-(node|way|relation)-([1-9]\d{0,15})$/;
const KEYS = Object.freeze(['amenity', 'shop', 'tourism', 'leisure']);
const PHONE = ['phone', 'contact:phone', 'contact:mobile', 'mobile'];
const WEBSITE = ['website', 'contact:website', 'url'];
const ORDER = ['website:menu', 'website:booking', 'website:orders', 'reservation:website', 'menu:url', 'contact:booking'];
const SOCIAL = Object.freeze({ facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', whatsapp: 'WhatsApp', telegram: 'Telegram', line: 'LINE', twitter: 'X' });

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}
const text = (value, max = 300) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
const first = (tags, keys) => keys.map(key => text(tags[key])).find(Boolean) ?? null;
const day = value => /^\d{4}-\d{2}-\d{2}/.test(value ?? '') && Number.isFinite(Date.parse(value.slice(0, 10))) ? value.slice(0, 10) : null;

function webAddress(value) {
  if (!value) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `http://${value}`);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/** The searched category an OpenStreetMap record belongs to, with the tag that decided it, or null. */
export function businessCategory(tags) {
  for (const [id, { tags: wanted }] of Object.entries(OSM_BUSINESS_CATEGORIES))
    for (const key of KEYS) if (wanted[key]?.includes(tags?.[key])) return { category: id, tag: `${key}:${tags[key]}` };
  return null;
}

/** One record as facts. Mapper names, operator names and email addresses are left out, because each can name a person. */
function readBusiness(element) {
  const tags = element?.tags, name = text(tags?.name, 120), kind = businessCategory(tags);
  const coords = [element?.lon ?? element?.center?.lon, element?.lat ?? element?.center?.lat];
  if (!ID.test(`osm-${element?.type}-${element?.id}`) || !name || !kind || !coords.every(Number.isFinite)) return null;
  const street = [tags['addr:housenumber'], tags['addr:street'] ?? tags['addr:place']].map(value => text(value)).filter(Boolean).join(' ');
  const address = text(tags['addr:full']) || (tags['addr:street'] || tags['addr:place'] ? [street, tags['addr:unit'] && `#${text(tags['addr:unit']).replace(/^#/, '')}`,
    tags['addr:city'], tags['addr:postcode']].map(value => text(value)).filter(Boolean).join(', ') : '');
  const social = Object.keys(SOCIAL).filter(key => text(tags[`contact:${key}`]) || text(tags[key])).map(key => SOCIAL[key]);
  return Object.freeze({
    id: `osm-${element.type}-${element.id}`, name, ...kind, coords,
    phone: first(tags, PHONE), website: webAddress(first(tags, WEBSITE)), orderLink: webAddress(first(tags, ORDER)), social,
    openingHours: first(tags, ['opening_hours']), address: address || null,
    brand: text(tags.brand, 120) || (tags['brand:wikidata'] ? name : null),
    editedOn: day(element.timestamp), checkedOn: day(first(tags, ['check_date', 'check_date:opening_hours', 'survey:date'])),
    url: `https://www.openstreetmap.org/${element.type}/${element.id}`,
  });
}
// People write these records, so one that is malformed is left out and never hides the rest.
function readSafely(element) {
  try { return readBusiness(element); } catch { return null; }
}

function searchQuery([lng, lat], radiusMeters, categories) {
  const near = `(around:${radiusMeters},${lat.toFixed(6)},${lng.toFixed(6)})`;
  const wanted = new Map();
  for (const id of categories) for (const [key, values] of Object.entries(OSM_BUSINESS_CATEGORIES[id].tags)) wanted.set(key, [...wanted.get(key) ?? [], ...values]);
  return [...wanted].map(([key, values]) => `nwr${near}["name"]["${key}"~"^(${values.join('|')})$"];`).join('');
}

/** fetchImpl, now and sleep are for tests. The address is fixed, so a caller cannot send a search elsewhere. */
export function createOsmBusinesses({ fetchImpl = globalThis.fetch, now = () => Date.now(), sleep } = {}) {
  const client = createOpenDataHttpClient({
    allowedOrigins: [OSM_BUSINESS_ORIGIN], fetchImpl, now, ...(sleep ? { sleep } : {}),
    cache: createOpenDataCache({ maxEntries: 24, maxBytes: 8_000_000, now }),
    spacingMs: 1_000, maxBytes: 480_000, timeoutMs: OSM_BUSINESS_LIMITS.timeoutMs, maxRetries: 1, baseBackoffMs: 2_000,
  });

  async function ask(statement, count, signal) {
    const query = `[out:json][timeout:${OSM_BUSINESS_LIMITS.serverSeconds}][maxsize:33554432];(${statement});out tags center meta ${count};`;
    let data;
    try {
      // The service refuses a request that does not name its program.
      ({ data } = await client.getJson({ origin: OSM_BUSINESS_ORIGIN, path: '/api/interpreter', query: { data: query },
        headers: { 'User-Agent': 'local-business-lookup/1.0' }, ttlMs: OSM_BUSINESS_LIMITS.cacheMs, signal }));
    } catch (error) {
      if (signal?.aborted) throw error;
      if ([429, 503, 504].includes(error?.status)) fail('OSM_BUSINESSES_BUSY', 'The OpenStreetMap search service is busy. Try again in a minute.');
      if (error?.code === 'OPEN_DATA_RESPONSE_TOO_LARGE') fail('OSM_BUSINESSES_TOO_MANY', 'Too many businesses match. Search a smaller area or fewer categories.');
      fail('OSM_BUSINESSES_UNAVAILABLE', 'The OpenStreetMap search service did not answer. Try again later.');
    }
    // A search the service gave up on still answers 200, with part of the records and a remark.
    if (!Array.isArray(data?.elements) || data.remark) fail('OSM_BUSINESSES_INCOMPLETE', 'The OpenStreetMap search did not finish. Search a smaller area or try again.');
    return { elements: data.elements, dataAsOf: day(data.osm3s?.timestamp_osm_base) };
  }
  const answer = (dataAsOf, fields) => Object.freeze({
    authority: false, costUsd: 0, retrievedAt: new Date(now()).toISOString(), dataAsOf, attribution: OSM_BUSINESS_ATTRIBUTION, licence: OSM_BUSINESS_LICENCE, ...fields,
  });

  /** point: [longitude, latitude]. categories: one to three names from OSM_BUSINESS_CATEGORIES. `truncated` means some matches are missing. */
  async function search({ point, radiusMeters = 1_000, categories, signal } = {}) {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90)
      fail('OSM_BUSINESSES_INVALID_QUERY', 'point must be [longitude, latitude]');
    if (!Number.isSafeInteger(radiusMeters) || radiusMeters < OSM_BUSINESS_LIMITS.minRadiusMeters || radiusMeters > OSM_BUSINESS_LIMITS.maxRadiusMeters)
      fail('OSM_BUSINESSES_INVALID_QUERY', `radiusMeters must be ${OSM_BUSINESS_LIMITS.minRadiusMeters} to ${OSM_BUSINESS_LIMITS.maxRadiusMeters}`);
    const wanted = Array.isArray(categories) ? [...new Set(categories)].sort() : [];
    if (!wanted.length || wanted.length > OSM_BUSINESS_LIMITS.maxCategories || !wanted.every(id => typeof id === 'string' && Object.hasOwn(OSM_BUSINESS_CATEGORIES, id)))
      fail('OSM_BUSINESSES_INVALID_QUERY', `Give one to ${OSM_BUSINESS_LIMITS.maxCategories} known categories`);
    const { elements, dataAsOf } = await ask(searchQuery(point, radiusMeters, wanted), OSM_BUSINESS_LIMITS.maxBusinesses + 1, signal);
    return answer(dataAsOf, { point: [...point], radiusMeters, categories: wanted, truncated: elements.length > OSM_BUSINESS_LIMITS.maxBusinesses,
      businesses: elements.slice(0, OSM_BUSINESS_LIMITS.maxBusinesses).map(readSafely).filter(Boolean) });
  }

  /** One business by its ID, or null when the record is gone or is no longer a named business. */
  async function get(id, { signal } = {}) {
    const [, type, number] = ID.exec(typeof id === 'string' ? id : '') ?? fail('OSM_BUSINESSES_INVALID_QUERY', 'id must look like osm-node-123');
    const { elements, dataAsOf } = await ask(`${type}(${number});`, 1, signal);
    return answer(dataAsOf, { business: readSafely(elements[0]) });
  }

  return Object.freeze({ search, get });
}
