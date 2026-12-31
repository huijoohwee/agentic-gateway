// Serves Gateway's own skills over MCP, so a host that connects only this server also gets the guide to its tools.
// Specification: https://modelcontextprotocol.io/extensions/skills/overview
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { enforceWireCap, invalidParams } from './schemas.mjs';

export const SKILLS_EXTENSION = 'io.modelcontextprotocol/skills';
const SKILLS_ROOT = new URL('../skills/', import.meta.url);

// A skill is served only beside the tool it explains.
const SKILL_TOOLS = Object.freeze({
  'gateway-mcp': 'gateway.references.list',
  'open-data-research': 'gateway.open_data.catalog',
  'table-analysis': 'gateway.tables.query',
});

// Gateway's skills keep each frontmatter value on one line as plain text; a test holds them to it.
function readFrontmatter(text) {
  const [, block] = /^---\n([\s\S]*?)\n---\n/.exec(text);
  return Object.fromEntries(block.split('\n').map(line => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()]));
}

async function loadSkill(name) {
  const folder = new URL(`${name}/`, SKILLS_ROOT);
  const paths = (await readdir(folder, { recursive: true })).filter(path => path.endsWith('.md')).map(path => path.replaceAll('\\', '/')).sort();
  const files = await Promise.all(paths.map(async path => ({ uri: `skill://${name}/${path}`, bytes: await readFile(new URL(path, folder)) })));
  const main = files.find(file => file.uri === `skill://${name}/SKILL.md`);
  return {
    files,
    entry: {
      uri: main.uri,
      frontmatter: readFrontmatter(main.bytes.toString('utf8')),
      resources: files.map(({ uri, bytes }) => ({ uri, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, size: bytes.byteLength })),
    },
  };
}

/** Returns null when none of the offered tools has a skill. */
export function createGatewaySkillStore(toolNames) {
  const names = Object.keys(SKILL_TOOLS).filter(name => toolNames.includes(SKILL_TOOLS[name]));
  if (!names.length) return null;
  const load = uri => {
    const name = names.find(item => typeof uri === 'string' && uri.startsWith(`skill://${item}/`));
    if (!name) throw invalidParams('Unknown skill URI', { code: 'UNKNOWN_SKILL' });
    return loadSkill(name);
  };
  return Object.freeze({
    list: async () => (await Promise.all(names.map(loadSkill))).map(({ entry }) => entry),
    async get(uri) {
      const { entry } = await load(uri);
      if (entry.uri !== uri) throw invalidParams('Unknown skill URI', { code: 'UNKNOWN_SKILL' });
      return entry;
    },
    async read(uri) {
      const file = (await load(uri)).files.find(item => item.uri === uri);
      if (!file) throw invalidParams('Unknown skill URI', { code: 'UNKNOWN_SKILL' });
      return { contents: [{ uri, mimeType: 'text/markdown', text: enforceWireCap(file.bytes.toString('utf8'), uri) }] };
    },
  });
}
