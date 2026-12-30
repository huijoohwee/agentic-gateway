import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMMERCE_JSON_MAX_BYTES, COMMERCE_PROTOCOL_RELEASES, canonicalCommerceJson, digestCommerceJson,
  projectCommerceResponse,
} from '../connectors/commerce-interoperability.mjs';
import {
  buildUcpCheckoutRequest, inspectUcpProfile,
} from '../connectors/ucp-commerce.mjs';
import {
  buildAcpCheckoutRequest, inspectAcpEndpoint,
} from '../connectors/acp-commerce.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';

const UCP_VERSION = '2026-08-25';
const ACP_VERSION = '2026-04-17';
const UCP_PROFILE = {
  ucp: {
    version: UCP_VERSION,
    services: { 'dev.ucp.shopping': [{ version: UCP_VERSION, transport: 'rest', endpoint: 'https://shop.example/ucp' }] },
    capabilities: { 'dev.ucp.shopping.checkout': [{ version: UCP_VERSION }] },
  },
};

test('bounded canonical commerce JSON rejects oversized and cyclic values', async () => {
  assert.equal(canonicalCommerceJson({ z: 1, a: 'x' }), '{"a":"x","z":1}');
  assert.equal(await digestCommerceJson({ a: 1, b: 2 }), await digestCommerceJson({ b: 2, a: 1 }));
  assert.throws(() => canonicalCommerceJson({ value: 'x'.repeat(COMMERCE_JSON_MAX_BYTES) }), { code: 'COMMERCE_JSON_TOO_LARGE' });
  assert.throws(() => canonicalCommerceJson({ value: Number.MAX_SAFE_INTEGER + 1 }), { code: 'COMMERCE_JSON_UNSAFE_INTEGER' });
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => canonicalCommerceJson(cyclic), { code: 'INVALID_COMMERCE_JSON' });
});

test('UCP inspection and checkout request stay pinned, bounded, and offline', async () => {
  const inspected = await inspectUcpProfile(UCP_PROFILE);
  assert.equal(inspected.authority, false);
  assert.equal(inspected.networkDispatched, false);
  assert.equal(inspected.protocolVersion, UCP_VERSION);
  assert.equal(inspected.protocolSpecRevision, COMMERCE_PROTOCOL_RELEASES.ucp.sourceRevision);
  assert.equal(inspected.protocolSpecDigest, COMMERCE_PROTOCOL_RELEASES.ucp.sourceDigest);
  assert.equal(inspected.endpoint, 'https://shop.example/ucp');
  assert.deepEqual(inspected.operations, ['create', 'get', 'update']);

  const request = await buildUcpCheckoutRequest({
    profile: UCP_PROFILE, operation: 'create', agentProfileUrl: 'https://agent.example/profile',
    idempotencyKey: 'checkout-001', body: { currency: 'USD', line_items: [{ quantity: 1 }] },
  });
  assert.equal(request.method, 'POST');
  assert.equal(request.url, 'https://shop.example/ucp/checkout-sessions');
  assert.equal(request.headers['Idempotency-Key'], 'checkout-001');
  assert.match(request.headers['UCP-Agent'], /agent\.example\/profile/u);
  assert.equal(request.dispatchReady, false);
  assert.equal(request.protocolSpecRevision, COMMERCE_PROTOCOL_RELEASES.ucp.sourceRevision);
  assert.equal(request.networkDispatched, false);
  await assert.rejects(buildUcpCheckoutRequest({
    profile: { ...UCP_PROFILE, ucp: { ...UCP_PROFILE.ucp, version: 'future' } },
    operation: 'get', sessionId: 'c1', agentProfileUrl: 'https://agent.example/profile',
  }), { code: 'UCP_VERSION_UNSUPPORTED' });
  await assert.rejects(buildUcpCheckoutRequest({
    profile: UCP_PROFILE, operation: 'update', sessionId: 'c1', agentProfileUrl: 'https://agent.example/profile',
    idempotencyKey: 'unsafe\r\nheader', body: {},
  }), { code: 'UCP_IDEMPOTENCY_KEY_REQUIRED' });
});

