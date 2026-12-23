export type IntegrationFacet = 'integrations' | 'commerce' | 'mcp' | 'api' | 'sdk' | 'plugins';
export interface IntegrationCatalogEntry {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly source: string;
  readonly facets: readonly IntegrationFacet[];
}
export declare function buildIntegrationCatalog(
  packageManifest: { name: string; exports: Record<string, string | { default?: string; types?: string }> },
  capabilityProfiles: readonly { id: string; output?: string; features?: readonly string[] }[],
  pluginManifest: { name: string; displayName?: string; description?: string },
): readonly IntegrationCatalogEntry[];
export declare const GATEWAY_INTEGRATION_CATALOG: readonly IntegrationCatalogEntry[];
export declare function selectIntegrationCatalog(facet: IntegrationFacet, query?: string): readonly IntegrationCatalogEntry[];
