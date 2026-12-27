import test from 'node:test';
import assert from 'node:assert/strict';
import manifest from '../package.json' with { type: 'json' };
import profiles from '../connectors/profiles.json' with { type: 'json' };
import plugin from '../plugins/agentic-gateway/plugin.json' with { type: 'json' };
import { buildIntegrationCatalog, GATEWAY_INTEGRATION_CATALOG as catalog, selectIntegrationCatalog } from '../integration-catalog.mjs';

test('catalog projects the published owners without duplicate entries', () => {
  assert.equal(new Set(catalog.map(entry => entry.id)).size, catalog.length);
  for (const profile of profiles) assert.ok(catalog.some(entry => entry.id === 'capability:' + profile.id));
  for (const [key, target] of Object.entries(manifest.exports)) {
    if ((key.startsWith('./connectors/') || key.startsWith('./mcp/')) && typeof target === 'object' && target.default?.endsWith('.mjs')) {
      const entry = catalog.find(item => item.id === 'module:' + key);
      assert.ok(entry);
      if (target.types?.endsWith('.d.mts')) assert.ok(entry.facets.includes('sdk'));
    }
  }
  assert.ok(catalog.some(entry => entry.id === 'plugin:' + plugin.name && entry.facets.includes('plugins')));
  assert.ok(Object.isFrozen(catalog) && catalog.every(entry => Object.isFrozen(entry.facets)));
});

test('facets and search use the same projection', () => {
  assert.ok(selectIntegrationCatalog('commerce', 'hitpay').some(entry => entry.id === 'capability:commerce/hitpay'));
  assert.ok(selectIntegrationCatalog('mcp').every(entry => entry.facets.includes('mcp')));
  assert.equal(selectIntegrationCatalog('api', 'no-such-integration').length, 0);
  assert.throws(() => buildIntegrationCatalog(manifest, [profiles[0], profiles[0]], plugin), /Duplicate/);
});
