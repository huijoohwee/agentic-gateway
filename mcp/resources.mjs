// Tier 0 read-only MCP resources and SHA-256-verified reference entry resolution.
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import {
  CORPORATE_ENTITY_CAVEAT,
  listOpenDataDatasets,
  listOpenDataSources,
  SG_ACRA_SHARDS,
  SG_REALTIME_FEEDS,
  SG_SINGSTAT_TABLES,
} from '../connectors/open-data-catalog.mjs';
import { SG_RAIL_SNAPSHOT_META } from '../connectors/open-data-sg-rail.mjs';
import { openPresetCatalog, sha256Text } from '../presets.mjs';
import { openReferenceIndex } from '../references.mjs';
import { GATEWAY_TOOL_PROFILES } from './profiles.mjs';
import {
  MAX_WIRE_BYTES,
  RpcError,
  RPC_CODES,
  deepFreeze,
  enforceWireCap,
  invalidParams,
  isAbortError,
  isPlainObject,
  utf8Bytes,
} from './schemas.mjs';

const PACKAGE_ROOT = new URL('../', import.meta.url);
const ENTRY_PREFIX = 'gateway://references/entry/';

export const GATEWAY_RESOURCES = deepFreeze([
  {
    uri: 'gateway://profiles',
    name: 'gateway-profiles',
    title: 'Capability Provider Profiles',
    description: 'Pinned local capability manifests and per-route host fact requirements.',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://presets/index',
    name: 'gateway-presets-index',
    title: 'Prompt Preset Metadata Index',
    description: 'SHA-256-verified prompt preset metadata index (bodies require operator approval).',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://presets/pin',
    name: 'gateway-presets-pin',
    title: 'Prompt Preset Source Pin',
    description: 'Trusted Git blob revision and SHA-256 digests for the prompt preset catalog.',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://references/index',
    name: 'gateway-references-index',
    title: 'Pinned Reference Index',
    description: 'Verified metadata and SHA-256 digests for all workspace guidelines, schemas, dictionaries, and skills.',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://references/pin',
    name: 'gateway-references-pin',
    title: 'Reference Index Pin',
    description: 'Trusted SHA-256 digests binding the reference index, owner pins, and browse projection.',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://references/browse',
    name: 'gateway-references-browse',
    title: 'Reference Browse Projection',
    description: 'Digest-verified browse projection of /, @, # dictionary entries, invocation catalog, and schemas.',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://open-data/sources',
    name: 'gateway-open-data-sources',
    title: 'Public Open-Data Portals, Datasets & Licences',
    description: 'Inventory of curated $0 public open-data portals, datasets, SingStat tables, real-time feeds, and optional env keys.',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://open-data/profiles',
    name: 'gateway-open-data-profiles',
    title: 'MCP Server Tool Subsetting Profiles',
    description: 'Server-side --profile descriptors capping context bloat across core, open-data, environment, economy, mobility, and spatial.',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://moomoo/catalog',
    name: 'gateway-moomoo-catalog',
    title: 'Moomoo Documentation Catalog (authority: false)',
    description: 'Offline Moomoo REST/MCP/Push route documentation inventory (authority: false; never grants execution).',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://moomoo/fields',
    name: 'gateway-moomoo-fields',
    title: 'Moomoo Public HTTP Field Register (authority: false)',
    description: 'Offline public HTTP request/response field register for Moomoo documentation (authority: false).',
    mimeType: 'application/json',
  },
  {
    uri: 'gateway://examples/hyperframes/cards',
    name: 'gateway-example-hyperframes-cards',
    title: 'HyperFrames Declarative Cards Example',
    description: 'Standalone declarative HTML composition fixture for HyperFrames.',
    mimeType: 'text/html',
  },
  {
    uri: 'gateway://examples/hyperframes/open-studio',
    name: 'gateway-example-hyperframes-open-studio',
    title: 'HyperFrames Open Studio Example',
    description: 'Standalone declarative HTML Open Studio composition fixture for HyperFrames.',
    mimeType: 'text/html',
  },
]);

export const GATEWAY_RESOURCE_TEMPLATES = deepFreeze([
  {
    uriTemplate: 'gateway://references/entry/{id}',
    name: 'gateway-reference-entry',
    title: 'Pinned Workspace Reference Entry',
    description: 'Read verified metadata + SHA-256 digest by ID or alias (returns verified owner text/blob when --owners is configured).',
    mimeType: 'application/json',
  },
]);

