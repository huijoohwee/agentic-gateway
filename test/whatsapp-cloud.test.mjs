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

test('V5: phone number reads ask for connection and verification status', () => {
  const request = buildWhatsAppCloudRequest('phone_numbers/get', {}, { businessAccountId: '9988776655' });
  assert.equal(new URL(request.url).searchParams.get('fields'),
    'id,display_phone_number,verified_name,quality_rating,status,code_verification_status');
});

test('V6: a template name returns only exact matches and keeps the page cursor', async () => {
  const urls = [];
  const list = args => callWhatsAppCloudTool({
    tool: 'templates/list', arguments: args, accessToken: 'throwaway', businessAccountId: '9988776655',
    fetchImpl: async url => {
      urls.push(new URL(url));
      return Response.json({ data: [{ name: 'order_update' }, { name: 'order_update_v2' }], paging: { cursors: { after: 'next' } } });
    },
  });
  const all = await list({});
  const one = await list({ name: 'order_update' });
  assert.equal(urls[0].searchParams.has('name'), false);
  assert.equal(urls[1].searchParams.get('name'), 'order_update');
  assert.deepEqual(one.data, [{ name: 'order_update' }]);
  assert.deepEqual(one.paging, all.paging);
  assert.equal(all.data.length, 2);
  for (const name of ['', 'Order', 'order update', 'x'.repeat(513), 7, null]) {
    await assert.rejects(list({ name }), { code: 'WHATSAPP_INVALID_TEMPLATE' });
  }
  assert.equal(urls.length, 2);
});

test('the host token never reaches a caller, in a page link or in an error', async () => {
  const token = 'EAAG-throwaway-host-token';
  const call = (accessToken, body, status = 200) => callWhatsAppCloudTool({
    tool: 'templates/list', accessToken, businessAccountId: '9988776655', fetchImpl: async () => new Response(body, { status }),
  });
  // An encoder may escape any character in its JSON.
  const escaped = json => json.replaceAll('%7C', '\\u00257C').replaceAll('|', '\\u007C').replaceAll('/', '\\/');
  for (const accessToken of [token, `"${token}"`, '1234567890|throwaway-app-secret', 'EAAG/throwaway+token=']) {
    const encoded = encodeURIComponent(accessToken);
    const next = `https://graph.facebook.com/v23.0/9988776655/message_templates?access_token=${encoded}&limit=25&after=QVFI`;
    const list = JSON.stringify({ data: [{ name: 'order_update' }], paging: { cursors: { after: 'QVFI' }, next } });
    const error = JSON.stringify({ error: { message: `Malformed access token ${accessToken}` } });
    for (const form of [json => json, escaped]) {
      const page = await call(`${accessToken}\n`, form(list));
      assert.deepEqual([page.data, page.paging.cursors.after], [[{ name: 'order_update' }], 'QVFI']);
      assert.equal(new URL(page.paging.next).searchParams.get('after'), 'QVFI', 'the link still says that another page exists');
      const refused = await call(accessToken, form(error), 400).catch(failure => failure);
      assert.deepEqual([refused.code, refused.status], ['WHATSAPP_UPSTREAM_ERROR', 400]);
      for (const visible of [page.paging.next, refused.message]) {
        assert.ok(!visible.includes(accessToken) && !visible.includes(encoded), visible);
      }
    }
  }
  // An answer nested too deeply to be searched is dropped, not passed on unsearched.
  const deep = `{"error":{"message":"Bad token ${token}"},"x":${'['.repeat(20_000)}${']'.repeat(20_000)}}`;
  await assert.rejects(call(token, deep, 400), { code: 'WHATSAPP_INVALID_RESPONSE', status: 400, message: 'Response is not valid JSON' });
  // Only values are searched, so a short token cannot damage the answer around it.
  assert.deepEqual((await call('a', '{"data":[{"name":"b"}]}')).data, [{ name: 'b' }]);
});

test('a host token that a header cannot carry is refused by name before any request', async () => {
  const send = accessToken => {
    const sent = [];
    return callWhatsAppCloudTool({
      tool: 'phone_numbers/get', accessToken, businessAccountId: '9988776655',
      fetchImpl: async (url, init) => { sent.push(init.headers.Authorization); return Response.json({ data: [] }); },
    }).then(() => sent, error => { assert.equal(sent.length, 0); return error; });
  };
  // `fetch` repeats a header it cannot send in its error, so these must not get that far.
  for (const token of ['EAAG-first\nEAAG-second', 'EAAG-first\r\nEAAG-second', 'EAAG\u0000throwaway', 'EAAG throwaway']) {
    const refused = await send(token);
    assert.equal(refused.code, 'WHATSAPP_ACCESS_TOKEN_INVALID');
    assert.doesNotMatch(refused.message, /EAAG/u);
  }
  for (const token of ['EAAG-throwaway', '\nEAAG-throwaway', 'EAAG-throwaway\r\n']) assert.deepEqual(await send(token), ['Bearer EAAG-throwaway']);
});

test('V7: every template language that Meta lists is accepted', () => {
  const codes = `af sq ar ar_EG ar_AE ar_LB ar_MA ar_QA az be_BY bn bn_IN bg ca zh_CN zh_HK zh_TW hr cs da prs_AF nl nl_BE
en en_GB en_US en_AE en_AU en_CA en_GH en_IE en_IN en_JM en_MY en_NZ en_QA en_SG en_UG en_ZA et fil fi fr fr_BE fr_CA fr_CH
fr_CI fr_MA ka de de_AT de_CH el gu ha he hi hu id ga it ja kn kk rw_RW ko ky_KG lo lv lt mk ms ml mr nb ps_AF fa pl pt_BR
pt_PT pa ro ru sr si_LK sk sl es es_AR es_CL es_CO es_CR es_DO es_EC es_HN es_MX es_PA es_PE es_ES es_UY sw sv ta te th tr
uk ur uz vi zu`.split(/\s+/u);
  const build = language_code => buildWhatsAppCloudRequest('messages/send_template',
    { to: '15551234567', template_name: 'hello_world', language_code }, { phoneNumberId: '1234567890' });
  assert.equal(new Set(codes).size, 111);
  for (const code of codes) assert.equal(build(code).body.template.language.code, code);
  for (const code of ['e', 'engl', 'EN', 'en-US', 'en_us', 'en_USA', 'en_']) assert.throws(() => build(code), code);
});
