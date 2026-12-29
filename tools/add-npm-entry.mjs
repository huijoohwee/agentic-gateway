// Release step: adds the npm entry to server.json once `npm publish` has succeeded.
// A committed entry would send MCP hosts to a name that anyone can still register.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

export function withNpmEntry(server, pkg, template = readJson(new URL('./npm-package-entry.json', import.meta.url))) {
  if (server.packages !== undefined) throw new Error('server.json already names a registry package');
  if (server.version !== pkg.version) throw new Error(`Version drift: package.json=${pkg.version}, server.json=${server.version}`);
  if (server.name !== pkg.mcpName) throw new Error(`package.json mcpName (${pkg.mcpName}) !== ${server.name}`);
  const { registryType, registryBaseUrl, ...launch } = template;
  return { ...server, packages: [{ registryType, registryBaseUrl, identifier: pkg.name, version: pkg.version, ...launch }] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const server = withNpmEntry(readJson('server.json'), readJson('package.json'));
  writeFileSync('server.json', `${JSON.stringify(server, null, 2)}\n`);
  console.log(`server.json names npm ${server.packages[0].identifier}@${server.packages[0].version}`);
}
