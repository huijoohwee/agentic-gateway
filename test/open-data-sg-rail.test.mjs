import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  SG_RAIL_LINES, SG_RAIL_SNAPSHOT_META, SG_RAIL_STATIONS,
  findNearestSgRailStations, getSgRailNetworkSummary, getSgRailStation, searchSgRailStations,
} from 'agentic-gateway/connectors/open-data-sg-rail';
import chineseNames from '../tools/sg-rail-names-zh.json' with { type: 'json' };
import { OUTPUT, projectSgRail } from '../tools/project-sg-rail.mjs';

test('the bundled stations are the exact projection of the pinned Agentic Geo data', () => {
  assert.equal(readFileSync(OUTPUT, 'utf8'), projectSgRail());
  assert.equal(SG_RAIL_SNAPSHOT_META.snapshotDate, '2026-12-29');
});

test('every line and station is complete and immutable', () => {
  const codes = SG_RAIL_STATIONS.flatMap(station => station.codes);
  assert.equal(new Set(codes).size, codes.length);
  for (const { code } of SG_RAIL_LINES) assert.ok(searchSgRailStations({ line: code }).totalCount > 1, code);
  for (const station of SG_RAIL_STATIONS) {
    assert.ok(Object.isFrozen(station) && Object.isFrozen(station.codes) && Object.isFrozen(station.lines));
    assert.ok(station.name && station.planningArea && station.lines.length, station.id);
    assert.equal(station.id, station.codes[0]);
    assert.equal(station.interchange, station.lines.length > 1);
    assert.deepEqual(station.coordinates, [station.longitude, station.latitude]);
  }
  assert.equal(getSgRailNetworkSummary().stationCount, SG_RAIL_STATIONS.length);
});

test('stations missing from the former list are found by code and name', () => {
  for (const [code, name] of [['NS2', 'Bukit Batok'], ['EW12', 'Bugis'], ['PE1', 'Cove'], ['CC33', 'Marina Bay'], ['CC34', 'Bayfront'],
    ['TE30', 'Bedok South'], ['TE31', 'Sungei Bedok'], ['DT36', 'Xilin']]) {
    assert.equal(getSgRailStation(code).station.name, name);
    assert.equal(getSgRailStation(name.toUpperCase()).station.name, name);
  }
  assert.deepEqual(getSgRailStation('Sengkang').station.lines, ['NE', 'SK']);
  assert.throws(() => getSgRailStation('CE1'), { code: 'RAIL_STATION_NOT_FOUND' });
  assert.throws(() => searchSgRailStations({ line: 'CE' }), { code: 'RAIL_INVALID_LINE' });
});

test('Chinese names are kept where held and null elsewhere', () => {
  assert.equal(getSgRailStation('裕廊东').station.name, 'Jurong East');
  assert.equal(searchSgRailStations({ query: '裕廊' }).stations[0].name, 'Jurong East');
  assert.equal(SG_RAIL_STATIONS.filter(station => station.nameZh !== null).length, Object.keys(chineseNames).length);
  assert.equal(getSgRailStation('Bukit Batok').station.nameZh, null);
});

test('the nearest station uses the new coordinates', () => {
  const { nearest } = findNearestSgRailStations({ latitude: 1.3492, longitude: 103.7497, limit: 2 });
  assert.equal(nearest[0].station.name, 'Bukit Batok');
  assert.ok(nearest[0].distanceMeters < 50);
});
