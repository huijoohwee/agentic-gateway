import { createHash } from 'node:crypto';
import {
  collectCatalogEntries, DICTIONARY_DESCRIPTORS, parseInvocationToken, validateDictionaryCatalogContract,
} from 'agentic-os/invocation';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const schema = 'gateway/reference-browse/v1';
const maxBytes = 500_000;

export function readBrowseProjection(bytes, pin) {
  if (Buffer.byteLength(bytes) >= maxBytes || digest(bytes) !== pin.browseDigest) {
    throw new Error('Stale or oversized reference browse projection');
  }
  const projection = JSON.parse(bytes);
  if (projection.schema !== schema || projection.indexDigest !== pin.indexDigest) {
    throw new Error('Reference browse projection does not match the index pin');
  }
  return projection;
}

function projectDictionaryEntries(documents) {
  const byPath = new Map(documents.map(document => [document.base.owner + '/' + document.base.path, document]));
  const sources = new Map(DICTIONARY_DESCRIPTORS.map(({ docsPath, sourcePath }) => [docsPath, byPath.get(sourcePath)?.source]));
  const failures = validateDictionaryCatalogContract(sources, digest);
  if (failures.length) throw new Error(failures.join('\n'));
  return collectCatalogEntries(sources).entries.map(({ token, kind, summary, sourcePath }) => {
    const { id: referenceId } = byPath.get(sourcePath).base;
    const { tableHeading } = DICTIONARY_DESCRIPTORS.find(item => item.sourcePath === sourcePath);
    return { name: token, kind, summary, referenceId, anchor: tableHeading.toLowerCase(), declaration: 'Dictionary' };
  });
}

function projectSchemaFields(inputSchema, token, referenceId, fields = [], parent = '', branch = []) {
  for (const [name, definition] of Object.entries(inputSchema.properties ?? {})) {
    const path = parent ? parent + '.' + name : name;
    const presence = inputSchema.required?.includes(name) ? 'Required in containing object' : 'Optional in containing object';
    fields.push({
      name: token + ' · ' + path + (branch.length ? ' · ' + branch.join(' / ') : ''),
      kind: 'parameter', referenceId, declaration: 'Invocation catalog',
      summary: [definition.type, presence, definition.description].filter(Boolean).join(' · '),
      details: definition,
    });
    projectSchemaFields(definition, token, referenceId, fields, path, branch);
  }
  if (inputSchema.items && typeof inputSchema.items === 'object') {
    projectSchemaFields(inputSchema.items, token, referenceId, fields, parent + '[]', branch);
  }
  for (const keyword of ['oneOf', 'anyOf', 'allOf']) {
    for (const [index, alternative] of (inputSchema[keyword] ?? []).entries()) {
      projectSchemaFields(alternative, token, referenceId, fields, parent, [...branch, keyword + ' ' + (index + 1)]);
    }
  }
  return fields;
}

function projectInvocationEntries({ base: { id: referenceId }, metadata }) {
  const { entries, entryCount } = metadata;
  if (!Array.isArray(entries) || entries.length !== entryCount) throw new Error('Invocation catalog count drift');
  const tokens = new Set();
  const records = [];
  for (const { token, kind, summary, inputSchema, ...details } of entries) {
    const parsed = parseInvocationToken(token);
    if (parsed.error || parsed.kind !== kind || parsed.canonical !== token || tokens.has(token)) {
      throw new Error('Invalid or duplicate invocation catalog token: ' + token);
    }
    tokens.add(token);
    records.push({ name: token, kind, summary, referenceId, declaration: 'Invocation catalog', details });
    if (inputSchema) {
      records.push({ name: token + ' input', kind: 'schema', summary, referenceId, declaration: 'Invocation catalog', details: inputSchema });
      records.push(...projectSchemaFields(inputSchema, token, referenceId));
    }
    if (kind === 'binding') {
      const accepts = entries.filter(entry => entry.accepts?.includes(details.name));
      records.push({
        name: token, kind: 'parameter', summary, referenceId, declaration: 'Invocation catalog',
        details: {
          mode: details.mode,
          acceptedBy: accepts.map(entry => entry.token),
          requiredBy: accepts.filter(entry => entry.requires?.includes(details.name)).map(entry => entry.token),
        },
      });
    }
  }
  return records;
}

export function projectBrowse(documents, indexDigest, dependencies) {
  const descriptions = Object.fromEntries(documents.flatMap(({ base, metadata }) => {
    const description = metadata.description ?? metadata['rdfs:comment'] ?? metadata.title ?? metadata['rdfs:label'];
    return typeof description === 'string' ? [[base.id, description]] : [];
  }));
  const invocation = documents.find(({ base }) => base.id === 'command-catalog/invocation');
  const records = [...projectDictionaryEntries(documents), ...projectInvocationEntries(invocation)];
  const bytes = JSON.stringify({schema, indexDigest, descriptions, records, dependencies}) + '\n';
  if (Buffer.byteLength(bytes) >= maxBytes) throw new RangeError('Reference browse projection exceeds its byte budget');
  return bytes;
}
