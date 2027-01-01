// Deterministic offline PWA manifest, dual-purpose SVG icons, Service Worker, and CSP helpers for Gateway preview.
import { validateContentSecurityPolicy } from 'agentic-os/content-security-policy';
import { serializeWebAppManifest, validateWebAppManifest } from '../connectors/web-app-manifest.mjs';

export const GATEWAY_RESOURCE_CSP = validateContentSecurityPolicy("default-src 'none'; frame-ancestors 'none'");
export const GATEWAY_WORKER_CSP = validateContentSecurityPolicy("default-src 'none'; connect-src 'self'; frame-ancestors 'none'");
export const GATEWAY_PWA_CSP_DIRECTIVES = "manifest-src 'self'; worker-src 'self'; img-src 'self'";

export function buildGatewayDocumentCsp(resourcePolicy = GATEWAY_RESOURCE_CSP) {
  return validateContentSecurityPolicy(
    resourcePolicy + "; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'; " + GATEWAY_PWA_CSP_DIRECTIVES,
  );
}

export function buildGatewayAppIcons() {
  const anySvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="512" height="512" role="img" aria-label="Agentic Gateway">
  <rect x="6" y="6" width="52" height="52" rx="14" fill="#0f172a"/>
  <path d="M20 32h24M32 20v24M23 23l18 18M41 23L23 41" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>
  <circle cx="32" cy="32" r="7" fill="#f8fafc"/>
</svg>\n`;
  // Maskable icon keeps all foreground artwork strictly inside the central 80% safe-zone circle (r <= 25.6).
  const maskableSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="512" height="512" role="img" aria-label="Agentic Gateway">
  <rect width="64" height="64" fill="#0f172a"/>
  <path d="M22 32h20M32 22v20M25 25l14 14M39 25L25 39" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round"/>
  <circle cx="32" cy="32" r="6" fill="#f8fafc"/>
</svg>\n`;
  return Object.freeze({ anySvg, maskableSvg });
}

export const GATEWAY_WEB_MANIFEST_SPEC = Object.freeze({
  id: '/',
  name: 'Gateway References',
  short_name: 'Gateway',
  description: 'Offline browser for pinned Agentic Gateway references, schemas, skills, and invocation catalogs.',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  display_override: ['window-controls-overlay', 'standalone'],
  background_color: '#0f172a',
  theme_color: '#0f172a',
  icons: [
    { src: '/icons/icon-any.svg', sizes: '192x192 512x512', type: 'image/svg+xml', purpose: 'any' },
    { src: '/icons/icon-maskable.svg', sizes: '192x192 512x512', type: 'image/svg+xml', purpose: 'maskable' },
  ],
  shortcuts: [
    { name: 'Browse skills', short_name: 'Skills', url: '/?kind=skill' },
    { name: 'Browse commands', short_name: 'Commands', url: '/?kind=command' },
  ],
  share_target: {
    action: '/',
    method: 'GET',
    enctype: 'application/x-www-form-urlencoded',
    params: { title: 'title', text: 'text', url: 'url' },
  },
  launch_handler: { client_mode: 'navigate-existing' },
});

function withBasePath(basePath, route) {
  if (typeof basePath !== 'string' || !/^\/(?:[a-z0-9-]+\/)*$/u.test(basePath)) {
    throw new TypeError('Invalid basePath');
  }
  return basePath === '/' ? route : basePath + route.slice(1);
}

function webManifestForBasePath(basePath) {
  return {
    ...GATEWAY_WEB_MANIFEST_SPEC,
    id: basePath,
    start_url: basePath,
    scope: basePath,
    icons: GATEWAY_WEB_MANIFEST_SPEC.icons.map(icon => ({ ...icon, src: withBasePath(basePath, icon.src) })),
    shortcuts: GATEWAY_WEB_MANIFEST_SPEC.shortcuts.map(shortcut => ({
      ...shortcut,
      url: withBasePath(basePath, shortcut.url.split('?')[0]) + shortcut.url.slice(shortcut.url.indexOf('?')),
    })),
    share_target: { ...GATEWAY_WEB_MANIFEST_SPEC.share_target, action: basePath },
  };
}

