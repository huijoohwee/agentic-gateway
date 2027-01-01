// Shared read-only HTTP router, stateless /mcp endpoint, verified surface loader, and CSP helpers.
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';
import { contentSecurityPolicyHeaderName, validateContentSecurityPolicy } from 'agentic-os/content-security-policy';
import { previewRevisionHeaders } from 'agentic-os/dev-release';
import { serializeWebAppManifest } from '../connectors/web-app-manifest.mjs';
import {
  receiveWhatsAppWebhook,
  verifyWhatsAppWebhookChallenge,
  WHATSAPP_WEBHOOK_ENV,
  WHATSAPP_WEBHOOK_MAX_BYTES,
  WHATSAPP_WEBHOOK_PATH,
} from '../connectors/whatsapp-webhook.mjs';
import { openPresetCatalog } from '../presets.mjs';
import { discoverProviderProfiles } from '../provider-profiles.mjs';
import { openReferenceIndex } from '../references.mjs';
import {
  MAX_PROFILE_FACTS,
  MAX_URL_LENGTH,
  parseGatewayRequestUrl,
  parseProfilesQuery,
  renderReferenceBrowserHtml,
} from './gateway-reference-page.mjs';
import { readBrowseProjection } from './reference-catalog.mjs';

export { MAX_PROFILE_FACTS, MAX_URL_LENGTH, parseGatewayRequestUrl, renderReferenceBrowserHtml };
export const MAX_ASSET_BYTES = 500_000;

const CSP_ENFORCE_HEADER = contentSecurityPolicyHeaderName('enforce');
const CSP_REPORT_ONLY_HEADER = contentSecurityPolicyHeaderName('report-only');

export const RESOURCE_CSP = validateContentSecurityPolicy("default-src 'none'; frame-ancestors 'none'");
export const WORKER_CSP = validateContentSecurityPolicy("default-src 'none'; connect-src 'self'; frame-ancestors 'none'");
export const DOCUMENT_CSP = validateContentSecurityPolicy(
  RESOURCE_CSP + "; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; img-src 'self'",
);
export const DEV_DOCUMENT_CSP = validateContentSecurityPolicy(
  DOCUMENT_CSP + "; style-src-elem 'self' 'unsafe-inline'",
);

export const BASE_SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-store',
});

const PRESET_ID_PATTERN = /^[a-z0-9-]+$/;
const PRESET_BODY_ROUTE = /^\/presets\/bodies\/([a-f0-9]{64})\.txt$/;
const PRESET_ITEM_ROUTE = /^\/presets\/([a-z0-9-]+)$/;
// An oversized body is read and discarded up to this size, so that the sender can still read the answer.
const MAX_DISCARDED_BYTES = 16 * 1024 * 1024;
const REFUSED_CHALLENGE = new Set([
  'WHATSAPP_VERIFY_TOKEN_MISMATCH', 'WHATSAPP_INVALID_VERIFY_TOKEN', 'WHATSAPP_INVALID_WEBHOOK',
  'WHATSAPP_INVALID_CHALLENGE_MODE', 'WHATSAPP_INVALID_CHALLENGE',
]);

// One JSON line per failure. Arguments, tokens, addresses and error text stay out of logs.
export function logFailure(event, fields = {}) {
  console.error(JSON.stringify({ event, ...fields }));
}

export function parseListenPort(value) {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value > 65535) {
      throw new RangeError('Expected a port from 0 to 65535');
    }
    return value;
  }
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,4})$/.test(value) || Number(value) > 65535) {
    throw new RangeError('Expected a port from 0 to 65535');
  }
  return Number(value);
}

export function buildSecurityHeaders(contentType, { html = false, worker = false, dev = false, draining = false, extraHeaders } = {}) {
  const cspHeaders = html
    ? dev
      ? { [CSP_ENFORCE_HEADER]: DEV_DOCUMENT_CSP, [CSP_REPORT_ONLY_HEADER]: DOCUMENT_CSP }
      : { [CSP_ENFORCE_HEADER]: DOCUMENT_CSP }
    : { [CSP_ENFORCE_HEADER]: worker ? WORKER_CSP : RESOURCE_CSP };
  return {
    ...BASE_SECURITY_HEADERS,
    ...cspHeaders,
    'Content-Type': contentType + '; charset=utf-8',
    ...(draining && { Connection: 'close' }),
    ...extraHeaders,
  };
}

async function readBoundedBytes(fileUrl, label, assetReader) {
  const content = assetReader ? await assetReader(label) : await readFile(fileUrl);
  if (content.byteLength >= MAX_ASSET_BYTES) {
    throw new RangeError('Gateway asset exceeds the byte budget: ' + label);
  }
  return content;
}

