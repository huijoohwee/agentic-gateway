import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WHATSAPP_CLOUD_BASE_URL,
  WHATSAPP_CLOUD_HOST_ENV,
  buildWhatsAppCloudRequest,
  callWhatsAppCloudTool,
  projectWhatsAppCloudResponse,
} from '../connectors/whatsapp-cloud.mjs';

test('buildWhatsAppCloudRequest pins the host phone number for text sends', () => {
  const request = buildWhatsAppCloudRequest('messages/send_text', {
    to: '15551234567',
    text: 'Hello from agentic-gateway',
    preview_url: true,
  }, { phoneNumberId: '1234567890' });
  assert.equal(request.method, 'POST');
  assert.equal(request.url, new URL('1234567890/messages', WHATSAPP_CLOUD_BASE_URL).href);
  assert.deepEqual(request.headers.Authorization, { env: WHATSAPP_CLOUD_HOST_ENV.accessToken, scheme: 'Bearer' });
  assert.equal(request.body.messaging_product, 'whatsapp');
  assert.equal(request.body.to, '15551234567');
  assert.equal(request.body.text.body, 'Hello from agentic-gateway');
  assert.equal(request.body.text.preview_url, true);
});

test('template sends require exactly one recipient selector', () => {
  assert.throws(() => buildWhatsAppCloudRequest('messages/send_template', {
    to: '15551234567',
    recipient: 'business:user:123',
    template_name: 'hello_world',
    language_code: 'en_US',
  }, { phoneNumberId: '1234567890' }), { code: 'WHATSAPP_RECIPIENT_REQUIRED' });
});

test('phone number reads bind the business account and project list responses', () => {
  const request = buildWhatsAppCloudRequest('phone_numbers/get', {
    limit: 25,
    after: 'cursor-1',
  }, { businessAccountId: '9988776655' });
  assert.equal(request.method, 'GET');
  assert.equal(request.body, null);
  const url = new URL(request.url);
  assert.equal(url.pathname, '/v23.0/9988776655/phone_numbers');
  assert.equal(url.searchParams.get('limit'), '25');
  assert.equal(url.searchParams.get('after'), 'cursor-1');

  assert.deepEqual(projectWhatsAppCloudResponse('phone_numbers/get', {
    data: [{ id: '1', display_phone_number: '15551234567' }],
    paging: { cursors: { after: 'next-1' } },
  }), {
    provider: 'whatsapp-cloud',
    tool: 'phone_numbers/get',
    data: [{ id: '1', display_phone_number: '15551234567' }],
    paging: { cursors: { after: 'next-1' } },
  });
});

test('callWhatsAppCloudTool sends bounded requests and projects send results', async () => {
  const calls = [];
  const result = await callWhatsAppCloudTool({
    tool: 'messages/send_text',
    arguments: { to: '15551234567', text: 'Hi!' },
    accessToken: 'meta-access-token',
    phoneNumberId: '1234567890',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({
        messaging_product: 'whatsapp',
        contacts: [{ wa_id: '15551234567' }],
        messages: [{ id: 'wamid.123' }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, new URL('1234567890/messages', WHATSAPP_CLOUD_BASE_URL).href);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer meta-access-token');
  assert.equal(JSON.parse(calls[0].init.body).text.body, 'Hi!');
  assert.deepEqual(result, {
    provider: 'whatsapp-cloud',
    tool: 'messages/send_text',
    messagingProduct: 'whatsapp',
    contacts: [{ wa_id: '15551234567' }],
    messages: [{ id: 'wamid.123' }],
  });
});
