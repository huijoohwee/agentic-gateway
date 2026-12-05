// Shared read-only HTTP router, verified surface loader, HTML renderer, and CSP helpers.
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
import { openPresetCatalog } from '../presets.mjs';
import { discoverProviderProfiles } from '../provider-profiles.mjs';
import { openReferenceIndex } from '../references.mjs';
import { readBrowseProjection } from './reference-catalog.mjs';

export const MAX_ASSET_BYTES = 500_000;
export const MAX_URL_LENGTH = 2048;
export const MAX_PROFILE_FACTS = 32;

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
const FACT_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ROUTE_PATTERN = /^[a-z0-9-]+$/;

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

async function readBoundedBytes(fileUrl, label) {
  const content = await readFile(fileUrl);
  if (content.byteLength >= MAX_ASSET_BYTES) {
    throw new RangeError('Gateway asset exceeds the byte budget: ' + label);
  }
  return content;
}

export function renderReferenceBrowserHtml(entries, {
  designCatalogUrl,
  selectionTargetAttribute = SELECTION_TARGET_ATTRIBUTE,
} = {}) {
  if (designCatalogUrl !== undefined && designCatalogUrl !== null) {
    if (typeof designCatalogUrl !== 'string' || !designCatalogUrl || /["<>\\\s\x00-\x1f\x7f]/.test(designCatalogUrl)) {
      throw new TypeError('Invalid designCatalogUrl');
    }
  }
  // The package validator restricts IDs, owners, revisions and paths to URL-safe characters.
  const rows = entries.map(({ id, owner, revision, path }) =>
    '<li><a href="https://github.com/huijoohwee/' + owner + '/blob/' + revision + '/' + path + '">' + id + '</a> · ' + owner + '</li>');
  const designLink = designCatalogUrl
    ? '\n<a href="' + designCatalogUrl + '">Design token catalog</a>'
    : '';
  return `<!doctype html>
<html lang="en" data-agentic-typography>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0f172a">
<title>Gateway references</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icons/icon-any.svg" type="image/svg+xml">
<link rel="stylesheet" href="/shared/base.css">
<link rel="stylesheet" href="/reference-view.css">
<script type="module" src="/reference-view.mjs"></script>
</head>
<body>
<main>
<h1>Gateway references</h1>
<nav aria-label="Reference resources">
<a href="/references/index.json">Reference index</a>
<a href="/references/browse.json">Catalog data</a>
<a href="/references/pin.json">Index pin</a>${designLink}
</nav>
<section id="gateway-reference-browser" aria-labelledby="reference-heading"
  ${selectionTargetAttribute}="gateway-reference-browser">
<h2 id="reference-heading">Browse references</h2>
<div id="reference-interactive" hidden>
<div id="reference-filters" class="agentic-form-controls">
<label>Category
<select id="reference-category">
<option value="all">All entries</option>
<option value="schema">Schemas</option>
<option value="route-dictionary">Dictionaries</option>
<option value="parameter">Parameters</option>
<option value="skill">Skills</option>
<option value="command">/ Commands</option>
<option value="binding">@ Bindings</option>
<option value="semantic"># Tags</option>
</select>
</label>
<label>Search references
<input id="reference-search" type="search" maxlength="128" placeholder="Name, token, or description">
</label>
</div>
<section id="reference-toolbar" aria-label="Reference view controls"
  ${selectionTargetAttribute}="gateway-reference-views"></section>
<p id="reference-selection"><span aria-live="polite">Select a reference to see its pinned source.</span>
<a hidden>Open pinned source</a></p>
<details id="reference-details" hidden><summary>Owner declaration</summary><pre></pre></details>
<section id="reference-view" aria-label="Reference data viewport" tabindex="0"
  ${selectionTargetAttribute}="gateway-reference-data"></section>
</div>
<ul id="reference-fallback">${rows.join('')}</ul>
</section>
</main>
</body>
</html>`;
}

function hasForbiddenChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

export function parseGatewayRequestUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > MAX_URL_LENGTH) {
    return { ok: false, status: 400, error: 'invalid_request' };
  }
  if (!rawUrl.startsWith('/') || rawUrl.startsWith('//') || rawUrl.includes('#') || hasForbiddenChars(rawUrl)) {
    return { ok: false, status: 400, error: 'invalid_request' };
  }

  const qIndex = rawUrl.indexOf('?');
  const rawPathname = qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex);
  const rawQuery = qIndex === -1 ? '' : rawUrl.slice(qIndex + 1);

  let pathname = '/';
  if (rawPathname !== '/') {
    const segments = [];
    for (const rawSegment of rawPathname.slice(1).split('/')) {
      if (rawSegment === '.' || rawSegment === '..') {
        return { ok: false, status: 400, error: 'invalid_request' };
      }
      let decoded;
      try {
        decoded = decodeURIComponent(rawSegment);
      } catch {
        return { ok: false, status: 400, error: 'invalid_request' };
      }
      if (decoded === '.' || decoded === '..' || decoded.includes('/') || hasForbiddenChars(decoded)) {
        return { ok: false, status: 400, error: 'invalid_request' };
      }
      segments.push(decoded);
    }
    pathname = '/' + segments.join('/');
  }

  const query = [];
  if (rawQuery.length > 0) {
    for (const part of rawQuery.split('&')) {
      if (!part) return { ok: false, status: 400, error: 'invalid_query' };
      const eq = part.indexOf('=');
      if (eq === -1) return { ok: false, status: 400, error: 'invalid_query' };
      let key;
      let value;
      try {
        key = decodeURIComponent(part.slice(0, eq).replaceAll('+', ' '));
        value = decodeURIComponent(part.slice(eq + 1).replaceAll('+', ' '));
      } catch {
        return { ok: false, status: 400, error: 'invalid_query' };
      }
      if (hasForbiddenChars(key) || hasForbiddenChars(value)) {
        return { ok: false, status: 400, error: 'invalid_query' };
      }
      query.push([key, value]);
    }
  }

  return { ok: true, pathname, query };
}

