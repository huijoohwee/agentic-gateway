// Build from immutable Git objects. A source-free checkout can still check the packaged projection.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { load } from 'js-yaml';
import { projectPortableCatalogs, readPortableCatalogs } from './refresh-agentic-skills.mjs';
import { openReferenceIndex } from '../references.mjs';
import { digest, projectBrowse, readBrowseProjection } from './reference-catalog.mjs';

const {values: {check, owners}} = parseArgs({options: {check: {type: 'boolean'}, owners: {type: 'string'}}});
if (!check && !owners) throw Error('Building requires --owners <local directory of Git repositories>');
const directory = new URL('../references/', import.meta.url);
const read = name => readFileSync(new URL(name, directory), 'utf8');
const seed = read('owners.json');
const pins = JSON.parse(seed);
const files = ['README.md', 'owners.json', 'index.json', 'pin.json', 'browse.json'];
for (const file of readdirSync(directory, {withFileTypes: true})) {
  if (!file.isFile() || !files.includes(file.name)) throw Error('Unexpected reference package content: ' + file.name);
}
const entries = [];
const dependencies = [];
const dictionary = new Map();
for (const [owner, pin] of Object.entries(pins)) {
  if (!/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(owner) || !/^[a-f0-9]{40}$/.test(pin.revision)
    || Object.keys(pin).sort().join() !== 'entries,revision') throw Error('Invalid owner pin');
  const git = (...args) => execFileSync('git', ['-C', resolve(owners, owner), ...args], {maxBuffer: 500000});
  if (owners) {
    const head = git('rev-parse', 'HEAD').toString().trim();
    if (head !== pin.revision) console.warn(owner + ' HEAD differs from pin: ' + head + ' (pin ' + pin.revision + ')');
  }
  const portable = owners && owner === 'agentic-skills' ? new Map() : null;
  for (const {id, path, aliases = [], tokens = [], ...extra} of pin.entries) {
    if (Object.keys(extra).length || !path.split('/').every(part => /^[\w-][\w.-]*$/.test(part))) throw Error('Invalid source: ' + id);
    const [kind] = id.split('/');
    const base = {id, kind, owner, path, revisionKind: 'git-commit', revision: pin.revision, aliases};
    const entry = {base, tokens};
    if (owners) {
      const bytes = git('cat-file', 'blob', pin.revision + ':' + path);
      portable?.set(path, bytes);
      const source = bytes.toString('utf8');
      const metadata = path.endsWith('.md') ? load(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)?.[1]) : JSON.parse(source);
      if (!metadata) throw Error('Missing owner metadata: ' + id);
      Object.assign(entry, { source, metadata });
      entry.digest = digest(bytes);
      entry.version = metadata.version ?? metadata.schemaVersion ?? metadata.schema ?? null;
      if (kind === 'route-dictionary') {
        if (metadata.status !== 'metadata-only') throw Error('Unknown dictionary status: ' + id);
        for (const token of metadata.dictionary_entries) dictionary.set(token, metadata.status);
      }
      if (kind === 'command-catalog') {
        entry.routes = metadata.entries.map(({token}) => ({token, status: 'runtime-declared'}));
      }
    }
    entries.push(entry);
  }
  if (portable) {
    const projection = projectPortableCatalogs({
      ...readPortableCatalogs(resolve(owners, owner), pin.revision),
      readSource: path => portable.get(path),
    });
    if (JSON.stringify(projection.entries) !== JSON.stringify(pin.entries))
      throw Error('Portable references differ from the pinned source catalogs');
    dependencies.push(...projection.dependencies);
  }
}

let rows;
if (owners) {
  rows = entries.map(({base, tokens, digest, version, routes}) => ({
    ...base, digest, version, routes: routes ?? tokens.map(token => {
      if (!dictionary.has(token)) throw Error('Unknown dictionary token: ' + token);
      return {token, status: dictionary.get(token)};
    }),
  }));
} else {
  const index = await openReferenceIndex(read('index.json'), JSON.parse(read('pin.json')));
  rows = index.list();
}

const index = JSON.stringify({schema: 'gateway/reference-index/v1', entries: rows}) + '\n';
const indexDigest = digest(index);
const browse = owners ? projectBrowse(entries, indexDigest, dependencies) : read('browse.json');
const pin = {indexDigest, ownersDigest: digest(seed), browseDigest: digest(browse)};
readBrowseProjection(browse, check ? JSON.parse(read('pin.json')) : pin);
await openReferenceIndex(index, pin);
const guide = ['# Gateway references', '',
  'Import `openReferenceIndex` from `agentic-gateway/references`. Pass the exact index text and trusted pin from the same Gateway revision. Use `list()` for metadata, then `select(idOrAlias, readBody)` for verified bytes. The host reader receives the pinned entry. Each route describes its owner’s declaration. Execution requires native admission.', '',
  'Run `npm run references:build -- --owners <workspace>` to rebuild from local owner Git objects. Use `npm run references:check -- --owners <workspace>` to compare the package with those objects and report checkout drift. Both commands run offline.', '',
  'The local preview pairs this index with a generated browse projection of the pinned dictionary entries, invocation catalog, and parameter schemas. The browse digest binds that projection to the index. The pinned AgenticRAG files cover schema and vocabulary documents.', ''];
for (const {id, owner, revision, path, version, digest} of rows) {
  guide.push('### ' + id, '', '[' + owner + '/' + path + '](https://github.com/huijoohwee/' + owner + '/blob/' + revision + '/' + path + ')', '',
    (version ? 'Version `' + version + '` · ' : '') + 'SHA-256 `' + digest + '`', '');
}
for (const [name, bytes] of [['index.json', index], ['pin.json', JSON.stringify(pin) + '\n'], ['browse.json', browse], ['README.md', guide.join('\n')]]) {
  if (!check) writeFileSync(new URL(name, directory), bytes);
  else if (read(name) !== bytes) throw Error('Stale reference projection: ' + name);
}
console.log(rows.length + (owners ? ' references verified against pinned Git objects' : ' packaged references verified'));
