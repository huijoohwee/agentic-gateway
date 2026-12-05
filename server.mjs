// Stateless, read-only Cloud Run HTTP server for agentic-gateway.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { previewRevisionHeaders } from 'agentic-os/dev-release';
import { createGatewayHandler, parseListenPort } from './tools/gateway-http.mjs';

const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));
const DRAIN_TIMEOUT_MS = 9_000;

export function resolveGatewayRevision(env = process.env, cwd = ROOT_DIR) {
  const fromEnv = env?.AGENTIC_GATEWAY_REVISION?.trim() || env?.K_REVISION?.trim();
  if (fromEnv) return fromEnv;
  try {
    return previewRevisionHeaders(cwd)['X-Agentic-Dev-Revision'] ?? null;
  } catch {
    return null;
  }
}

function parseBindHost(host) {
  if (typeof host !== 'string' || !host.trim() || /[\s\x00-\x1f\x7f/\\]/.test(host)) {
    throw new TypeError('Expected a valid bind host');
  }
  return host;
}

function formatOrigin(host, port) {
  const bracketed = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return `http://${bracketed}:${port}`;
}

export async function createGatewayServer(options = {}) {
  const env = options.env ?? process.env;
  const host = parseBindHost(options.host ?? env.HOST ?? '0.0.0.0');
  const port = parseListenPort(options.port ?? env.PORT ?? '8080');
  const revision = options.revision !== undefined ? options.revision : resolveGatewayRevision(env);
  const drainTimeoutMs = options.drainTimeoutMs ?? DRAIN_TIMEOUT_MS;

  let draining = false;
  let closePromise = null;
  const isDraining = () => draining || Boolean(options.isDraining?.());

  const { handler, checks, service, version } = await createGatewayHandler({
    dev: false,
    designCatalogUrl: options.designCatalogUrl,
    revision,
    isDraining,
  });

  const server = createServer(handler);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  await new Promise((resolveListen, rejectListen) => {
    const onError = error => {
      server.removeListener('listening', onListening);
      rejectListen(error);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolveListen();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });

  const address = server.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;
  const origin = formatOrigin(host, boundPort);

  function markDraining() {
    draining = true;
  }

  function close() {
    draining = true;
    if (closePromise) return closePromise;
    closePromise = new Promise(resolveClose => {
      const forceTimer = setTimeout(() => {
        server.closeAllConnections?.();
        resolveClose();
      }, drainTimeoutMs);
      forceTimer.unref();
      server.close(() => {
        clearTimeout(forceTimer);
        resolveClose();
      });
      server.closeIdleConnections?.();
    });
    return closePromise;
  }

  return Object.freeze({
    server,
    host,
    port: boundPort,
    origin,
    url: origin,
    service,
    version,
    revision,
    checks,
    isDraining,
    markDraining,
    close,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({
    options: {
      host: { type: 'string' },
      port: { type: 'string' },
    },
  });

  const gateway = await createGatewayServer({
    host: values.host,
    port: values.port,
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    gateway.markDraining();
    void gateway.close().then(() => {
      process.removeListener('SIGTERM', shutdown);
      process.removeListener('SIGINT', shutdown);
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  if (gateway.server.listening) {
    console.log(`Gateway server listening at ${gateway.url}/`);
  } else {
    await once(gateway.server, 'listening');
    console.log(`Gateway server listening at ${gateway.url}/`);
  }
}
