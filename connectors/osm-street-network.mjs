// Compiles caller-supplied OpenStreetMap JSON (nodes and ways) into the street network that
// agentic-geo/routing reads. No network, archive or file access; the caller owns the extract and its rights.
export const OSM_STREET_LIMITS = Object.freeze({ elements: 1_000_000, edges: 200_000 });
export const OSM_STREET_ATTRIBUTION = '© OpenStreetMap contributors';
export const OSM_STREET_LICENCE = 'ODbL-1.0 https://opendatacommons.org/licenses/odbl/1-0/';

const SHARED = ['residential', 'living_street', 'service', 'unclassified', 'tertiary', 'tertiary_link', 'secondary',
  'secondary_link', 'primary', 'primary_link', 'track', 'path'];
const DEFAULTS = {
  walk: new Set([...SHARED, 'footway', 'pedestrian', 'steps', 'corridor']),
  cycle: new Set([...SHARED, 'cycleway']),
};
const KNOWN = new Set([...DEFAULTS.walk, ...DEFAULTS.cycle, 'trunk', 'trunk_link', 'motorway', 'motorway_link', 'bridleway']);
const ACCESS_KEY = { walk: 'foot', cycle: 'bicycle' };
const GRANTED = new Set(['yes', 'designated', 'permissive', 'official']);
// `dismount` means a cyclist must walk, so the cycle profile excludes it.
const REFUSED = new Set(['no', 'private', 'customers', 'delivery', 'permit', 'dismount', 'use_sidepath']);
const BLOCKERS = new Set(['wall', 'fence', 'hedge', 'debris', 'block_wall']);

function need(condition, reason) {
  if (!condition) throw new Error('OSM street network: ' + reason);
}
function text(value, label) {
  need(typeof value === 'string' && value.trim() && value.length <= 500, 'invalid ' + label);
  return value.trim();
}

/** Whether tags admit a mode: the specific key wins over the general one, then the default applies. */
function admits(tags, mode, fallback) {
  const specific = tags[ACCESS_KEY[mode]];
  if (GRANTED.has(specific)) return true;
  if (REFUSED.has(specific)) return false;
  const general = mode === 'cycle' && tags.vehicle !== undefined ? tags.vehicle : tags.access;
  return REFUSED.has(general) ? false : fallback;
}

function direction(tags, mode) {
  const specific = tags['oneway:' + ACCESS_KEY[mode]];
  const value = specific ?? (mode === 'cycle' ? tags.oneway ?? (tags.junction === 'roundabout' ? 'yes' : 'no') : 'no');
  if (value === '-1' || value === 'reverse') return 'backward';
  return ['yes', 'true', '1'].includes(value) ? 'forward' : 'both';
}

function wayModes(tags) {
  const kind = tags.highway, modes = {};
  for (const mode of Object.keys(DEFAULTS)) {
    if (admits(tags, mode, DEFAULTS[mode].has(kind))) modes[mode] = direction(tags, mode);
  }
  return modes;
}

const passable = (tags, mode) => admits(tags, mode, !BLOCKERS.has(tags.barrier));

