// Stateless, read-only Cloud Run HTTP server for agentic-gateway.
import { createGatewayServer, resolveGatewayRevision, runGatewayServerCli } from './tools/gateway-http.mjs';

export { createGatewayServer, resolveGatewayRevision };

await runGatewayServerCli(import.meta.url);