test('ACP inspection and update use the released endpoint and POST contract', async () => {
  const inspected = inspectAcpEndpoint({ endpoint: 'https://merchant.example/commerce', apiVersion: ACP_VERSION });
  assert.equal(inspected.authority, false);
  assert.equal(inspected.discovery, 'explicit-merchant-configuration');
  assert.equal(inspected.protocolVersion, ACP_VERSION);
  assert.equal(inspected.protocolSpecRevision, COMMERCE_PROTOCOL_RELEASES.acp.sourceRevision);
  assert.equal(inspected.protocolSpecDigest, COMMERCE_PROTOCOL_RELEASES.acp.sourceDigest);

  const request = await buildAcpCheckoutRequest({
    endpoint: 'https://merchant.example/commerce', operation: 'update', sessionId: 'cs_1',
    idempotencyKey: 'update-001', body: { buyer: { email: 'buyer@example.test' } },
  });
  assert.equal(request.method, 'POST');
  assert.equal(request.url, 'https://merchant.example/commerce/checkout_sessions/cs_1');
  assert.equal(request.headers['API-Version'], ACP_VERSION);
  assert.equal(request.headers['Idempotency-Key'], 'update-001');
  assert.equal(request.dispatchReady, false);
  assert.equal(request.protocolSpecRevision, COMMERCE_PROTOCOL_RELEASES.acp.sourceRevision);
  assert.equal(request.networkDispatched, false);
  assert.throws(() => inspectAcpEndpoint({ endpoint: 'http://merchant.example' }), { code: 'ACP_HTTPS_ENDPOINT_REQUIRED' });
  await assert.rejects(buildAcpCheckoutRequest({
    endpoint: 'https://merchant.example', operation: 'create', body: {},
  }), { code: 'ACP_IDEMPOTENCY_KEY_REQUIRED' });
});

test('response projection limits handoff to allowlisted HTTPS origins and exposes only provenance', async () => {
  const projected = await projectCommerceResponse({
    protocol: 'ucp', version: UCP_VERSION,
    response: { id: 'checkout-1', status: 'ready', continue_url: 'https://shop.example/pay?session=1', secret: 'omit-me' },
    allowedOrigins: ['https://shop.example'],
  });
  assert.equal(projected.authority, false);
  assert.equal(projected.networkDispatched, false);
  assert.equal(projected.paymentOrSettlementAuthority, false);
  assert.equal(projected.protocolSpecRevision, COMMERCE_PROTOCOL_RELEASES.ucp.sourceRevision);
  assert.equal(projected.protocolSpecDigest, COMMERCE_PROTOCOL_RELEASES.ucp.sourceDigest);
  assert.equal(projected.handoff.eligible, true);
  assert.equal(projected.handoff.humanClickRequired, true);
  assert.equal(projected.continueUrl, 'https://shop.example/pay?session=1');
  assert.equal(Object.hasOwn(projected, 'secret'), false);
  assert.match(projected.responseDigest, /^[a-f0-9]{64}$/u);

  const rejected = await projectCommerceResponse({
    protocol: 'acp', version: ACP_VERSION,
    response: { id: 'cs_1', status: 'open', continue_url: 'https://attacker.example/collect' },
    allowedOrigins: ['https://merchant.example'],
  });
  assert.equal(rejected.handoff.eligible, false);
  assert.equal(rejected.continueUrl, undefined);
  assert.deepEqual(rejected.losses, ['continue_url_origin_not_allowlisted']);
  await assert.rejects(projectCommerceResponse({
    protocol: 'ucp', version: 'future', response: {}, allowedOrigins: [],
  }), { code: 'COMMERCE_PROTOCOL_VERSION_MISMATCH' });
  await assert.rejects(projectCommerceResponse({
    protocol: 'ucp', version: UCP_VERSION, response: {},
    allowedOrigins: Array.from({ length: 9 }, (_, index) => `https://shop${index}.example`),
  }), { code: 'COMMERCE_ORIGIN_ALLOWLIST_INVALID' });
});

test('Commerce MCP profile exposes only bounded offline protocol tools', async () => {
  const server = createGatewayMcpServer({ profile: 'commerce' });
  const tools = server.listTools();
  const names = tools.map(tool => tool.name);
  assert.ok(names.includes('gateway.commerce.protocol.inspect'));
  assert.ok(names.includes('gateway.commerce.checkout.build_request'));
  assert.ok(names.includes('gateway.commerce.checkout.project_handoff'));
  assert.ok(names.includes('gateway.commerce.directory.inspect'));
  assert.ok(names.every(name => name.startsWith('gateway.profiles.') || name === 'gateway.tools.recommend' || name.startsWith('gateway.commerce.')));
  for (const tool of tools.filter(item => item.name.startsWith('gateway.commerce.'))) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.annotations.openWorldHint, false);
    assert.equal(tool.inputSchema.additionalProperties, false);
  }

  const descriptor = await server.callTool('gateway.commerce.checkout.build_request', {
    protocol: 'acp', merchantServiceUrl: 'https://merchant.example', operation: 'create',
    idempotencyKey: 'mcp-001', body: { currency: 'USD' },
  });
  assert.equal(descriptor.networkDispatched, false);
  assert.equal(descriptor.dispatchReady, false);
  assert.equal(descriptor.method, 'POST');
});
