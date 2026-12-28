import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { projectPortableCatalogs, refreshFromGit, updateAgenticSkillsPin } from '../tools/refresh-agentic-skills.mjs';

const bytes = text => Buffer.from(text);
const sha256 = value => createHash('sha256').update(value).digest('hex');
function skill(id, content) {
  const body = bytes(content);
  return { id, description: `${id} skill`, path: `skills/${id}/SKILL.md`, sizeBytes: body.length, sha256: sha256(body) };
}
function catalog(skills) { return { schema: 'agentic-skills/catalog/v1', version: '0.1.0', skills }; }
function agent(id, content, skills = ['code-review']) {
  const body = bytes(content);
  return { id, description: `${id} agent`, path: `agents/${id}/AGENT.md`, sizeBytes: body.length,
    sha256: sha256(body), skills };
}
function agentsCatalog(agents) { return { schema: 'agentic-skills/agents/v1', version: '0.1.0', agents }; }
function apply(skills, source, revision = '1'.repeat(40), owners = { 'agentic-os': { revision: '2'.repeat(40), entries: [] } }) {
  return updateAgenticSkillsPin({ owners, catalog: catalog(skills), revision, readSource: path => source[path] });
}

test('projects every catalog skill to its stable Gateway reference id', () => {
  const code = skill('code-review', 'review body');
  const docs = skill('docs-check', 'docs body');
  const result = apply([code, docs], {
    [code.path]: bytes('review body'), [docs.path]: bytes('docs body'),
  });
  assert.deepEqual(result['agentic-skills'], {
    revision: '1'.repeat(40),
    entries: [
      { id: 'skill/code-review', path: code.path },
      { id: 'skill/docs-check', path: docs.path },
    ],
  });
  assert.deepEqual(result['agentic-os'], { revision: '2'.repeat(40), entries: [] });
});

test('removes absent skills and remains byte-stable on a repeated refresh', () => {
  const retained = skill('code-review', 'review body');
  const result = apply([retained], { [retained.path]: bytes('review body') }, '3'.repeat(40), {
    'agentic-os': { revision: '2'.repeat(40), entries: [] },
    'agentic-skills': { revision: '0'.repeat(40), entries: [{ id: 'skill/removed', path: 'skills/removed/SKILL.md' }] },
  });
  const repeated = apply([retained], { [retained.path]: bytes('review body') }, '3'.repeat(40), result);
  assert.deepEqual(repeated, result);
  assert.deepEqual(result['agentic-skills'].entries, [{ id: 'skill/code-review', path: retained.path }]);
});

test('rejects invalid revisions, unsafe paths, duplicate ids, and digest drift', () => {
  const first = skill('code-review', 'review body');
  const second = skill('docs-check', 'docs body');
  const sources = { [first.path]: bytes('review body'), [second.path]: bytes('docs body') };
  assert.throws(() => apply([first], sources, 'bad'), /revision/u);
  assert.throws(() => apply([{ ...first, path: '../SKILL.md' }], sources), /Invalid/u);
  assert.throws(() => apply([first, first], sources), /duplicate/u);
  assert.throws(() => apply([{ ...first, sha256: '0'.repeat(64) }], sources), /do not match/u);
});

test('projects agent definitions and preserves exact skill references', () => {
  const procedure = skill('code-review', 'procedure');
  const role = agent('code-reviewer', 'role');
  const result = updateAgenticSkillsPin({
    owners: { 'agentic-os': { revision: '2'.repeat(40), entries: [] } },
    catalog: catalog([procedure]), agentsCatalog: agentsCatalog([role]), revision: '3'.repeat(40),
    readSource: path => ({ [procedure.path]: bytes('procedure'), [role.path]: bytes('role') })[path],
  });
  assert.deepEqual(result['agentic-skills'].entries, [
    { id: 'skill/code-review', path: procedure.path },
    { id: 'agent/code-reviewer', path: role.path },
  ]);
  assert.throws(() => updateAgenticSkillsPin({
    owners: {}, catalog: catalog([procedure]), agentsCatalog: agentsCatalog([{ ...role, skills: ['missing'] }]),
    revision: '3'.repeat(40),
    readSource: path => ({ [procedure.path]: bytes('procedure'), [role.path]: bytes('role') })[path],
  }), /Invalid or duplicate catalog agent/u);
});

