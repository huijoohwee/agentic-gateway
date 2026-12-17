// Backend abstraction for the Alibaba Cloud Core capability (design D1/D3,
// docs/mcp-core-backend-design-alibaba-cloud-core.md). The shared MCP registry
// and tier gating are unchanged; each route selects exactly one execution
// backend. `host-cli` is the proven ADR-2 bridge; `mcp-core` bridges the
// plugin's bundled remote MCP Core server behind the same fail-closed gate.

export const ALIBABA_CLOUD_CORE_BACKENDS = Object.freeze({
  HOST_CLI: 'host-cli',
  MCP_CORE: 'mcp-core',
});

const HOST_CLI_PREFIX = 'gateway.alibaba_cloud_core.';
const MCP_CORE_PREFIX = 'gateway.alibaba_cloud_core_mcp.';

// Select the execution backend for a shared-registry tool name. Returns null
// for any tool outside the Alibaba Cloud Core capability so the registry stays
// provider-neutral and one owning component per capability is preserved.
export function selectAlibabaCloudCoreBackend(tool) {
  if (typeof tool !== 'string') return null;
  if (tool.startsWith(MCP_CORE_PREFIX)) return ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE;
  if (tool.startsWith(HOST_CLI_PREFIX)) return ALIBABA_CLOUD_CORE_BACKENDS.HOST_CLI;
  return null;
}

export function describeAlibabaCloudCoreBackends() {
  return Object.freeze({
    provider: 'alibaba-cloud-core',
    backends: Object.freeze([
      Object.freeze({
        id: ALIBABA_CLOUD_CORE_BACKENDS.HOST_CLI,
        transport: 'host aliyun CLI via injectable execFile (ADR-2)',
        credentialBoundary: 'operator-host CLI profile store; the bridge passes argv only',
        offlineTier1: true,
      }),
      Object.freeze({
        id: ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE,
        transport: 'plugin-bundled remote MCP Core server via injectable MCP transport (ADR-4)',
        credentialBoundary: 'remote, server-side; operator-configured connection out-of-band; the adapter passes tool payloads only',
        offlineTier1: false,
      }),
    ]),
    registryContract: 'shared MCP registry + Tier 1/Tier 2 gating unchanged',
  });
}