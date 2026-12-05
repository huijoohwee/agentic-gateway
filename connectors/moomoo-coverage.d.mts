export interface MoomooRouteSource {
  url: string;
  digest: string;
  tool?: string;
  http?: string;
}

export interface MoomooPublicRoute {
  transport: 'REST' | 'MCP' | 'Push';
  label: string;
  sources: MoomooRouteSource[];
}

export interface MoomooRelationEdge {
  readonly source: string;
  readonly target: string;
  readonly label?: string;
}

export interface MoomooRecordRelation {
  from(source: string): readonly MoomooRelationEdge[];
  to(target: string): readonly MoomooRelationEdge[];
}

export interface MoomooFieldInventoryRow {
  tool: string;
  section: 'Path' | 'Parameter' | 'Request body' | 'Response' | 'Pagination';
  label: string;
  key: string;
  type: string;
  requirement: 'Unspecified' | 'Required' | 'Optional';
  rules: string[];
  wrap?: string;
}

export function publicRoutes(catalog: Record<string, unknown>): MoomooPublicRoute[];

export function namingDictionaries(catalog: Record<string, unknown>): Array<{
  area: string;
  path: string;
  url: string;
  digest: string;
}>;

export function routeId(row: { transport: string; label: string }): string;

export function coverageRelations(
  catalog: Record<string, unknown>,
  routes?: readonly MoomooPublicRoute[],
): {
  references: MoomooRecordRelation;
  tools: MoomooRecordRelation;
  routesById: Map<string, MoomooPublicRoute>;
};

export function httpFieldInventory(
  register: Record<string, unknown>,
  catalog: Record<string, unknown>,
): MoomooFieldInventoryRow[];
