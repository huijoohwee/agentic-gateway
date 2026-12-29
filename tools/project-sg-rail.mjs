// Projects Agentic Geo's Singapore rail stations into the offline lookup. Run with --write after moving the agentic-geo pin.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSgPlanningAreaIndex } from 'agentic-geo/boundaries';
import { readTransitStops } from 'agentic-geo/transit-stops';
import { SG_RAIL_LINES } from '../connectors/open-data-sg-rail.mjs';
import chineseNames from './sg-rail-names-zh.json' with { type: 'json' };

export const OUTPUT = new URL('../connectors/open-data-sg-rail-stations.json', import.meta.url);
// Geo keeps each LRT loop as its own route. The lookup names the whole LRT system.
const LOOPS = { SE: 'SK', SW: 'SK', PE: 'PG', PW: 'PG' };

export function projectSgRail(bytes = readFileSync(new URL(import.meta.resolve('agentic-geo/data/sg/rail.geojson')))) {
  const { stops, routes, credit } = readTransitStops(JSON.parse(bytes));
  const areas = createSgPlanningAreaIndex(), names = new Map(Object.entries(chineseNames));
  const serving = new Map(stops.map(stop => [stop.id, new Set()]));
  for (const route of routes) for (const id of route.stops) serving.get(id).add(LOOPS[route.id] ?? route.id);
  const stations = stops.map(({ id, codes, name, coords: [longitude, latitude] }) => {
    const lines = SG_RAIL_LINES.map(line => line.code).filter(code => serving.get(id).has(code));
    const area = areas.lookupPoint([longitude, latitude]);
    if (!area || lines.length !== serving.get(id).size) throw new Error(`Unplaced station or unknown line: ${name}`);
    const nameZh = names.get(name) ?? null;
    names.delete(name);
    return { codes, name, nameZh, planningArea: area.name, lines, latitude, longitude };
  });
  if (names.size) throw new Error(`Chinese names without a station: ${[...names.keys()].join(', ')}`);
  const head = { schema: 'gateway/sg-rail-stations/v1',
    source: { owner: 'agentic-geo', path: 'data/sg/rail/stations.geojson', sha256: createHash('sha256').update(bytes).digest('hex') }, credit };
  return `${JSON.stringify(head).slice(0, -1)},"stations":[\n${stations.map(station => JSON.stringify(station)).join(',\n')}\n]}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = projectSgRail();
  if (process.argv.includes('--write')) writeFileSync(OUTPUT, text);
  else if (readFileSync(OUTPUT, 'utf8') !== text) throw new Error('Rail stations are out of date. Run node tools/project-sg-rail.mjs --write');
  console.log(`${JSON.parse(text).stations.length} stations`);
}
