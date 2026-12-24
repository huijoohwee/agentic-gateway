export type OsmElement =
  | { type: 'node', id: number, lon: number, lat: number, tags?: Record<string, string> }
  | { type: 'way', id: number, nodes: number[], tags?: Record<string, string> }
  | { type: 'relation', id: number }
export type StreetDirection = 'both' | 'forward' | 'backward'
export const OSM_STREET_LIMITS: Readonly<{ elements: number, edges: number }>
export const OSM_STREET_ATTRIBUTION: string
export const OSM_STREET_LICENCE: string
export function compileOsmStreets(source: { elements: OsmElement[] }, options: {
  id: string
  /** Date of the OSM extract as YYYY-MM-DD. */
  sourceDate: string
}): {
  network: {
    schema: 'agentic-geo/routing-network/v1', id: string, attribution: string, licence: string, sourceDate: string
    nodes: [number, number][]
    edges: { id: string, from: number, to: number, kind: string, name: string,
      modes: { walk?: StreetDirection, cycle?: StreetDirection }, via: [number, number][] }[]
  }
  /** Every highway way is accepted or counted under one exclusion reason. */
  review: {
    ways: number, accepted: number
    excluded: { area: number, unknownKind: number, noAccess: number, incomplete: number }
    closedBarriers: number
    /** Accepted ways with time or condition rules that this compiler does not evaluate. */
    conditional: string[]
  }
}
