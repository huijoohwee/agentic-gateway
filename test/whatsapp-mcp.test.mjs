import test from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayMcpServer } from '../mcp/server.mjs';

test('shared MCP registry lists WhatsApp Cloud describe/build tools by default', () => {
  const server = createGatewayMcpServer();
  const names = server.listTools().map(tool => tool.name);
  assert.ok(names.includes('gateway.whatsapp_cloud.describe'));
  assert.ok(names.includes('gateway.whatsapp_cloud.build_request'));
  assert.ok(!names.includes('gateway.whatsapp_cloud.call'));
});

test('Tier2 shared MCP registry lists WhatsApp Cloud call tool when enabled', () => {
  const server = createGatewayMcpServer({ enableTier2: true });
  const names = server.listTools().map(tool => tool.name);
  assert.ok(names.includes('gateway.whatsapp_cloud.call'));
});

test('shared MCP build_request projects a host-bound WhatsApp send request', async () => {
  const server = createGatewayMcpServer();
  const result = await server.callTool('gateway.whatsapp_cloud.build_request', {
    tool: 'messages/send_text',
    arguments: { to: '15551234567', text: 'Hello from MCP' },
    phoneNumberId: '1234567890',
  });
  assert.equal(result.networkDispatched, false);
  assert.equal(result.request.provider, 'whatsapp-cloud');
  assert.equal(result.request.method, 'POST');
  assert.equal(result.request.phoneNumberId, '1234567890');
  assert.equal(result.request.body.text.body, 'Hello from MCP');
});

test('shared MCP call tool enforces confirmation for WhatsApp sends and can execute reads', async () => {
  const calls = [];
  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {
      WHATSAPP_CLOUD_ACCESS_TOKEN: 'meta-access-token',
      WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID: '9988776655',
    },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({
        data: [{ id: '1234567890', display_phone_number: '15551234567' }],
        paging: { cursors: { after: 'cursor-1' } },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });

  await assert.rejects(server.callTool('gateway.whatsapp_cloud.call', {
    tool: 'messages/send_text',
    arguments: { to: '15551234567', text: 'Hello from MCP' },
  }), { code: 'WHATSAPP_SEND_CONFIRMATION_REQUIRED' });

  const readResult = await server.callTool('gateway.whatsapp_cloud.call', {
    tool: 'phone_numbers/get',
    arguments: { limit: 1 },
  });
  assert.equal(readResult.provider, 'whatsapp-cloud');
  assert.equal(readResult.tool, 'phone_numbers/get');
  assert.equal(readResult.data[0].display_phone_number, '15551234567');
  assert.equal(calls.length, 1);
});