export async function createGatewayHandler({
  dev = false,
  designCatalogUrl,
  selectionTargetAttribute = SELECTION_TARGET_ATTRIBUTE,
  extraHeaders,
  revision = null,
  isDraining = () => false,
  startedAt = Date.now(),
  mcpOptions = {},
  assetReader = null,
  messageChannel = null,
  anonymousLoopback = false,
} = {}) {
  const env = mcpOptions?.env ?? process.env;
  const readRef = name => readBoundedBytes(new URL('../references/' + name, import.meta.url), '/references/' + name, assetReader);
  const [
    pkgBytes,
    refIndexBytes,
    refPinBytes,
    refBrowseBytes,
    presetIndexBytes,
    presetPinBytes,
  ] = await Promise.all([
    readBoundedBytes(new URL('../package.json', import.meta.url), 'package.json', assetReader),
    readRef('index.json'),
    readRef('pin.json'),
    readRef('browse.json'),
    readBoundedBytes(new URL('../catalog/index.json', import.meta.url), '/presets/index.json', assetReader),
    readBoundedBytes(new URL('../catalog/pin.json', import.meta.url), '/presets/pin.json', assetReader),
  ]);

  const pkg = JSON.parse(pkgBytes.toString('utf8'));
  const serviceName = typeof pkg.name === 'string' && pkg.name ? pkg.name : 'agentic-gateway';
  const version = typeof pkg.version === 'string' && pkg.version ? pkg.version : '0.0.0';

  const referencePin = JSON.parse(refPinBytes.toString('utf8'));
  const referenceIndex = await openReferenceIndex(refIndexBytes.toString('utf8'), referencePin);
  const referenceEntries = referenceIndex.list();
  readBrowseProjection(refBrowseBytes, referencePin);

  const presetIndexText = presetIndexBytes.toString('utf8');
  const presetPin = JSON.parse(presetPinBytes.toString('utf8'));
  const presetCatalog = await openPresetCatalog(presetIndexText, presetPin);
  const presetEntries = presetCatalog.list();
  const parsedPresetIndex = JSON.parse(presetIndexText);
  const presetSummaryBytes = Buffer.from(
    JSON.stringify({ schema: 'gateway/preset-index/v1', source: parsedPresetIndex.source, presets: presetEntries }),
    'utf8',
  );
  const presetIdByDigest = new Map(presetEntries.map(entry => [entry.bodyDigest, entry.id]));
  const defaultProfiles = discoverProviderProfiles([]);
  const htmlBytes = Buffer.from(renderReferenceBrowserHtml(referenceEntries, { designCatalogUrl, selectionTargetAttribute }), 'utf8');
  if (htmlBytes.byteLength >= MAX_ASSET_BYTES) throw new RangeError('Gateway asset exceeds the byte budget: /');

  const [{ createGatewayMcpHttpHandler, MCP_HTTP_PATH }, { createGatewayMcpServer }] = await Promise.all([
    import('../mcp/http.mjs'),
    import('../mcp/server.mjs'),
  ]);
  const mcpServer = createGatewayMcpServer(messageChannel ? { ...mcpOptions, messageChannel } : mcpOptions);
  const mcpHandler = createGatewayMcpHttpHandler(mcpServer, {
    logFailure,
    ...mcpOptions,
    extraHeaders,
    anonymousLoopback,
  });

  const baseCss = assetReader ? '/shared/base.css' : new URL(import.meta.resolve('@agentic-base/views-react/browser.css'));
  let pwa = null;
  try { pwa = await import('./pwa-surface.mjs'); } catch { /* Optional in minimal container stage */ }
  const manifestText = pwa ? pwa.buildGatewayWebManifest() : serializeWebAppManifest({
    id: '/', name: 'Gateway References', short_name: 'Gateway', start_url: '/', scope: '/',
    display: 'standalone', display_override: ['window-controls-overlay', 'standalone'],
    background_color: '#0f172a', theme_color: '#0f172a',
    icons: [
      { src: '/icons/icon-any.svg', sizes: '192x192 512x512', type: 'image/svg+xml', purpose: 'any' },
      { src: '/icons/icon-maskable.svg', sizes: '192x192 512x512', type: 'image/svg+xml', purpose: 'maskable' },
    ],
  }, { baseUrl: 'http://127.0.0.1:4178/manifest.webmanifest' });
  const { anySvg, maskableSvg } = pwa ? pwa.buildGatewayAppIcons() : {
    anySvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="512" height="512"><rect x="6" y="6" width="52" height="52" rx="14" fill="#0f172a"/><circle cx="32" cy="32" r="7" fill="#f8fafc"/></svg>\n',
    maskableSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="512" height="512"><rect width="64" height="64" fill="#0f172a"/><circle cx="32" cy="32" r="6" fill="#f8fafc"/></svg>\n',
  };
  const swText = pwa ? pwa.buildGatewayServiceWorker({ referencePin })
    : `self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));\n`;
  const relUrl = rel => new URL(rel, import.meta.url);
  const assetSpecs = [
    ['/reference-view.css', 'text/css', relUrl('./reference-view.css')],
    ['/reference-view.mjs', 'text/javascript', relUrl('./reference-view.mjs')],
    ['/resolver.mjs', 'text/javascript', relUrl('../resolver.mjs')],
    ['/vendor/agentic-base/record-links.mjs', 'text/javascript', relUrl('../vendor/agentic-base/record-links.mjs')],
    ['/transfer/browser-files.mjs', 'text/javascript', relUrl('../transfer/browser-files.mjs')],
    ['/transfer/record-export.mjs', 'text/javascript', relUrl('../transfer/record-export.mjs')],
    ['/connectors/web-app-manifest.mjs', 'text/javascript', relUrl('../connectors/web-app-manifest.mjs')],
    ['/connectors/web-app-capabilities.mjs', 'text/javascript', relUrl('../connectors/web-app-capabilities.mjs')],
    ['/shared/base.css', 'text/css', baseCss],
    ['/shared/base.js', 'text/javascript', assetReader ? '/shared/base.js' : new URL('./browser-data-view.js', baseCss)],
    ['/shared/annotation-targets.js', 'text/javascript', assetReader ? '/shared/annotation-targets.js' : new URL(import.meta.resolve('agentic-design-system/annotation-targets'))],
  ];

  const staticRoutes = new Map([
    ['/', { contentType: 'text/html', body: htmlBytes, html: true, allowQuery: true }],
    ['/manifest.webmanifest', { contentType: 'application/manifest+json', body: Buffer.from(manifestText, 'utf8'), html: false, allowQuery: false }],
    ['/sw.js', { contentType: 'text/javascript', body: Buffer.from(swText, 'utf8'), html: false, worker: true, allowQuery: true }],
    ['/icons/icon-any.svg', { contentType: 'image/svg+xml', body: Buffer.from(anySvg, 'utf8'), html: false, allowQuery: true }],
    ['/icons/icon-maskable.svg', { contentType: 'image/svg+xml', body: Buffer.from(maskableSvg, 'utf8'), html: false, allowQuery: true }],
    ['/references/index.json', { contentType: 'application/json', body: refIndexBytes, html: false, allowQuery: false }],
    ['/references/pin.json', { contentType: 'application/json', body: refPinBytes, html: false, allowQuery: false }],
    ['/references/browse.json', { contentType: 'application/json', body: refBrowseBytes, html: false, allowQuery: false }],
    ['/presets', { contentType: 'application/json', body: presetSummaryBytes, html: false, allowQuery: false }],
    ['/presets/index.json', { contentType: 'application/json', body: presetIndexBytes, html: false, allowQuery: false }],
    ['/presets/pin.json', { contentType: 'application/json', body: presetPinBytes, html: false, allowQuery: false }],
  ]);

  for (const [routePath, contentType, fileUrl] of assetSpecs) {
    const body = await readBoundedBytes(fileUrl, routePath, assetReader);
    staticRoutes.set(routePath, { contentType, body, html: false, allowQuery: true });
  }

  const readPresetBody = async digest => {
    const bytes = await readBoundedBytes(
      new URL('../catalog/bodies/' + digest + '.txt', import.meta.url),
      '/presets/bodies/' + digest + '.txt',
      assetReader,
    );
    return bytes.toString('utf8');
  };

  const checksSummary = Object.freeze({
    references: Object.freeze({ ok: true, count: referenceEntries.length, indexDigest: referencePin.indexDigest }),
    presets: Object.freeze({ ok: true, count: presetEntries.length, indexDigest: presetPin.indexDigest }),
    profiles: Object.freeze({ ok: true, count: defaultProfiles.length }),
  });

  function send(request, response, status, contentType, payload, { html = false, worker = false, headers } = {}) {
    const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
    const responseHeaders = buildSecurityHeaders(contentType, {
      html,
      worker,
      dev,
      draining: Boolean(isDraining()),
      extraHeaders: { ...extraHeaders, ...headers, 'Content-Length': String(body.byteLength) },
    });
    response.writeHead(status, responseHeaders);
    response.end(request.method === 'HEAD' ? undefined : body);
  }

  function sendError(request, response, status, error, headers) {
    send(request, response, status, 'application/json', JSON.stringify({ error }), { headers });
  }

  function queryValue(query, key) {
    let found = null;
    for (const [entryKey, entryValue] of query) {
      if (entryKey !== key) continue;
      if (found !== null) return null;
      found = entryValue;
    }
    return found;
  }

  /** Read the whole body, or resolve to null when it is over the limit. */
  function readRequestBody(request, maxBytes) {
    return new Promise((resolveBody, rejectBody) => {
      const chunks = [];
      let total = 0;
      request.on('data', chunk => {
        total += chunk.byteLength;
        if (total <= maxBytes) chunks.push(chunk);
        else chunks.length = 0;
        if (total > MAX_DISCARDED_BYTES) resolveBody(null);
      });
      request.once('end', () => resolveBody(total > maxBytes ? null : Buffer.concat(chunks, total)));
      request.once('error', rejectBody);
      request.once('aborted', () => rejectBody(Object.assign(new Error('request_aborted'), { code: 'request_aborted' })));
    });
  }

  async function handler(request, response) {
    try {
      const parsed = parseGatewayRequestUrl(request.url);
      if (!parsed.ok) {
        return sendError(request, response, parsed.status, parsed.error);
      }

      const { pathname, query } = parsed;

      if (pathname === MCP_HTTP_PATH) {
        if (query.length > 0) return sendError(request, response, 400, 'invalid_query');
        await mcpHandler(request, response);
        return;
      }

      if (pathname === WHATSAPP_WEBHOOK_PATH) {
        const verifyToken = env?.[WHATSAPP_WEBHOOK_ENV.verifyToken];
        if (typeof verifyToken !== 'string' || !verifyToken.trim()) {
          return sendError(request, response, 404, 'not_found');
        }
        if (request.method === 'GET') {
          try {
            const challenge = verifyWhatsAppWebhookChallenge({
              mode: queryValue(query, 'hub.mode'),
              verifyToken: queryValue(query, 'hub.verify_token'),
              challenge: queryValue(query, 'hub.challenge'),
            }, { expectedVerifyToken: verifyToken });
            return send(request, response, 200, 'text/plain', challenge);
          } catch (error) {
            if (!REFUSED_CHALLENGE.has(error?.code)) throw error;
            return sendError(request, response, 403, 'verification_refused');
          }
        }
        if (request.method !== 'POST') {
          return sendError(request, response, 405, 'method_not_allowed', { Allow: 'GET, POST' });
        }
        if (query.length > 0) return sendError(request, response, 400, 'invalid_query');
        const signature = request.headers['x-hub-signature-256'];
        const appSecret = env?.[WHATSAPP_WEBHOOK_ENV.appSecret];
        const body = await readRequestBody(request, WHATSAPP_WEBHOOK_MAX_BYTES);
        if (!body) return sendError(request, response, 413, 'request_too_large', { Connection: 'close' });
        const answer = await receiveWhatsAppWebhook({
          body,
          signature: Array.isArray(signature) ? signature[0] : signature,
          appSecret,
          channel: messageChannel,
        });
        send(request, response, answer.status, 'application/json', JSON.stringify(answer.body));
        // The turns are stored, so the provider has its answer before the product handler starts.
        if (answer.stored) drainMessages(messageChannel);
        return;
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return sendError(request, response, 405, 'method_not_allowed', { Allow: 'GET, HEAD' });
      }

      const staticRoute = staticRoutes.get(pathname);
      if (staticRoute) {
        if (!staticRoute.allowQuery && query.length > 0) {
          return sendError(request, response, 400, 'invalid_query');
        }
        return send(request, response, 200, staticRoute.contentType, staticRoute.body, {
          html: staticRoute.html,
          worker: Boolean(staticRoute.worker),
        });
      }

      if (pathname === '/healthz') {
        if (query.length > 0) return sendError(request, response, 400, 'invalid_query');
        const uptimeSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
        return send(
          request,
          response,
          200,
          'application/json',
          JSON.stringify({ status: 'ok', service: serviceName, version, revision, uptimeSeconds }),
        );
      }

      if (pathname === '/readyz') {
        if (query.length > 0) return sendError(request, response, 400, 'invalid_query');
        const draining = Boolean(isDraining());
        return send(
          request,
          response,
          draining ? 503 : 200,
          'application/json',
          JSON.stringify({ status: draining ? 'draining' : 'ready', draining, checks: checksSummary }),
        );
      }

      if (pathname === '/profiles') {
        const parsedQuery = parseProfilesQuery(query);
        if (!parsedQuery.ok) return sendError(request, response, 400, 'invalid_query');
        const profiles = discoverProviderProfiles(
          parsedQuery.facts,
          parsedQuery.route !== undefined ? { route: parsedQuery.route } : undefined,
        );
        return send(request, response, 200, 'application/json', JSON.stringify({ profiles }));
      }

      const bodyMatch = PRESET_BODY_ROUTE.exec(pathname);
      if (bodyMatch) {
        if (query.length > 0) return sendError(request, response, 400, 'invalid_query');
        const presetId = presetIdByDigest.get(bodyMatch[1]);
        if (!presetId) return sendError(request, response, 404, 'unknown_preset');
        const { prompt } = await presetCatalog.select(presetId, readPresetBody);
        return send(request, response, 200, 'text/plain', prompt);
      }

      const itemMatch = PRESET_ITEM_ROUTE.exec(pathname);
      if (itemMatch && PRESET_ID_PATTERN.test(itemMatch[1])) {
        if (query.length > 0) return sendError(request, response, 400, 'invalid_query');
        try {
          const selected = await presetCatalog.select(itemMatch[1], readPresetBody);
          return send(request, response, 200, 'application/json', JSON.stringify(selected));
        } catch (error) {
          if (error?.code === 'unknown_preset') return sendError(request, response, 404, 'unknown_preset');
          throw error;
        }
      }

      return sendError(request, response, 404, 'not_found');
    } catch (error) {
      logFailure('gateway_http_error', { code: typeof error?.code === 'string' ? error.code.slice(0, 64) : error?.name ?? 'Error' });
      if (!response.headersSent) {
        return sendError(request, response, 500, 'internal_error');
      }
      response.destroy();
    }
  }

  // Build the edge assets from the same validated bytes and production policy as HTTP.
  function* publicAssets() {
    if (dev || !pwa) throw Error('Production PWA required');
    for (const path of [...pwa.GATEWAY_PRECACHE_PATHS, '/sw.js']) {
      const route = staticRoutes.get(path);
      if (!route || route.body.byteLength >= MAX_ASSET_BYTES) throw Error('Invalid public route ' + path);
      yield { path, body: route.body, allowQuery: route.allowQuery,
        headers: buildSecurityHeaders(route.contentType, { html: route.html, worker: route.worker }) };
    }
  }
  return { handler, checks: checksSummary, service: serviceName, version, publicAssets };
}

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const DRAIN_TIMEOUT_MS = 9_000;
const MESSAGE_UPKEEP_MS = 60_000;