export function buildGatewayWebManifest({
  baseUrl = 'http://127.0.0.1:4178/manifest.webmanifest',
  basePath = '/',
} = {}) {
  const spec = webManifestForBasePath(basePath);
  const report = validateWebAppManifest(spec, { baseUrl });
  if (!report.ok || !report.installable) {
    throw new Error('Invalid Gateway Web App Manifest: ' + report.errors.join(', '));
  }
  return serializeWebAppManifest(spec, { baseUrl });
}

export const GATEWAY_PRECACHE_PATHS = Object.freeze([
  '/',
  '/manifest.webmanifest',
  '/icons/icon-any.svg',
  '/icons/icon-maskable.svg',
  '/reference-view.css',
  '/reference-view.mjs',
  '/resolver.mjs',
  '/vendor/agentic-base/record-links.mjs',
  '/transfer/browser-files.mjs',
  '/transfer/record-export.mjs',
  '/connectors/web-app-manifest.mjs',
  '/connectors/web-app-capabilities.mjs',
  '/shared/base.css',
  '/shared/base.js',
  '/shared/annotation-targets.js',
  '/references/index.json',
  '/references/pin.json',
  '/references/browse.json',
]);

export function buildGatewayServiceWorker({ cacheVersion, basePath = '/', referencePin }) {
  if (referencePin) cacheVersion = 'pin-' + referencePin.indexDigest.slice(0, 24) + '-' + referencePin.browseDigest.slice(0, 24);
  if (typeof cacheVersion !== 'string' || !/^[a-zA-Z0-9._-]{1,80}$/.test(cacheVersion)) {
    throw new TypeError('Invalid Service Worker cacheVersion');
  }
  const appRoot = withBasePath(basePath, '/');
  const urlsJson = JSON.stringify(GATEWAY_PRECACHE_PATHS.map(path => withBasePath(basePath, path)));
  return `// Generated deterministic offline Service Worker for Agentic Gateway references.
const APP_ROOT = ${JSON.stringify(appRoot)};
const SCOPE = ':' + encodeURIComponent(APP_ROOT);
const CACHE_NAME = 'gateway-references-${cacheVersion}' + SCOPE;
const PRECACHE_URLS = ${urlsJson};
const EXPECTED = ${JSON.stringify(referencePin ?? null)};
const reference = name => APP_ROOT + 'references/' + name + '.json';

async function verify(read) {
  const pin = await (await read(reference('pin'))).json();
  for (const name of ['index', 'browse']) {
    const bytes = await (await read(reference(name))).arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const digest = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
    if (digest !== pin[name + 'Digest'] || digest !== EXPECTED?.[name + 'Digest']) throw Error('Unverified reference ' + name);
    if (name === 'browse' && JSON.parse(new TextDecoder().decode(bytes)).indexDigest !== pin.indexDigest) {
      throw Error('Mixed reference revisions');
    }
  }
  if (pin.ownersDigest !== EXPECTED.ownersDigest) throw Error('Owner pin drift');
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const staged = new Map();
    for (const path of PRECACHE_URLS) {
      const response = await fetch(path, { cache: 'no-cache', credentials: 'omit', redirect: 'error' });
      if (!(response.status === 200) || response.redirected) throw Error('Incomplete public snapshot');
      const body = await response.arrayBuffer();
      if (body.byteLength >= 500000) throw Error('Oversized public snapshot');
      staged.set(path, new Response(body, { headers: response.headers }));
    }
    await verify(path => staged.get(path).clone());
    const cache = await caches.open(CACHE_NAME);
    for (const [path, response] of staged) await cache.put(path, response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await verify(path => cache.match(path));
    for (const key of await caches.keys()) {
      if (key.startsWith('gateway-references-') && key.endsWith(SCOPE) && key !== CACHE_NAME) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range') || request.headers.has('authorization')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const key = url.pathname === APP_ROOT.slice(0, -1) ? APP_ROOT : url.pathname;
  if (!PRECACHE_URLS.includes(key) || (url.search && key !== APP_ROOT)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const snapshot = await cache.match(key);
    return snapshot || new Response('Offline resource unavailable', { status: 503 });
  })());
});
`;
}
