import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as connector from '../connectors/osm-businesses.mjs';

const { OSM_BUSINESS_CATEGORIES, OSM_BUSINESS_LIMITS, businessCategory, createOsmBusinesses } = connector;
const NOW = Date.parse('2026-12-28T14:00:00Z'), POINT = [103.8318, 1.2847];
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const reply = (elements, extra = {}) => json({ osm3s: { timestamp_osm_base: '2026-12-28T13:55:00Z' }, elements, ...extra });
const cafe = (id, tags = {}, extra = {}) => ({ type: 'node', id, lat: 1.285, lon: 103.832, timestamp: '2026-05-06T02:32:45Z', user: 'a mapper', uid: 9,
  tags: { name: `Café ${id}`, amenity: 'cafe', ...tags }, ...extra });
function host(answers) {
  const calls = [];
  const fetchImpl = async (href, init) => { const url = new URL(href); calls.push({ url, init, query: url.searchParams.get('data') }); return answers(url, init, calls.length); };
  return { calls, lookup: createOsmBusinesses({ fetchImpl, now: () => NOW, sleep: async () => {} }) };
}
const refuses = (work, code) => assert.rejects(work, error => error.code === code);

test('a search sends one bounded request and returns facts with their source and date', async () => {
  const { calls, lookup } = host(() => reply([cafe(1, { 'contact:phone': '+65 6000 0000', website: 'loaf.example/shop', 'website:menu': 'https://loaf.example/menu', opening_hours: 'Mo-Fr 08:00-17:00',
    'addr:housenumber': '78', 'addr:street': 'Moh Guan Terrace', 'addr:unit': '01-19', 'addr:postcode': '162078', 'contact:instagram': '@loaf', check_date: '2026-04-01' }), cafe(2)]));
  const result = await lookup.search({ point: POINT, radiusMeters: 800, categories: ['cafe'] });
  assert.deepEqual(result.businesses[0], { id: 'osm-node-1', name: 'Café 1', category: 'cafe', tag: 'amenity:cafe', coords: [103.832, 1.285], phone: '+65 6000 0000',
    website: 'http://loaf.example/shop', orderLink: 'https://loaf.example/menu', social: ['Instagram'], openingHours: 'Mo-Fr 08:00-17:00', address: '78 Moh Guan Terrace, #01-19, 162078',
    brand: null, editedOn: '2026-05-06', checkedOn: '2026-04-01', url: 'https://www.openstreetmap.org/node/1' });
  const bare = result.businesses[1];
  assert.deepEqual([bare.phone, bare.website, bare.orderLink, bare.social, bare.openingHours, bare.address], [null, null, null, [], null, null]);
  assert.deepEqual([result.authority, result.costUsd, result.dataAsOf, result.truncated], [false, 0, '2026-12-28', false]);
  assert.match(result.attribution, /OpenStreetMap contributors/); assert.match(result.licence, /ODbL/);
  const [{ url, init, query }] = calls;
  assert.equal(url.origin + url.pathname, 'https://overpass-api.de/api/interpreter');
  assert.match(query, /nwr\(around:800,1\.284700,103\.831800\)\["name"\]\["amenity"~"\^\(cafe\)\$"\];/);
  assert.match(query, new RegExp(`out tags center meta ${OSM_BUSINESS_LIMITS.maxBusinesses + 1};$`));
  assert.deepEqual([init.method, init.credentials, init.redirect, init.referrerPolicy, 'Authorization' in init.headers], ['GET', 'omit', 'manual', 'no-referrer', false]);
  assert.match(init.headers['User-Agent'], /^local-business-lookup\/[\d.]+$/);
  await lookup.search({ point: POINT, radiusMeters: 800, categories: ['cafe', 'cafe'] });
  assert.equal(calls.length, 1, 'a repeated search is answered from memory');
});

test('names of mappers, operators and email addresses never leave the connector', async () => {
  const { lookup } = host(() => reply([cafe(1, { operator: 'Tan Ah Kow', email: 'tan@loaf.example', 'contact:email': 'tan@loaf.example' })]));
  assert.doesNotMatch(JSON.stringify(await lookup.search({ point: POINT, categories: ['cafe'] })), /mapper|Tan|@loaf/);
});

