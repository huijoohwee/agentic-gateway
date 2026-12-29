import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WHATSAPP_INTERACTIVE_KINDS,
  WHATSAPP_MESSAGE_LIMITS,
  admitWhatsAppInteractive,
  admitWhatsAppRecipient,
} from 'agentic-gateway/connectors/whatsapp-interactive';
import { buildWhatsAppCloudRequest, callWhatsAppCloudTool, whatsappCloudWriteTools } from '../connectors/whatsapp-cloud.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';

const phone = { to: '15550100001' };
const scoped = { recipient: 'ZZ.13491208655302741918' };
const build = (tool, args) => buildWhatsAppCloudRequest(tool, args, { phoneNumberId: '100000000000001' }).body;
const x = length => 'x'.repeat(length);
const rows = count => Array.from({ length: count }, (_, index) => ({ id: `row-${index}`, title: `Row ${index}` }));
const buttons = count => Array.from({ length: count }, (_, index) => ({ id: `b-${index}`, title: `Button ${index}` }));

test('V13: every message kind is valid for a phone and for a business-scoped recipient', () => {
  const envelope = { messaging_product: 'whatsapp', recipient_type: 'individual' };
  for (const target of [phone, scoped]) {
    assert.deepEqual(build('messages/send_text', { ...target, text: 'One\r\nTwo\n\nThree' }), {
      ...envelope, type: 'text', ...target, text: { body: 'One\nTwo\n\nThree', preview_url: false },
    });
    assert.deepEqual(build('messages/send_buttons', {
      ...target, text: 'Choose\none', buttons: [{ id: 'pin', title: 'Share a pin' }, { id: 'ask', title: 'Ask a person' }], footer: 'Fictional',
    }), {
      ...envelope,
      type: 'interactive',
      ...target,
      interactive: {
        type: 'button',
        body: { text: 'Choose\none' },
        footer: { text: 'Fictional' },
        action: { buttons: [
          { type: 'reply', reply: { id: 'pin', title: 'Share a pin' } },
          { type: 'reply', reply: { id: 'ask', title: 'Ask a person' } },
        ] },
      },
    });
    assert.deepEqual(build('messages/send_list', {
      ...target,
      text: 'Two places',
      button: 'See places',
      rows: [{ id: 'p1', title: 'Tin Kettle', description: 'Cafe' }, { id: 'p2', title: 'Tin Kettle', description: null }],
      footer: null,
      reply_to_message_id: 'wamid.fixture',
    }), {
      ...envelope,
      type: 'interactive',
      ...target,
      context: { message_id: 'wamid.fixture' },
      interactive: {
        type: 'list',
        body: { text: 'Two places' },
        action: {
          button: 'See places',
          sections: [{ title: 'See places', rows: [{ id: 'p1', title: 'Tin Kettle', description: 'Cafe' }, { id: 'p2', title: 'Tin Kettle' }] }],
        },
      },
    });
    assert.deepEqual(build('messages/request_location', { ...target, text: 'Where are you?' }), {
      ...envelope,
      type: 'interactive',
      ...target,
      interactive: { type: 'location_request_message', body: { text: 'Where are you?' }, action: { name: 'send_location' } },
    });
  }
});

test('V13: each limit admits its exact value and refuses one more by field name, without the value', () => {
  const L = WHATSAPP_MESSAGE_LIMITS;
  const button = over => ({ text: 'x', buttons: [{ id: 'a', title: 'A', ...over }] });
  const list = (over = {}, row = {}) => ({ text: 'x', button: 'Open', rows: [{ id: 'a', title: 'A', ...row }], ...over });
  const cases = [
    ['messages/send_text', n => ({ text: x(n) }), L.text, 'text'],
    ['messages/send_buttons', n => ({ ...button(), text: x(n) }), L.buttonsText, 'text'],
    ['messages/send_buttons', n => button({ id: x(n) }), L.buttonId, 'buttons[0].id'],
    ['messages/send_buttons', n => button({ title: x(n) }), L.buttonTitle, 'buttons[0].title'],
    ['messages/send_buttons', n => ({ text: 'x', buttons: buttons(n) }), L.buttons, 'buttons'],
    ['messages/send_buttons', n => ({ ...button(), footer: x(n) }), L.footer, 'footer'],
    ['messages/send_list', n => list({ text: x(n) }), L.listText, 'text'],
    ['messages/send_list', n => list({ button: x(n) }), L.menuButton, 'button'],
    ['messages/send_list', n => list({ rows: rows(n) }), L.rows, 'rows'],
    ['messages/send_list', n => list({ footer: x(n) }), L.footer, 'footer'],
    ['messages/send_list', n => list({}, { id: x(n) }), L.rowId, 'rows[0].id'],
    ['messages/send_list', n => list({}, { title: x(n) }), L.rowTitle, 'rows[0].title'],
    ['messages/send_list', n => list({}, { description: x(n) }), L.rowDescription, 'rows[0].description'],
    ['messages/request_location', n => ({ text: x(n) }), L.locationRequestText, 'text'],
  ];
  assert.deepEqual(Object.values(L), [4096, 1024, 4096, 1024, 60, 3, 256, 20, 10, 200, 24, 72, 20]);
  for (const [tool, args, limit, field] of cases) {
    assert.ok(build(tool, { ...phone, ...args(limit) }), `${tool} ${field} at ${limit}`);
    assert.throws(() => build(tool, { ...phone, ...args(limit + 1) }), error => {
      assert.equal(error.field, field, tool);
      assert.equal(error.limit, limit, `${tool} ${field}`);
      assert.doesNotMatch(error.message, /xxxx/u);
      return true;
    });
  }
});

