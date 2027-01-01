import type { CapabilityManifest, DiscoveredRouteAvailability } from './resolver.mjs';
import type { HostedMcpBinding, HostedMcpGateway, HostedMcpOptions } from './connectors/hosted-mcp.mjs';

export const cloudflareReadTools: readonly string[];

export interface ProviderProfileDiscovery {
  manifest: Readonly<CapabilityManifest>;
  routes?: DiscoveredRouteAvailability[];
}

export function discoverProviderProfiles(
  hostFacts?: Iterable<string>,
  options?: { route?: string },
): ProviderProfileDiscovery[];

export function createHostedMcpGateway(
  bindings: readonly HostedMcpBinding[],
  options?: HostedMcpOptions,
): Promise<HostedMcpGateway>;
