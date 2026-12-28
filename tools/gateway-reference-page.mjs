// Extracted Reference Browser HTML renderer and URL/query parsers for tools/gateway-http.mjs.
import { selectIntegrationCatalog } from '../integration-catalog.mjs';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';

export const MAX_URL_LENGTH = 2048;
export const MAX_PROFILE_FACTS = 32;

const FACT_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ROUTE_PATTERN = /^[a-z0-9-]+$/;
const BASE_PATH_PATTERN = /^\/(?:[a-z0-9-]+\/)*$/u;

function localRoute(basePath, route) {
  if (typeof basePath !== 'string' || !BASE_PATH_PATTERN.test(basePath)) {
    throw new TypeError('Invalid basePath');
  }
  return basePath === '/' ? route : basePath + route.slice(1);
}

function escapeText(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function catalogRows(entries) {
  return '<ul class="integration-catalog-list">' + entries.map(entry =>
    '<li><strong>' + escapeText(entry.title) + '</strong><span>' + escapeText(entry.description) +
    '</span><small>' + escapeText(entry.source) + '</small></li>').join('') + '</ul>';
}

function renderIntegrationSections() {
  const groups = [
    ['mcp', 'MCP modules and capabilities'],
    ['api', 'Connector APIs'],
    ['sdk', 'TypeScript declarations'],
    ['plugins', 'Plugins'],
  ];
  const capabilities = selectIntegrationCatalog('integrations').filter(entry => entry.id.startsWith('capability:'));
  return `<section id="gateway-integrations" aria-labelledby="integrations-heading" class="integration-catalog">
<h2 id="integrations-heading">Integrations</h2>
<p>Published Gateway contracts. Availability depends on the host and provider.</p>
${catalogRows(capabilities)}
${groups.map(([facet, label]) => {
    const entries = selectIntegrationCatalog(facet);
    return '<details><summary>' + label + ' (' + entries.length + ')</summary>' + catalogRows(entries) + '</details>';
  }).join('')}
</section>
<section id="gateway-commerce" aria-labelledby="commerce-heading" class="integration-catalog">
<h2 id="commerce-heading">Commerce</h2>
<p>Published commerce connector contracts.</p>
${catalogRows(selectIntegrationCatalog('commerce'))}
</section>`;
}

export function renderReferenceBrowserHtml(entries, {
  designCatalogUrl,
  selectionTargetAttribute = SELECTION_TARGET_ATTRIBUTE,
  basePath = '/',
  localReferences = false,
} = {}) {
  if (typeof basePath !== 'string' || !BASE_PATH_PATTERN.test(basePath)) {
    throw new TypeError('Invalid basePath');
  }
  if (designCatalogUrl !== undefined && designCatalogUrl !== null) {
    if (typeof designCatalogUrl !== 'string' || !designCatalogUrl || /["<>\\\s\x00-\x1f\x7f]/.test(designCatalogUrl)) {
      throw new TypeError('Invalid designCatalogUrl');
    }
  }
  const rows = entries.map(({ id, owner, revision, path }) => {
    const href = localReferences ? `${basePath}?ref=${encodeURIComponent(id)}`
      : `https://github.com/huijoohwee/${owner}/blob/${revision}/${path}`;
    return `<li><a href="${href}">${id}</a> · ${owner}</li>`;
  });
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
<link rel="manifest" href="${localRoute(basePath, '/manifest.webmanifest')}">
<link rel="icon" href="${localRoute(basePath, '/icons/icon-any.svg')}" type="image/svg+xml">
<link rel="stylesheet" href="${localRoute(basePath, '/shared/base.css')}">
<link rel="stylesheet" href="${localRoute(basePath, '/reference-view.css')}">
<script type="module" src="${localRoute(basePath, '/reference-view.mjs')}"></script>
</head>
<body>
<main>
<h1>Gateway references</h1>
<nav aria-label="Reference resources">
<a href="#gateway-reference-browser">Browse references</a>
<a href="#gateway-integrations">Integrations</a>
<a href="#gateway-commerce">Commerce</a>
<a href="${localRoute(basePath, '/references/index.json')}">Reference index</a>
<a href="${localRoute(basePath, '/references/browse.json')}">Catalog data</a>
<a href="${localRoute(basePath, '/references/pin.json')}">Index pin</a>${designLink}
</nav>
${renderIntegrationSections()}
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
<option value="agent">Agent roles</option>
<option value="command">/ Commands</option>
<option value="binding">@ Bindings</option>
<option value="semantic"># Tags</option>
</select>
</label>
<label>Search references
<input id="reference-search" type="search" maxlength="128" placeholder="Name, token, or description">
</label>
</div>
<p id="shared-reference" hidden aria-live="polite">Shared link: <a id="shared-reference-link"></a></p>
<section id="reference-toolbar" aria-label="Reference view controls"
  ${selectionTargetAttribute}="gateway-reference-views"></section>
<p id="reference-selection"><span aria-live="polite">Select a reference to see its pinned source.</span>
<a hidden>Open pinned source</a></p>
<section id="reference-guidance" aria-label="Portable guidance" hidden>
<p id="guidance-summary"></p>
<p id="guidance-coverage"></p>
<p>Advisory only. Your host checks availability and controls access.</p>
<div id="guidance-relations"></div>
</section>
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

export function parseProfilesQuery(query) {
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