function parseProfilesQuery(query) {
  const facts = [];
  let seenFacts = false;
  let route;
  for (const [key, value] of query) {
    if (key === 'facts') {
      if (seenFacts || !value) return { ok: false };
      seenFacts = true;
      for (const item of value.split(',')) {
        if (!FACT_PATTERN.test(item) || facts.length >= MAX_PROFILE_FACTS) return { ok: false };
        facts.push(item);
      }
    } else if (key === 'route') {
      if (route !== undefined || !ROUTE_PATTERN.test(value)) return { ok: false };
      route = value;
    } else {
      return { ok: false };
    }
  }
  return { ok: true, facts, route };
}

export async function createGatewayHandler({
  dev = false,
  designCatalogUrl,
  selectionTargetAttribute = SELECTION_TARGET_ATTRIBUTE,
  extraHeaders,
  revision = null,
  isDraining = () => false,
  startedAt = Date.now(),
} = {}) {
  const readRef = name => readBoundedBytes(new URL('../references/' + name, import.meta.url), '/references/' + name);
  const [
    pkgBytes,
    refIndexBytes,
    refPinBytes,
    refBrowseBytes,
    presetIndexBytes,
    presetPinBytes,
  ] = await Promise.all([
    readBoundedBytes(new URL('../package.json', import.meta.url), 'package.json'),
    readRef('index.json'),
    readRef('pin.json'),
    readRef('browse.json'),
    readBoundedBytes(new URL('../catalog/index.json', import.meta.url), '/presets/index.json'),
    readBoundedBytes(new URL('../catalog/pin.json', import.meta.url), '/presets/pin.json'),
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

  const baseCss = new URL(import.meta.resolve('@agentic-base/views-react/browser.css'));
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
  const swText = pwa ? pwa.buildGatewayServiceWorker({ cacheVersion: 'pin-' + referencePin.indexDigest.slice(0, 16) })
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
    ['/shared/base.js', 'text/javascript', new URL('./browser-data-view.js', baseCss)],
    ['/shared/annotation-targets.js', 'text/javascript', new URL(import.meta.resolve('agentic-design-system/annotation-targets'))],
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
    const body = await readBoundedBytes(fileUrl, routePath);
    staticRoutes.set(routePath, { contentType, body, html: false, allowQuery: true });
  }

  const readPresetBody = async digest => {
    const bytes = await readBoundedBytes(
      new URL('../catalog/bodies/' + digest + '.txt', import.meta.url),
      '/presets/bodies/' + digest + '.txt',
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

  async function handler(request, response) {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return sendError(request, response, 405, 'method_not_allowed', { Allow: 'GET, HEAD' });
      }

      const parsed = parseGatewayRequestUrl(request.url);
      if (!parsed.ok) {
        return sendError(request, response, parsed.status, parsed.error);
      }

      const { pathname, query } = parsed;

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
    } catch {
      if (!response.headersSent) {
        return sendError(request, response, 500, 'internal_error');
      }
      response.destroy();
    }
  }

  return { handler, checks: checksSummary, service: serviceName, version };
}

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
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