test('categories join into one request, and a shared brand is named', async () => {
  const { calls, lookup } = host(() => reply([cafe(1, { brand: 'Big Chain' }), cafe(2, { 'brand:wikidata': 'Q1' }), { type: 'way', id: 3, center: { lat: 1.28, lon: 103.83 }, tags: { name: 'Bread', shop: 'bakery' } }]));
  const { businesses } = await lookup.search({ point: POINT, categories: ['cafe', 'bakery', 'repair'] });
  assert.deepEqual(businesses.map(item => [item.id, item.category, item.brand]), [['osm-node-1', 'cafe', 'Big Chain'], ['osm-node-2', 'cafe', 'Café 2'], ['osm-way-3', 'bakery', null]]);
  assert.equal(calls[0].query.match(/nwr\(/g).length, 2, 'one statement for each kind of tag');
});

test('odd records are left out and never hide the rest', async () => {
  const { lookup } = host(() => reply([null, 1, {}, cafe(1, { name: ' ' }), cafe(2, {}, { lat: undefined }), cafe(-3), { type: 'area', id: 4, tags: { name: 'x', amenity: 'cafe' } },
    cafe(5, { amenity: 'parking' }), cafe(6, { website: 'javascript:alert(1)' }), cafe(7, { website: 'https://user:pass@loaf.example' })]));
  const { businesses } = await lookup.search({ point: POINT, categories: ['cafe'] });
  assert.deepEqual(businesses.map(item => [item.id, item.website]), [['osm-node-6', null], ['osm-node-7', null]]);
});

test('a search that is cut short says so', async () => {
  const many = Array.from({ length: OSM_BUSINESS_LIMITS.maxBusinesses + 1 }, (_, i) => cafe(i + 1));
  const { lookup } = host(() => reply(many));
  const result = await lookup.search({ point: POINT, categories: ['cafe'] });
  assert.deepEqual([result.truncated, result.businesses.length], [true, OSM_BUSINESS_LIMITS.maxBusinesses]);
  await refuses(host(() => reply([cafe(1)], { remark: 'runtime error: Query timed out' })).lookup.search({ point: POINT, categories: ['cafe'] }), 'OSM_BUSINESSES_INCOMPLETE');
});

test('a busy or broken service gives a reason a person can act on', async () => {
  for (const [status, code] of [[429, 'OSM_BUSINESSES_BUSY'], [504, 'OSM_BUSINESSES_BUSY'], [406, 'OSM_BUSINESSES_UNAVAILABLE']])
    await refuses(host(() => json({}, status)).lookup.search({ point: POINT, categories: ['cafe'] }), code);
  await refuses(host(() => { throw Error('offline'); }).lookup.search({ point: POINT, categories: ['cafe'] }), 'OSM_BUSINESSES_UNAVAILABLE');
  await refuses(host(() => json({ rows: [] })).lookup.search({ point: POINT, categories: ['cafe'] }), 'OSM_BUSINESSES_INCOMPLETE');
});

test('input outside the fixed lists is refused before any request', async () => {
  const { calls, lookup } = host(() => reply([]));
  for (const input of [{}, { point: [1] }, { point: ['103', 1] }, { point: [200, 1] }, { point: POINT, categories: [] }, { point: POINT, categories: ['cafe"];node(1);('] }, { point: POINT, categories: ['toString'] },
    { point: POINT, categories: ['cafe', 'bar', 'home', 'health'] }, { point: POINT, categories: ['cafe'], radiusMeters: 50 }, { point: POINT, categories: ['cafe'], radiusMeters: 9000 }, { point: POINT, categories: ['cafe'], radiusMeters: 1.5 }])
    await refuses(lookup.search({ categories: ['cafe'], ...input }), 'OSM_BUSINESSES_INVALID_QUERY');
  for (const id of [undefined, 5, 'osm-node-0', 'osm-node-1);node(2', 'node/1']) await refuses(lookup.get(id), 'OSM_BUSINESSES_INVALID_QUERY');
  assert.equal(calls.length, 0);
});

test('one business is read by its ID, and a record that is gone is null', async () => {
  const { calls, lookup } = host((url, init, count) => reply(count === 1 ? [cafe(12)] : []));
  assert.equal((await lookup.get('osm-node-12')).business.name, 'Café 12');
  assert.match(calls[0].query, /\(node\(12\);\);out tags center meta 1;$/);
  assert.equal((await lookup.get('osm-way-9')).business, null);
});

test('every category has a label and belongs to one group, and the types list the same names', () => {
  const tags = Object.values(OSM_BUSINESS_CATEGORIES).flatMap(({ tags: wanted }) => Object.entries(wanted).flatMap(([key, values]) => values.map(value => `${key}:${value}`)));
  assert.equal(new Set(tags).size, tags.length);
  assert.deepEqual(businessCategory({ shop: 'bakery' }), { category: 'bakery', tag: 'shop:bakery' }); assert.equal(businessCategory({ shop: 'vacant' }), null);
  assert.deepEqual(businessCategory({ amenity: 'food_court' }), { category: 'food-court', tag: 'amenity:food_court' });
  const types = readFileSync(new URL('../connectors/osm-businesses.d.mts', import.meta.url), 'utf8');
  for (const id of Object.keys(OSM_BUSINESS_CATEGORIES)) assert.match(types, new RegExp(`'${id}'`));
  for (const name of Object.keys(connector)) assert.match(types, new RegExp(`export (?:const|function) ${name}\\b`));
});

test('a record that names X lists it once', async () => {
  const { lookup } = host(() => reply([cafe(1, { 'contact:twitter': 'loaf' }), cafe(2, { twitter: 'loaf', 'contact:twitter': 'loaf' }), cafe(3, { twitter: 'loaf' }), cafe(4)]));
  const result = await lookup.search({ point: POINT, radiusMeters: 800, categories: ['cafe'] });
  assert.deepEqual(result.businesses.map(item => item.social), [['X'], ['X'], ['X'], []]);
});
