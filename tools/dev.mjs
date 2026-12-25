// Local, read-only browser view of the package's verified reference index.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';
import { previewRevisionHeaders } from 'agentic-os/dev-release';
import { createGatewayHandler, parseListenPort } from './gateway-http.mjs';

const { values } = parseArgs({ options: { port: { type: 'string' } } });
const explicit = values.port ?? process.env.PORT;
const port = parseListenPort(explicit ?? '4178');
const rootDir = fileURLToPath(new URL('..', import.meta.url));
const revisionHeaders = previewRevisionHeaders(rootDir);

// The loopback page lets the browser's annotation overlay insert a stylesheet.
const { handler } = await createGatewayHandler({
  dev: true,
  loopbackBind: true,
  designCatalogUrl: 'http://127.0.0.1:4180/',
  selectionTargetAttribute: SELECTION_TARGET_ATTRIBUTE,
  extraHeaders: revisionHeaders,
  revision: revisionHeaders['X-Agentic-Dev-Revision'] ?? null,
});

const server = createServer(handler);
const host = '127.0.0.1';
server.once('listening', () => console.log('Gateway references at http://' + host + ':' + server.address().port + '/'));
server.once('error', error => {
  if (error.code === 'EADDRINUSE' && explicit === undefined) server.listen(0, host);
  else throw error;
});
server.listen(port, host);
