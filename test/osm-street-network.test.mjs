import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileOsmStreets, OSM_STREET_ATTRIBUTION } from '../connectors/osm-street-network.mjs';

// Synthetic elements in OpenStreetMap's JSON shape. No real place or source data.
const node = (id, x, y, tags) => ({ type: 'node', id, lon: 103 + x / 1000, lat: 1 + y / 1000, ...(tags && { tags }) });
const way = (id, nodes, tags) => ({ type: 'way', id, nodes, tags });
const options = { id: 'synthetic', sourceDate: '2026-12-24' };
const line = [node(1, 0, 0), node(2, 1, 0), node(3, 2, 0), node(4, 1, 1)];
const compile = elements => compileOsmStreets({ elements }, options);
const modes = tags => compile([...line, way(1, [1, 2], tags)]).network.edges[0].modes;

test('streets split only where they meet and keep provenance', () => {
  const { network, review } = compile([...line, way(9, [2, 4], { highway: 'steps' }), way(5, [1, 2, 3], { highway: 'residential', name: 'Low Street' })]);
  assert.deepEqual(network.edges.map(edge => edge.id), ['way/5#0', 'way/5#1', 'way/9#0']);
  assert.equal(network.edges[0].name, 'Low Street');
  assert.deepEqual(network.edges[2].modes, { walk: 'both' });
  assert.equal(network.nodes.length, 4);
  assert.equal(network.attribution, OSM_STREET_ATTRIBUTION);
  assert.match(network.licence, /ODbL/);
  assert.deepEqual([review.ways, review.accepted], [2, 2]);
  const single = compile([...line, way(5, [1, 2, 3], { highway: 'path' })]).network;
  assert.equal(single.edges.length, 1);
  assert.deepEqual(single.edges[0].via, [[103.001, 1]]);
});

test('specific access wins, one-way applies to the right mode and dismount excludes cycling', () => {
  assert.deepEqual(modes({ highway: 'residential' }), { walk: 'both', cycle: 'both' });
  assert.deepEqual(modes({ highway: 'service', access: 'private', foot: 'yes' }), { walk: 'both' });
  assert.deepEqual(modes({ highway: 'residential', oneway: 'yes' }), { walk: 'both', cycle: 'forward' });
  assert.deepEqual(modes({ highway: 'residential', oneway: '-1' }), { walk: 'both', cycle: 'backward' });
  assert.deepEqual(modes({ highway: 'residential', oneway: 'yes', 'oneway:bicycle': 'no' }), { walk: 'both', cycle: 'both' });
  assert.deepEqual(modes({ highway: 'primary', junction: 'roundabout' }), { walk: 'both', cycle: 'forward' });
  assert.deepEqual(modes({ highway: 'footway', bicycle: 'designated' }), { walk: 'both', cycle: 'both' });
  assert.deepEqual(modes({ highway: 'path', bicycle: 'dismount' }), { walk: 'both' });
  assert.deepEqual(modes({ highway: 'trunk', foot: 'yes' }), { walk: 'both' });
});

test('a closed barrier is a dead end on both sides for the refused mode', () => {
  const gate = tags => compile([line[0], node(2, 1, 0, tags), line[2], way(1, [1, 2, 3], { highway: 'path' })]);
  const closed = gate({ barrier: 'gate', access: 'private' });
  assert.equal(closed.network.nodes.length, 6);
  assert.equal(closed.network.edges.length, 4);
  assert.equal(closed.review.closedBarriers, 1);
  assert.equal(closed.network.edges.some(edge => edge.id === 'way/1#0'), false);
  const foot = gate({ barrier: 'cycle_barrier', bicycle: 'no' }).network;
  const walking = foot.edges.filter(edge => edge.modes.walk);
  assert.equal(walking[0].to, walking[1].from);
  const cycling = foot.edges.filter(edge => edge.modes.cycle);
  assert.equal(cycling.length, 2);
  assert.notEqual(cycling[0].to, cycling[1].from);
  assert.equal(gate({ barrier: 'bollard' }).network.edges.length, 1);
});

test('every highway way is accepted or excluded with a reason', () => {
  const { review } = compile([...line,
    way(1, [1, 2], { highway: 'residential', 'access:conditional': 'no @ (22:00-06:00)' }),
    way(2, [1, 2, 3, 1], { highway: 'pedestrian', area: 'yes' }), way(3, [1, 2], { highway: 'construction' }),
    way(4, [1, 2], { highway: 'motorway' }), way(5, [1, 77], { highway: 'path' }), way(6, [1, 2], { building: 'yes' }),
  ]);
  assert.deepEqual(review.excluded, { area: 1, unknownKind: 1, noAccess: 1, incomplete: 1 });
  assert.equal(review.ways, review.accepted + Object.values(review.excluded).reduce((a, b) => a + b));
  assert.deepEqual(review.conditional, ['way/1']);
});

test('invalid extracts and missing dates are refused', () => {
  const street = way(1, [1, 2], { highway: 'path' });
  assert.throws(() => compileOsmStreets({ elements: [...line, street] }, { id: 'x' }), /source date/);
  assert.throws(() => compileOsmStreets({ elements: [...line, street] }, { ...options, id: '' }), /network id/);
  assert.throws(() => compile([]), /elements/);
  assert.throws(() => compile(line), /no usable streets/);
  assert.throws(() => compile([...line, line[0], street]), /duplicate node/);
  assert.throws(() => compile([...line, street, street]), /duplicate way/);
  assert.throws(() => compile([{ type: 'node', id: 1, lon: 200, lat: 0 }, street]), /invalid node/);
});
