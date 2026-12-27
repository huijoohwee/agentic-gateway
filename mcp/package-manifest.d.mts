export const MCP_PACKAGE_NAME: 'io.github.huijoohwee/agentic-gateway';
export const MCP_BIN_NAME: 'agentic-gateway-mcp';
export const MCP_BIN_PATH: './bin/agentic-gateway-mcp.mjs';
export const MCP_NODE_ENGINE: '>=22.23.0';
export const MCP_HOMEPAGE: 'https://github.com/huijoohwee/agentic-gateway#readme';
export const MCP_BUGS_URL: 'https://github.com/huijoohwee/agentic-gateway/issues';
export const MCP_KEYWORDS: readonly string[];
export const MCP_SUITE_FILES: readonly [
  'test/mcp-server.test.mjs',
  'test/mcp-stdio.test.mjs',
  'test/mcp-http.test.mjs',
  'test/mcp-security.test.mjs',
  'test/mcp-pack.test.mjs',
  'test/open-data-primitives.test.mjs',
  'test/open-data-tools.test.mjs',
];
export const MCP_SUBPATH_EXPORTS: Readonly<
  Record<string, string | Readonly<{ types: string; default: string }>>
>;
export const MCP_PACKAGE_FILES: readonly string[];

export interface UpgradedGatewayPackageManifest {
  name: string;
  version: string;
  private?: undefined;
  type: 'module';
  description?: string;
  mcpName: 'io.github.huijoohwee/agentic-gateway';
  bin: Record<string, string> & { 'agentic-gateway-mcp': './bin/agentic-gateway-mcp.mjs' };
  exports: Record<string, string | { types: string; default: string; [key: string]: unknown }>;
  files: string[];
  scripts: Record<string, string> & { test: string };
  engines: Record<string, string> & { node: '>=22.23.0' };
  keywords: string[];
  homepage: string;
  bugs: { url: string; [key: string]: unknown };
  [key: string]: unknown;
}

export function applyGatewayMcpPackageManifest(
  pkg: Record<string, unknown>,
): UpgradedGatewayPackageManifest;