// A store failure leaves the turn stored. The next delivery, upkeep pass or restart picks it up.
function drainMessages(messageChannel) {
  void messageChannel.drain().catch(() => {});
}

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
    mcpOptions: { env, ...options.mcpOptions },
    messageChannel: options.messageChannel ?? null,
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

  // Resume turns stored before a restart, then keep applying retention while the server is idle.
  let upkeep = null;
  if (options.messageChannel) {
    drainMessages(options.messageChannel);
    upkeep = setInterval(drainMessages, MESSAGE_UPKEEP_MS, options.messageChannel);
    upkeep.unref();
  }

  const address = server.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;
  const origin = formatOrigin(host, boundPort);

  function markDraining() {
    draining = true;
  }

  function close() {
    draining = true;
    if (closePromise) return closePromise;
    clearInterval(upkeep);
    // From here on, a connection closes itself once its last answer has gone out.
    server.keepAliveTimeout = 1;
    server.keepAliveTimeoutBuffer = 0;
    closePromise = new Promise(resolveClose => {
      const forceTimer = setTimeout(() => {
        server.closeAllConnections?.();
        resolveClose();
      }, drainTimeoutMs);
      forceTimer.unref();
      server.close(async () => {
        try { await options.messageChannel?.idle(); } catch { /* The turn stays stored for the next start. */ }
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

export async function runGatewayServerCli(entryMetaUrl) {
  if (!process.argv[1] || entryMetaUrl !== pathToFileURL(resolve(process.argv[1])).href) return null;
  const { values } = parseArgs({ options: { host: { type: 'string' }, port: { type: 'string' } } });
  const gateway = await createGatewayServer({ host: values.host, port: values.port });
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
  if (!gateway.server.listening) await once(gateway.server, 'listening');
  console.log(`Gateway server listening at ${gateway.url}/`);
  return gateway;
}