test('V13: malformed, repeated and unknown fields are refused by name', () => {
  const cases = [
    ['buttons', { text: 'x', buttons: [] }, 'buttons'],
    ['buttons', { text: ' ', buttons: buttons(1) }, 'text'],
    ['buttons', { text: 'x', buttons: [{ id: 'a', title: 'Two\nlines' }] }, 'buttons[0].title'],
    ['buttons', { text: 'x', buttons: [{ id: 'a', title: 'A' }, { id: 'a', title: 'B' }] }, 'buttons[1].id'],
    ['buttons', { text: 'x', buttons: [{ id: 'a', title: 'A' }, { id: 'b', title: 'A' }] }, 'buttons[1].title'],
    ['buttons', { text: 'x', buttons: [{ id: 'a', title: 'A', url: 'https://example.test' }] }, 'buttons[0].url'],
    ['list', { text: 'x', button: 'Open', rows: [{ id: 'a', title: 'A' }, { id: 'a', title: 'B' }] }, 'rows[1].id'],
    ['list', { text: 'x', rows: rows(1) }, 'button'],
    ['list', { text: 'x', button: 'Open', rows: rows(1), sections: [] }, 'sections'],
    ['location-request', { text: 'x', footer: 'y' }, 'footer'],
    ['location-request', { text: 'bell\u0007' }, 'text'],
    ['template', { text: 'x' }, 'kind'],
    ['toString', { text: 'x' }, 'kind'],
  ];
  for (const [kind, input, field] of cases) assert.throws(() => admitWhatsAppInteractive(kind, input), { field }, `${kind} ${field}`);
  assert.deepEqual(WHATSAPP_INTERACTIVE_KINDS, ['buttons', 'list', 'location-request']);
});

test('V13: a recipient is one phone number or one business-scoped ID', () => {
  assert.deepEqual(admitWhatsAppRecipient({ recipient: 'ZZ.ENT.11815799212886844830' }), { recipient: 'ZZ.ENT.11815799212886844830' });
  assert.deepEqual(admitWhatsAppRecipient({ recipient: 'business:user:123' }), { recipient: 'business:user:123' });
  for (const refused of [{}, { ...phone, ...scoped }]) {
    assert.throws(() => admitWhatsAppRecipient(refused), { code: 'WHATSAPP_RECIPIENT_REQUIRED' });
  }
  for (const refused of [{ to: 'ZZ.123456' }, { to: '+15550100001' }, { recipient: 'zz.123456' }, { recipient: 'ZZ.12 34' }, { recipient: `ZZ.${x(129)}` }, { recipient: 'ZZ.a.b.c' }]) {
    assert.throws(() => admitWhatsAppRecipient(refused), { code: 'WHATSAPP_INVALID_RECIPIENT' });
  }
});

test('interactive sends keep the shared send guard, and failed sends expose their HTTP status', async () => {
  for (const tool of ['messages/send_buttons', 'messages/send_list', 'messages/request_location']) assert.ok(whatsappCloudWriteTools.includes(tool));
  const server = createGatewayMcpServer({
    enableTier2: true,
    env: { WHATSAPP_CLOUD_ACCESS_TOKEN: 'throwaway' },
    fetchImpl: async () => assert.fail('no send without confirmation'),
  });
  await assert.rejects(server.callTool('gateway.whatsapp_cloud.send', {
    turnId: `turn_${'a'.repeat(32)}`, draft: { kind: 'location-request', text: 'Where?' },
  }), { code: 'WHATSAPP_SEND_CONFIRMATION_REQUIRED' });

  const fail = (status, body) => callWhatsAppCloudTool({
    tool: 'messages/send_text',
    arguments: { ...phone, text: 'x' },
    accessToken: 'throwaway',
    phoneNumberId: '1',
    fetchImpl: async () => new Response(body, { status }),
  });
  await assert.rejects(fail(400, '{"error":{"message":"refused"}}'), { code: 'WHATSAPP_UPSTREAM_ERROR', status: 400 });
  await assert.rejects(fail(502, '{}'), { code: 'WHATSAPP_UPSTREAM_HTTP_ERROR', status: 502 });
  await assert.rejects(fail(502, '<html>'), { status: 502 });
});
