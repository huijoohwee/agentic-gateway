import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const ownerName = 'agentic-skills';
const revisionPattern = /^[a-f0-9]{40}$/u;
const contentIdPattern = /^[a-z][a-z0-9-]{0,62}$/u;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, fields) => isRecord(value) && Object.keys(value).sort().join() === [...fields].sort().join();

export function updateAgenticSkillsPin({ owners, catalog, agentsCatalog = null, revision, readSource }) {
  if (!isRecord(owners) || !revisionPattern.test(revision ?? '') || typeof readSource !== 'function') {
    throw new TypeError('A valid owners object, source revision, and source reader are required');
  }
  const { entries } = projectPortableCatalogs({ catalog, agentsCatalog, readSource });
  return { ...owners, [ownerName]: { revision, entries } };
}

export function projectPortableCatalogs({ catalog, agentsCatalog = null, readSource }) {
  if (!exactKeys(catalog, ['schema', 'version', 'skills']) || catalog.schema !== 'agentic-skills/catalog/v1'
    || !/^\d+\.\d+\.\d+$/u.test(catalog.version ?? '') || !Array.isArray(catalog.skills) || !catalog.skills.length) {
    throw new TypeError('Unsupported agentic-skills catalog');
  }
  const ids = new Set(), paths = new Set();
  const skills = catalog.skills.map(skill => {
    const { id, description, path, sizeBytes, sha256 } = skill ?? {};
    if (typeof id !== 'string' || !contentIdPattern.test(id) || path !== `skills/${id}/SKILL.md`
      || !exactKeys(skill, ['id', 'description', 'path', 'sizeBytes', 'sha256'])
      || typeof description !== 'string' || !description.trim()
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
  const dependencies = [];
  const agents = agentsCatalog === null ? [] : (() => {
    if (!exactKeys(agentsCatalog, ['schema', 'version', 'agents']) || agentsCatalog.schema !== 'agentic-skills/agents/v1'
      || !/^\d+\.\d+\.\d+$/u.test(agentsCatalog.version ?? '') || !Array.isArray(agentsCatalog.agents)
      || !agentsCatalog.agents.length) {
      throw new TypeError('Unsupported agentic-skills agent catalog');
    }
    const agentIds = new Set(), agentPaths = new Set();
    return agentsCatalog.agents.map(agent => {
      const { id, description, path, sizeBytes, sha256, skills: skillIds } = agent ?? {};
      if (typeof id !== 'string' || !contentIdPattern.test(id) || path !== `agents/${id}/AGENT.md`
        || !exactKeys(agent, ['id', 'description', 'path', 'sizeBytes', 'sha256', 'skills'])
        || typeof description !== 'string' || !description.trim()
        || agentIds.has(id) || agentPaths.has(path) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1
        || sizeBytes >= 8192 || !/^[a-f0-9]{64}$/u.test(sha256 ?? '')
        || !Array.isArray(skillIds) || skillIds.length < 1 || skillIds.length > 32
        || new Set(skillIds).size !== skillIds.length
        || skillIds.some(skillId => !ids.has(skillId))) {
        throw new TypeError(`Invalid or duplicate catalog agent: ${id ?? '<missing>'}`);
      }
      agentIds.add(id);
      agentPaths.add(path);
      const bytes = readSource(path);
      if (!Buffer.isBuffer(bytes) || bytes.length !== sizeBytes || digest(bytes) !== sha256) {
        throw new Error(`Source bytes do not match the agent catalog: ${path}`);
      }
      for (const skill of skillIds) dependencies.push({ agent: `agent/${id}`, skill: `skill/${skill}` });
      return { id: `agent/${id}`, path };
    });
  })();
  return { entries: [...skills, ...agents], dependencies };
}

function git(repository, ...args) {
  return execFileSync('git', ['-C', repository, ...args], { encoding: 'buffer', maxBuffer: 512_000 });
}

function sourceObject(repository, revision, path) {
  const mode = git(repository, 'ls-tree', '--format=%(objectmode) %(objecttype)', revision, '--', path).toString().trim();
  if (mode !== '100644 blob') throw new Error(`Pinned source must be a regular Git file: ${path}`);
  return git(repository, 'show', `${revision}:${path}`);
}

export function readPortableCatalogs(sourceRoot, revision) {
  const parseCanonicalCatalog = (path, bytes) => {
    if (bytes.length > 256 * 1024) throw new Error(`Oversized catalog: ${path}`);
    const value = JSON.parse(bytes.toString('utf8'));
    if (!Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8').equals(bytes)) {
      throw new Error(`Pinned catalog is not canonical JSON: ${path}`);
    }
    return value;
  };
  const catalog = parseCanonicalCatalog('catalog/skills.json', sourceObject(sourceRoot, revision, 'catalog/skills.json'));
  const agentCatalogMode = git(sourceRoot, 'ls-tree', '--format=%(objectmode) %(objecttype)', revision,
    '--', 'catalog/agents.json').toString().trim();
  const agentsCatalog = agentCatalogMode === '' ? null
    : agentCatalogMode === '100644 blob'
      ? parseCanonicalCatalog('catalog/agents.json', sourceObject(sourceRoot, revision, 'catalog/agents.json'))
      : (() => { throw new Error('Pinned agent catalog must be a regular Git file'); })();
  return { catalog, agentsCatalog };
}

export function refreshFromGit({ gatewayRoot, sourceRepository, revision }) {
  if (!revisionPattern.test(revision ?? '')) throw new TypeError('revision must be a full commit SHA');
  const sourceRoot = realpathSync(sourceRepository);
  const top = realpathSync(git(sourceRoot, 'rev-parse', '--show-toplevel').toString().trim());
  if (top !== sourceRoot) throw new Error('Source repository must be a canonical checkout root');
  const origin = git(sourceRoot, 'config', '--get', 'remote.origin.url').toString().trim()
    .replace(/^git@github\.com:/u, 'github.com/').replace(/^https:\/\/github\.com\//u, 'github.com/')
    .replace(/\.git$/u, '').toLowerCase();
  if (origin !== 'github.com/huijoohwee/agentic-skills') throw new Error('Source repository identity is not agentic-skills');
  const verified = git(sourceRoot, 'rev-parse', '--verify', `${revision}^{commit}`).toString().trim();
  if (verified !== revision) throw new Error('Source revision did not resolve exactly');
  try {
    git(sourceRoot, 'merge-base', '--is-ancestor', revision, 'HEAD');
  } catch {
    throw new Error('Source revision is not in the checked out protected portable-content history');
  }
  const { catalog, agentsCatalog } = readPortableCatalogs(sourceRoot, revision);
  const ownersPath = resolve(gatewayRoot, 'references/owners.json');
  const priorText = readFileSync(ownersPath, 'utf8');
  const owners = JSON.parse(priorText);
  const updated = updateAgenticSkillsPin({ owners, catalog, agentsCatalog, revision,
    readSource: path => sourceObject(sourceRoot, revision, path) });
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
  console.log(`${result.changed ? 'Updated' : 'Already current'} ${result.count} portable reference(s) at ${result.revision}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
