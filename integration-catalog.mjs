import manifest from './package.json' with { type: 'json' };
import profiles from './connectors/profiles.json' with { type: 'json' };
import plugin from './plugins/agentic-gateway/plugin.json' with { type: 'json' };

// Read-only projection of the Gateway's existing published contracts.
function freezeEntry(entry) {
  return Object.freeze({ ...entry, facets: Object.freeze(entry.facets) });
}

export function buildIntegrationCatalog(packageManifest, capabilityProfiles, pluginManifest) {
  const entries = capabilityProfiles.map(profile => {
    const facets = ['integrations'];
    if (profile.id.startsWith('commerce/')) facets.push('commerce');
    if (profile.id.includes('-mcp') || profile.features?.some(feature => feature.includes('mcp'))) facets.push('mcp');
    return freezeEntry({
      id: 'capability:' + profile.id,
      title: profile.id,
      description: profile.output,
      source: 'connectors/profiles.json',
      facets,
    });
  });
  for (const [specifier, target] of Object.entries(packageManifest.exports)) {
    if (!specifier.startsWith('./connectors/') && !specifier.startsWith('./mcp/')) continue;
    if (typeof target !== 'object' || !target.default?.endsWith('.mjs')) continue;
    const facets = ['integrations', specifier.startsWith('./mcp/') ? 'mcp' : 'api'];
    if (target.types?.endsWith('.d.mts')) facets.push('sdk');
    if (specifier.includes('commerce') || specifier.includes('stripe') || specifier.includes('hitpay')) facets.push('commerce');
    entries.push(freezeEntry({
      id: 'module:' + specifier,
      title: packageManifest.name + '/' + specifier.slice(2),
      description: target.types?.endsWith('.d.mts') ? 'ES module with TypeScript declarations' : 'ES module',
      source: 'package.json exports',
      facets,
    }));
  }
  entries.push(freezeEntry({
    id: 'plugin:' + pluginManifest.name,
    title: pluginManifest.displayName || pluginManifest.name,
    description: pluginManifest.description,
    source: 'plugins/agentic-gateway/plugin.json',
    facets: ['integrations', 'plugins'],
  }));
  const ids = new Set();
  for (const entry of entries) {
    if (ids.has(entry.id)) throw new Error('Duplicate integration catalog entry: ' + entry.id);
    ids.add(entry.id);
  }
  return Object.freeze(entries.sort((a, b) => a.id.localeCompare(b.id)));
}

export const GATEWAY_INTEGRATION_CATALOG = buildIntegrationCatalog(manifest, profiles, plugin);

export function selectIntegrationCatalog(facet, query = '') {
  const term = query.trim().toLowerCase();
  return GATEWAY_INTEGRATION_CATALOG.filter(entry =>
    entry.facets.includes(facet) && (!term || [entry.title, entry.description, entry.source, ...entry.facets]
      .some(value => value?.toLowerCase().includes(term))));
}
