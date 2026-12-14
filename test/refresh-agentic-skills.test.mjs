import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { updateAgenticSkillsPin } from '../tools/refresh-agentic-skills.mjs';

const bytes = text => Buffer.from(text);
const sha256 = value => createHash('sha256').update(value).digest('hex');
function skill(id, content) {
  const body = bytes(content);
  return { id, description: `${id} skill`, path: `skills/${id}/SKILL.md`, sizeBytes: body.length, sha256: sha256(body) };
}
function catalog(skills) { return { schema: 'agentic-skills/catalog/v1', version: '0.1.0', skills }; }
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
