import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const ownerName = 'agentic-skills';
const revisionPattern = /^[a-f0-9]{40}$/u;
const skillIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function updateAgenticSkillsPin({ owners, catalog, revision, readSource }) {
  if (!isRecord(owners) || !revisionPattern.test(revision ?? '') || typeof readSource !== 'function') {
    throw new TypeError('A valid owners object, source revision, and source reader are required');
  }
  if (catalog?.schema !== 'agentic-skills/catalog/v1' || !Array.isArray(catalog.skills)) {
    throw new TypeError('Unsupported agentic-skills catalog');
  }
  const ids = new Set(), paths = new Set();
  const entries = catalog.skills.map(skill => {
    const { id, path, sizeBytes, sha256 } = skill ?? {};
    if (!skillIdPattern.test(id ?? '') || path !== `skills/${id}/SKILL.md`
      || ids.has(id) || paths.has(path) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1
      || sizeBytes >= 8192 || !/^[a-f0-9]{64}$/u.test(sha256 ?? '')) {
      throw new TypeError(`Invalid or duplicate catalog skill: ${id ?? '<missing>'}`);
    }
    ids.add(id);
    paths.add(path);
    const bytes = readSource(path);
    if (!Buffer.isBuffer(bytes) || bytes.length !== sizeBytes || digest(bytes) !== sha256) {
      throw new Error(`Source bytes do not match the catalog: ${path}`);
    }
    return { id: `skill/${id}`, path };
  });
  return { ...owners, [ownerName]: { revision, entries } };
}

function git(repository, ...args) {
  return execFileSync('git', ['-C', repository, ...args], { encoding: 'buffer', maxBuffer: 512_000 });
}

function sourceObject(repository, revision, path) {
  return git(repository, 'show', `${revision}:${path}`);
}

export function refreshFromGit({ gatewayRoot, sourceRepository, revision }) {
  if (!revisionPattern.test(revision ?? '')) throw new TypeError('revision must be a full commit SHA');
  const verified = git(sourceRepository, 'rev-parse', '--verify', `${revision}^{commit}`).toString().trim();
  if (verified !== revision) throw new Error('Source revision did not resolve exactly');
  try {
    git(sourceRepository, 'merge-base', '--is-ancestor', revision, 'HEAD');
  } catch {
    throw new Error('Source revision is not in the checked out protected Skills history');
  }
  const catalog = JSON.parse(sourceObject(sourceRepository, revision, 'catalog/skills.json').toString('utf8'));
  const ownersPath = resolve(gatewayRoot, 'references/owners.json');
  const priorText = readFileSync(ownersPath, 'utf8');
  const owners = JSON.parse(priorText);
  const updated = updateAgenticSkillsPin({ owners, catalog, revision,
    readSource: path => sourceObject(sourceRepository, revision, path) });
  const nextText = JSON.stringify(updated, null, 2) + '\n';
  if (nextText !== priorText) writeFileSync(ownersPath, nextText);
  return { changed: nextText !== priorText, count: updated[ownerName].entries.length, revision };
}

function main() {
  const { values, error } = parseArgs({ options: {
    'source-repo': { type: 'string' }, revision: { type: 'string' },
  } });
  if (error) throw error;
  if (!values['source-repo'] || !values.revision) {
    throw new Error('Usage: node tools/refresh-agentic-skills.mjs --source-repo <git checkout> --revision <full SHA>');
  }
  const gatewayRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const result = refreshFromGit({ gatewayRoot, sourceRepository: resolve(values['source-repo']), revision: values.revision });
  console.log(`${result.changed ? 'Updated' : 'Already current'} ${result.count} agentic-skills reference(s) at ${result.revision}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