test('builds role links only from verified source catalogs and enforces the portable bounds', () => {
  const a = skill('code-review', 'procedure'), b = skill('review-plan', 'plan');
  const role = agent('reviewer', 'role', [a.id, b.id]);
  const inputs = { catalog: catalog([a, b]), agentsCatalog: agentsCatalog([role]),
    readSource: path => ({ [a.path]: bytes('procedure'), [b.path]: bytes('plan'), [role.path]: bytes('role') })[path] };
  const projection = projectPortableCatalogs(inputs);
  assert.deepEqual(projection.dependencies, [
    { agent: 'agent/reviewer', skill: 'skill/code-review' },
    { agent: 'agent/reviewer', skill: 'skill/review-plan' },
  ]);
  assert.deepEqual(projectPortableCatalogs({ ...inputs, agentsCatalog: null }).dependencies, []);
  for (const skills of [[], [a.id, a.id], ['absent'], Array.from({ length: 33 }, (_, i) => 'test-' + i)]) {
    assert.throws(() => projectPortableCatalogs({ ...inputs, agentsCatalog: agentsCatalog([{ ...role, skills }]) }),
      /Invalid or duplicate catalog agent/u);
  }
  assert.throws(() => projectPortableCatalogs({ ...inputs,
    readSource: path => path === role.path ? bytes('fake') : inputs.readSource(path) }), /do not match/u);
});

test('reads portable catalogs and bodies from one exact protected Git revision', () => {
  const root = mkdtempSync(join(tmpdir(), 'gateway-agentic-skills-refresh-'));
  const source = join(root, 'source');
  const gateway = join(root, 'gateway');
  const run = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  try {
    mkdirSync(source, { recursive: true });
    mkdirSync(join(gateway, 'references'), { recursive: true });
    run(root, 'init', '-b', 'main', source);
    run(source, 'config', 'user.name', 'Test');
    run(source, 'config', 'user.email', 'test@example.invalid');
    run(source, 'remote', 'add', 'origin', 'https://github.com/huijoohwee/agentic-skills.git');
    const procedure = 'procedure bytes';
    const role = 'role bytes';
    const skillRow = skill('code-review', procedure);
    const agentRow = agent('code-reviewer', role);
    mkdirSync(join(source, 'catalog'), { recursive: true });
    mkdirSync(join(source, skillRow.path, '..'), { recursive: true });
    mkdirSync(join(source, agentRow.path, '..'), { recursive: true });
    writeFileSync(join(source, skillRow.path), procedure);
    writeFileSync(join(source, agentRow.path), role);
    writeFileSync(join(source, 'catalog/skills.json'), `${JSON.stringify(catalog([skillRow]), null, 2)}\n`);
    writeFileSync(join(source, 'catalog/agents.json'), `${JSON.stringify(agentsCatalog([agentRow]), null, 2)}\n`);
    run(source, 'add', '.');
    run(source, 'commit', '-m', 'fixture');
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
    const priorOwners = { 'agentic-os': { revision: '2'.repeat(40), entries: [] },
      'agentic-skills': { revision: '0'.repeat(40), entries: [] } };
    writeFileSync(join(gateway, 'references/owners.json'), `${JSON.stringify(priorOwners, null, 2)}\n`);
    const first = refreshFromGit({ gatewayRoot: gateway, sourceRepository: source, revision });
    assert.equal(first.changed, true);
    assert.equal(first.count, 2);
    const owners = JSON.parse(readFileSync(join(gateway, 'references/owners.json'), 'utf8'));
    assert.deepEqual(owners['agentic-skills'], { revision, entries: [
      { id: 'skill/code-review', path: skillRow.path }, { id: 'agent/code-reviewer', path: agentRow.path },
    ] });
    assert.deepEqual(owners['agentic-os'], priorOwners['agentic-os']);
    assert.equal(refreshFromGit({ gatewayRoot: gateway, sourceRepository: source, revision }).changed, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