export function compileOsmStreets(source, { id, sourceDate } = {}) {
  text(id, 'network id');
  need(/^\d{4}-\d{2}-\d{2}$/.test(sourceDate) && Number.isFinite(Date.parse(sourceDate)), 'invalid source date');
  const elements = source?.elements;
  need(Array.isArray(elements) && elements.length, 'expected OSM JSON elements');
  need(elements.length <= OSM_STREET_LIMITS.elements, 'element limit exceeded');
  const points = new Map(), ways = [], wayIds = new Set();
  for (const element of elements) {
    need(Number.isSafeInteger(element?.id), 'invalid element id');
    if (element.type === 'node') {
      const { lon, lat, tags = {} } = element;
      need(Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90, 'invalid node ' + element.id);
      need(!points.has(element.id), 'duplicate node ' + element.id);
      points.set(element.id, { at: [lon, lat], tags });
    } else if (element.type === 'way') {
      need(Array.isArray(element.nodes) && element.nodes.every(Number.isSafeInteger), 'invalid way ' + element.id);
      need(!wayIds.has(element.id), 'duplicate way ' + element.id);
      wayIds.add(element.id);
      if (typeof element.tags?.highway === 'string') ways.push(element);
    }
  }
  ways.sort((a, b) => a.id - b.id);

  const excluded = { area: 0, unknownKind: 0, noAccess: 0, incomplete: 0 }, conditional = [];
  const accepted = [], uses = new Map();
  for (const way of ways) {
    const { tags } = way;
    const refs = way.nodes.filter((ref, index) => ref !== way.nodes[index - 1]);
    const modes = wayModes(tags);
    if (tags.area === 'yes') excluded.area += 1;
    else if (!KNOWN.has(tags.highway)) excluded.unknownKind += 1;
    else if (!Object.keys(modes).length) excluded.noAccess += 1;
    // A clipped extract can omit nodes. Bridging the gap would invent a street.
    else if (refs.length < 2 || refs.some(ref => !points.has(ref))) excluded.incomplete += 1;
    else {
      if (Object.keys(tags).some(key => key.endsWith(':conditional'))) conditional.push('way/' + way.id);
      accepted.push({ way, refs, modes });
      for (const ref of refs) uses.set(ref, (uses.get(ref) ?? 0) + 1);
    }
  }

  const nodes = [], shared = new Map(), edges = [];
  let barriers = 0;
  const addNode = ref => nodes.push(points.get(ref).at) - 1;
  const sharedNode = ref => {
    if (!shared.has(ref)) shared.set(ref, addNode(ref));
    return shared.get(ref);
  };
  const barred = new Map();
  const barrierModes = ref => {
    if (!barred.has(ref)) {
      const { tags } = points.get(ref);
      const closed = tags.barrier === undefined ? [] : Object.keys(DEFAULTS).filter(mode => !passable(tags, mode));
      barred.set(ref, closed);
      if (closed.length) barriers += 1;
    }
    return barred.get(ref);
  };
  for (const { way, refs, modes } of accepted) {
    let begin = 0, part = 0;
    for (let index = 1; index < refs.length; index += 1) {
      if (index < refs.length - 1 && uses.get(refs[index]) < 2 && !barrierModes(refs[index]).length) continue;
      const ends = [refs[begin], refs[index]];
      const closed = new Set(ends.flatMap(barrierModes));
      const add = (suffix, admitted, node) => {
        const open = Object.fromEntries(Object.entries(modes).filter(([mode]) => admitted(mode)));
        if (!Object.keys(open).length) return;
        edges.push({
          id: 'way/' + way.id + '#' + part + suffix, from: node(ends[0]), to: node(ends[1]), kind: way.tags.highway,
          name: typeof way.tags.name === 'string' ? way.tags.name.slice(0, 500) : '',
          modes: open, via: refs.slice(begin + 1, index).map(ref => points.get(ref).at),
        });
      };
      add('', mode => !closed.has(mode), sharedNode);
      // For a mode the barrier refuses, each side ends in its own node: places stay reachable, the barrier is not crossed.
      for (const mode of closed) add('!' + mode, item => item === mode,
        ref => barrierModes(ref).includes(mode) ? addNode(ref) : sharedNode(ref));
      need(edges.length <= OSM_STREET_LIMITS.edges, 'edge limit exceeded');
      part += 1;
      begin = index;
    }
  }
  need(edges.length, 'no usable streets');
  return {
    network: {
      schema: 'agentic-geo/routing-network/v1', id, attribution: OSM_STREET_ATTRIBUTION, licence: OSM_STREET_LICENCE,
      sourceDate, nodes, edges,
    },
    review: { ways: ways.length, accepted: accepted.length, excluded, closedBarriers: barriers, conditional },
  };
}
