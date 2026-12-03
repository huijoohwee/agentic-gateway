// Local, read-only browser view of the package's verified reference index.
import { readFile } from 'node:fs/promises';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';
import { contentSecurityPolicyHeaderName } from 'agentic-os/content-security-policy';
import { previewRevisionHeaders } from 'agentic-os/dev-release';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { openReferenceIndex } from '../references.mjs';
import { readBrowseProjection } from './reference-catalog.mjs';

const { values } = parseArgs({ options: { port: { type: 'string' } } });
const explicit = values.port ?? process.env.PORT;
const port = explicit ?? '4178';
if (!/^(0|[1-9][0-9]{0,4})$/.test(port) || Number(port) > 65535) throw Error('Expected a port from 0 to 65535');
const revisionHeaders = previewRevisionHeaders(fileURLToPath(new URL('..', import.meta.url)));
const read = name => readFile(new URL('../references/' + name, import.meta.url), 'utf8');
const [index, pin, browse] = await Promise.all(['index.json', 'pin.json', 'browse.json'].map(read));
const referencePin = JSON.parse(pin);
const entries = (await openReferenceIndex(index, referencePin)).list();
readBrowseProjection(browse, referencePin);
// The package validator restricts IDs, owners, revisions and paths to URL-safe characters.
const rows = entries.map(({ id, owner, revision, path }) =>
  '<li><a href="https://github.com/huijoohwee/' + owner + '/blob/' + revision + '/' + path + '">' + id + '</a> · ' + owner + '</li>');
const html = `<!doctype html>
<html lang="en" data-agentic-typography>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gateway references</title>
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
<a href="/references/pin.json">Index pin</a>
<a href="http://127.0.0.1:4180/">Design token catalog</a>
</nav>
<section id="gateway-reference-browser" aria-labelledby="reference-heading"
  ${SELECTION_TARGET_ATTRIBUTE}="gateway-reference-browser">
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
  ${SELECTION_TARGET_ATTRIBUTE}="gateway-reference-views"></section>
<p id="reference-selection"><span aria-live="polite">Select a reference to see its pinned source.</span>
<a hidden>Open pinned source</a></p>
<details id="reference-details" hidden><summary>Owner declaration</summary><pre></pre></details>
<section id="reference-view" aria-label="Reference data viewport" tabindex="0"
  ${SELECTION_TARGET_ATTRIBUTE}="gateway-reference-data"></section>
</div>
<ul id="reference-fallback">${rows.join('')}</ul>
</section>
</main>
</body>
</html>`;
const baseCss = new URL(import.meta.resolve('@agentic-base/views-react/browser.css'));
const assets = [
  ['/reference-view.css', 'text/css', new URL('./reference-view.css', import.meta.url)],
  ['/reference-view.mjs', 'text/javascript', new URL('./reference-view.mjs', import.meta.url)],
  ['/shared/base.css', 'text/css', baseCss],
  ['/shared/base.js', 'text/javascript', new URL('./browser-data-view.js', baseCss)],
  ['/shared/annotation-targets.js', 'text/javascript', new URL(import.meta.resolve('agentic-design-system/annotation-targets'))],
];
const routes = new Map([
  ['/', ['text/html', html]],
  ['/references/index.json', ['application/json', index]],
  ['/references/pin.json', ['application/json', pin]],
  ['/references/browse.json', ['application/json', browse]],
]);
for (const [path, type, file] of assets) {
  const content = await readFile(file);
  if (content.length >= 500_000) throw new RangeError('Gateway preview asset exceeds the byte budget: ' + path);
  routes.set(path, [type, content]);
}
const resourcePolicy = "default-src 'none'; frame-ancestors 'none'";
const documentPolicy = resourcePolicy + "; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; connect-src 'self'";
// The loopback page lets the browser's annotation overlay insert a stylesheet.
const documentPolicyHeaders = {
  [contentSecurityPolicyHeaderName('enforce')]: documentPolicy + "; style-src-elem 'self' 'unsafe-inline'",
  [contentSecurityPolicyHeaderName('report-only')]: documentPolicy,
};
const server = createServer((request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) return response.writeHead(405, { Allow: 'GET, HEAD' }).end();
  const route = routes.get(request.url.split('?')[0]);
  if (!route) return response.writeHead(404).end();
  const policyHeaders = route[0] === 'text/html' ? documentPolicyHeaders :
    { [contentSecurityPolicyHeaderName('enforce')]: resourcePolicy };
  response.writeHead(200, { ...revisionHeaders, ...policyHeaders, 'Content-Type': route[0] + '; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' });
  response.end(request.method === 'HEAD' ? undefined : route[1]);
});
const host = '127.0.0.1';
server.once('listening', () => console.log('Gateway references at http://' + host + ':' + server.address().port + '/'));
server.once('error', error => {
  if (error.code === 'EADDRINUSE' && explicit === undefined) server.listen(0, host);
  else throw error;
});
server.listen(Number(port), host);
