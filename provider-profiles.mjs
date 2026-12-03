import { createResolver } from './resolver.mjs';
import manifests from './connectors/profiles.json' with {type: 'json'};

// Discovery takes facts the calling host can establish locally. It does not probe
// a port, import an adapter, inspect credentials or confer an invocation grant.
const resolver = createResolver(manifests.map(manifest => ({manifest, bindings: {}})));
export function discoverProviderProfiles(hostFacts = [], options) {
  return resolver.discover(hostFacts, options).map(({manifest, routes}) => ({manifest, routes}));
}

// Keep the network adapter outside offline discovery and the default resolver import.
export async function createHostedMcpGateway(bindings, options) {
  const hosted = await import('./connectors/hosted-mcp.mjs');
  return hosted.createHostedMcpGateway(bindings, options);
}