const STATIC_FILE_MAP = Object.freeze({
  'gateway://profiles': ['connectors/profiles.json', 'application/json'],
  'gateway://presets/index': ['catalog/index.json', 'application/json'],
  'gateway://presets/pin': ['catalog/pin.json', 'application/json'],
  'gateway://references/index': ['references/index.json', 'application/json'],
  'gateway://references/pin': ['references/pin.json', 'application/json'],
  'gateway://references/browse': ['references/browse.json', 'application/json'],
  'gateway://moomoo/catalog': ['connectors/moomoo-catalog.json', 'application/json'],
  'gateway://moomoo/fields': ['connectors/moomoo-fields.json', 'application/json'],
  'gateway://examples/hyperframes/cards': ['qualification/hyperframes/index.html', 'text/html'],
  'gateway://examples/hyperframes/open-studio': ['qualification/hyperframes/open-studio/index.html', 'text/html'],
});

function mimeForPath(filePath) {
  if (filePath.endsWith('.md')) return 'text/markdown';
  if (filePath.endsWith('.jsonld')) return 'application/ld+json';
  if (filePath.endsWith('.json')) return 'application/json';
  if (filePath.endsWith('.html')) return 'text/html';
  if (filePath.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

function encodeVerifiedBytes(uri, filePath, bytes) {
  if (bytes.byteLength > MAX_WIRE_BYTES) {
    throw new RpcError(RPC_CODES.INVALID_PARAMS, `Reference body exceeds ${MAX_WIRE_BYTES} byte wire cap`, {
      code: 'WIRE_PAYLOAD_TOO_LARGE',
      uri,
    });
  }
  const mimeType = mimeForPath(filePath);
  const hasNullByte = bytes.includes(0);
  if (!hasNullByte && mimeType !== 'application/octet-stream') {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      enforceWireCap(text, `Resource ${uri}`);
      return { uri, mimeType, text };
    } catch (err) {
      if (err?.code === 'WIRE_PAYLOAD_TOO_LARGE') {
        throw new RpcError(RPC_CODES.INVALID_PARAMS, err.message, { code: err.code, uri });
      }
    }
  }
  const blob = Buffer.from(bytes).toString('base64');
  if (utf8Bytes(blob) > MAX_WIRE_BYTES) {
    throw new RpcError(RPC_CODES.INVALID_PARAMS, `Encoded blob exceeds ${MAX_WIRE_BYTES} byte wire cap`, {
      code: 'WIRE_PAYLOAD_TOO_LARGE',
      uri,
    });
  }
  return { uri, mimeType: 'application/octet-stream', blob };
}

function resolveInsideOwnersDir(ownersDir, owner, ownerPath) {
  if (typeof ownersDir !== 'string' || !ownersDir.trim()) {
    throw invalidParams('Configured ownersDir must be a non-empty path');
  }
  const baseRoot = resolve(ownersDir);
  const candidate = resolve(baseRoot, owner, ownerPath);
  const prefix = baseRoot.endsWith(sep) ? baseRoot : baseRoot + sep;
  if (!candidate.startsWith(prefix)) {
    throw invalidParams('Reference path escapes ownersDir', { code: 'PATH_TRAVERSAL_REFUSED' });
  }
  return candidate;
}

export function createGatewayResourceStore(options = {}) {
  const env = options.env ?? process.env;
  const ownersDir = options.ownersDir ?? env?.AGENTIC_GATEWAY_OWNERS_DIR ?? null;
  const readPkgText = options.readPackageText ?? (relPath => readFile(new URL(relPath, PACKAGE_ROOT), 'utf8'));
  const readDiskBytes = options.readDiskBytes ?? (absPath => readFile(absPath));

  let cachedRefState = null;

  async function loadVerifiedReferences(signal) {
    signal?.throwIfAborted?.();
    if (cachedRefState) return cachedRefState;
    const [indexText, pinText] = await Promise.all([
      readPkgText('references/index.json'),
      readPkgText('references/pin.json'),
    ]);
    signal?.throwIfAborted?.();
    const pin = JSON.parse(pinText);
    const catalog = await openReferenceIndex(indexText, pin);
    let ownersMap = null;
    try {
      const ownersText = await readPkgText('references/owners.json');
      if (pin.ownersDigest && (await sha256Text(ownersText)) !== pin.ownersDigest) {
        throw Object.assign(new Error('stale_owners_pin'), { code: 'stale_pin' });
      }
      const parsedOwners = JSON.parse(ownersText);
      ownersMap = new Map();
      for (const [ownerName, group] of Object.entries(parsedOwners)) {
        for (const item of group.entries ?? []) {
          ownersMap.set(item.id, { owner: ownerName, path: item.path, revision: group.revision });
        }
      }
    } catch (err) {
      if (err?.code === 'stale_pin') throw err;
      ownersMap = null;
    }
    cachedRefState = { indexText, pinText, pin, catalog, ownersMap };
    return cachedRefState;
  }

  async function readComputedResource(uri, signal) {
    signal?.throwIfAborted?.();
    if (uri === 'gateway://open-data/sources') {
      const payload = {
        authority: false,
        costUsd: 0,
        ...listOpenDataSources(),
        datasets: listOpenDataDatasets().datasets,
        singstatTables: SG_SINGSTAT_TABLES,
        realtimeFeeds: SG_REALTIME_FEEDS,
        acraShardCount: SG_ACRA_SHARDS.length,
        corporateCaveat: CORPORATE_ENTITY_CAVEAT,
        railSnapshot: SG_RAIL_SNAPSHOT_META,
      };
      const text = enforceWireCap(JSON.stringify(payload), uri);
      return { contents: [{ uri, mimeType: 'application/json', text }] };
    }
    if (uri === 'gateway://open-data/profiles') {
      const payload = {
        authority: false,
        costUsd: 0,
        defaultProfile: 'all',
        cliFlag: '--profile=<id>',
        envVar: 'AGENTIC_GATEWAY_PROFILE',
        profiles: GATEWAY_TOOL_PROFILES,
      };
      const text = enforceWireCap(JSON.stringify(payload), uri);
      return { contents: [{ uri, mimeType: 'application/json', text }] };
    }
    return null;
  }

  async function readStaticResource(uri, signal) {
    const computed = await readComputedResource(uri, signal);
    if (computed) return computed;
    const target = STATIC_FILE_MAP[uri];
    if (!target) return null;
    const [relPath, mimeType] = target;
    signal?.throwIfAborted?.();
    if (uri === 'gateway://presets/index' || uri === 'gateway://presets/pin') {
      const [indexText, pinText] = await Promise.all([
        readPkgText('catalog/index.json'),
        readPkgText('catalog/pin.json'),
      ]);
      signal?.throwIfAborted?.();
      await openPresetCatalog(indexText, JSON.parse(pinText));
      const text = enforceWireCap(uri === 'gateway://presets/index' ? indexText : pinText, uri);
      return { contents: [{ uri, mimeType, text }] };
    }
    if (uri === 'gateway://references/index' || uri === 'gateway://references/pin') {
      const refState = await loadVerifiedReferences(signal);
      const text = enforceWireCap(uri === 'gateway://references/index' ? refState.indexText : refState.pinText, uri);
      return { contents: [{ uri, mimeType, text }] };
    }
    if (uri === 'gateway://references/browse') {
      const refState = await loadVerifiedReferences(signal);
      let browseText;
      try {
        browseText = await readPkgText('references/browse.json');
      } catch {
        throw new RpcError(RPC_CODES.INVALID_PARAMS, 'Browse projection is not packaged in this distribution', {
          code: 'RESOURCE_UNAVAILABLE',
          uri,
        });
      }
      signal?.throwIfAborted?.();
      if ((await sha256Text(browseText)) !== refState.pin.browseDigest) {
        throw new RpcError(RPC_CODES.INTERNAL_ERROR, 'Stale reference browse digest', { code: 'stale_pin' });
      }
      const parsed = JSON.parse(browseText);
      if (parsed?.schema !== 'gateway/reference-browse/v1' || parsed.indexDigest !== refState.pin.indexDigest) {
        throw new RpcError(RPC_CODES.INTERNAL_ERROR, 'Browse projection indexDigest mismatch', { code: 'stale_pin' });
      }
      enforceWireCap(browseText, uri);
      return { contents: [{ uri, mimeType, text: browseText }] };
    }
    const text = await readPkgText(relPath);
    signal?.throwIfAborted?.();
    if (uri === 'gateway://moomoo/catalog' || uri === 'gateway://moomoo/fields') {
      const parsed = JSON.parse(text);
      if (parsed?.authority !== false) {
        throw new RpcError(RPC_CODES.INTERNAL_ERROR, 'Catalog authority invariant violated', { code: 'AUTHORITY_DRIFT' });
      }
    }
    enforceWireCap(text, uri);
    return { contents: [{ uri, mimeType, text }] };
  }

  async function readReferenceEntry(uri, rawKey, signal) {
    let key;
    try {
      key = decodeURIComponent(rawKey).trim();
    } catch {
      throw invalidParams('Malformed percent-encoding in reference URI', { uri });
    }
    if (!key || key.length > 128 || key.includes('..') || /[\u0000-\u001f\u007f]/.test(key)) {
      throw invalidParams('Invalid reference entry identifier', { uri });
    }
    const refState = await loadVerifiedReferences(signal);
    const entries = refState.catalog.list();
    const matched = entries.find(entry => entry.id === key || entry.aliases.includes(key));
    if (!matched) {
      throw invalidParams(`Unknown reference entry: ${key}`, { code: 'UNKNOWN_REFERENCE', uri });
    }
    if (!ownersDir) {
      const text = enforceWireCap(
        JSON.stringify({ ...matched, bodyIncluded: false, authority: false }),
        uri,
      );
      return { contents: [{ uri, mimeType: 'application/json', text }] };
    }

    const ownerRecord = refState.ownersMap?.get(matched.id) ?? {
      owner: matched.owner,
      path: matched.path,
      revision: matched.revision,
    };
    if (ownerRecord.owner !== matched.owner || ownerRecord.path !== matched.path) {
      throw new RpcError(RPC_CODES.INTERNAL_ERROR, 'Owner pin mismatch for reference entry', {
        code: 'OWNER_PIN_MISMATCH',
        id: matched.id,
      });
    }

    try {
      const selected = await refState.catalog.select(
        key,
        async entry => {
          signal?.throwIfAborted?.();
          const targetPath = resolveInsideOwnersDir(ownersDir, ownerRecord.owner, ownerRecord.path);
          const raw = await readDiskBytes(targetPath);
          signal?.throwIfAborted?.();
          const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
          if (bytes.byteLength > MAX_WIRE_BYTES) {
            throw Object.assign(new Error('WIRE_PAYLOAD_TOO_LARGE'), { code: 'WIRE_PAYLOAD_TOO_LARGE' });
          }
          if (entry.owner !== ownerRecord.owner || entry.path !== ownerRecord.path) {
            throw Object.assign(new Error('OWNER_PIN_MISMATCH'), { code: 'OWNER_PIN_MISMATCH' });
          }
          return bytes;
        },
        { signal },
      );
      signal?.throwIfAborted?.();
      return { contents: [encodeVerifiedBytes(uri, selected.metadata.path, selected.bytes)] };
    } catch (err) {
      if (isAbortError(err) || err instanceof RpcError) throw err;
      const causeCode = err?.cause?.code ?? err?.code ?? 'owner_unavailable';
      const code = causeCode === 'WIRE_PAYLOAD_TOO_LARGE' ? 'WIRE_PAYLOAD_TOO_LARGE' : String(err?.code || causeCode);
      throw new RpcError(RPC_CODES.INVALID_PARAMS, `Reference body unavailable (${code})`, {
        code,
        id: matched.id,
        uri,
      });
    }
  }

  return Object.freeze({
    listResources({ signal } = {}) {
      signal?.throwIfAborted?.();
      return { resources: GATEWAY_RESOURCES };
    },
    listResourceTemplates({ signal } = {}) {
      signal?.throwIfAborted?.();
      return { resourceTemplates: GATEWAY_RESOURCE_TEMPLATES };
    },
    async readResource(params, { signal } = {}) {
      if (!isPlainObject(params) || typeof params.uri !== 'string' || !params.uri.trim()) {
        throw invalidParams('resources/read requires a string uri');
      }
      for (const k of Object.keys(params)) {
        if (k !== 'uri' && k !== '_meta') throw invalidParams(`Unexpected resources/read param: ${k}`);
      }
      const { uri } = params;
      if (uri.length > 512 || /[\u0000-\u001f\u007f]/.test(uri)) {
        throw invalidParams('Invalid resource URI');
      }
      const staticResult = await readStaticResource(uri, signal);
      if (staticResult) return staticResult;
      if (uri.startsWith(ENTRY_PREFIX)) {
        return readReferenceEntry(uri, uri.slice(ENTRY_PREFIX.length), signal);
      }
      throw invalidParams(`Unknown resource URI: ${uri}`, { code: 'UNKNOWN_RESOURCE', uri });
    },
    loadVerifiedReferences,
    resolveEntryBody: (idOrAlias, signal) => readReferenceEntry(`${ENTRY_PREFIX}${encodeURIComponent(idOrAlias)}`, idOrAlias, signal),
    get ownersDir() {
      return ownersDir;
    },
  });
}
