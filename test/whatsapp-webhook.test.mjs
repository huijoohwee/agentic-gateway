import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createGatewayServer } from '../server.mjs';
import {
  WHATSAPP_WEBHOOK_ENV,
  WHATSAPP_WEBHOOK_PATH,
  projectWhatsAppWebhookPayload,
  readWhatsAppWebhook,
  verifyWhatsAppWebhookChallenge,
  verifyWhatsAppWebhookSignature,
} from '../connectors/whatsapp-webhook.mjs';

const appSecret = 'meta-app-secret';
const payloadText = JSON.stringify({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: '215589313241560883',
      changes: [
        {
          field: 'messages',
          value: {
            metadata: {
              display_phone_number: '15551797781',
              phone_number_id: '7794189252778687',
            },
            contacts: [{ wa_id: '15551234567' }],
            messages: [{
              from: '15551234567',
              id: 'wamid.123',
              timestamp: '1758254144',
              type: 'text',
              text: { body: 'Hi!' },
            }],
            statuses: [{ id: 'wamid.123', status: 'delivered', recipient_id: '15551234567', timestamp: '1758254145' }],
          },
        },
      ],
    },
  ],
});

test('verifyWhatsAppWebhookChallenge accepts the subscribed verify token and returns the challenge', () => {
  const challenge = verifyWhatsAppWebhookChallenge({
    mode: 'subscribe',
    verifyToken: 'gateway-verify-token',
    challenge: '123456789',
  }, { expectedVerifyToken: 'gateway-verify-token' });
  assert.equal(challenge, '123456789');
  assert.throws(() => verifyWhatsAppWebhookChallenge({
    mode: 'subscribe',
    verifyToken: 'wrong-token',
    challenge: '123456789',
  }, { expectedVerifyToken: 'gateway-verify-token' }), { code: 'WHATSAPP_VERIFY_TOKEN_MISMATCH' });
});

test('verifyWhatsAppWebhookSignature validates the raw Meta sha256 signature', async () => {
  const body = new TextEncoder().encode(payloadText);
  const signature = 'sha256=' + createHmac('sha256', appSecret).update(body).digest('hex');
  assert.deepEqual(await verifyWhatsAppWebhookSignature({ body, signature, appSecret }), { ok: true, algorithm: 'sha256' });
  assert.equal((await verifyWhatsAppWebhookSignature({ body: payloadText + ' ', signature, appSecret })).ok, false);
});

test('projectWhatsAppWebhookPayload extracts normalized message and status events', () => {
  const projected = projectWhatsAppWebhookPayload(payloadText);
  assert.equal(projected.provider, 'whatsapp-cloud');
  assert.equal(projected.object, 'whatsapp_business_account');
  assert.equal(projected.entryCount, 1);
  assert.equal(projected.eventCount, 2);
  assert.deepEqual(projected.events.map(event => event.kind), ['message', 'status']);
  assert.equal(projected.events[0].messageId, 'wamid.123');
  assert.equal(projected.events[1].status, 'delivered');
});

test('readWhatsAppWebhook verifies signatures when an app secret is configured', async () => {
  const body = new TextEncoder().encode(payloadText);
  const signature = 'sha256=' + createHmac('sha256', appSecret).update(body).digest('hex');
  const accepted = await readWhatsAppWebhook({ body, signature, appSecret });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.verifiedSignature, true);
  assert.equal(accepted.payload.eventCount, 2);

  const rejected = await readWhatsAppWebhook({ body, signature: 'sha256=' + '0'.repeat(64), appSecret });
  assert.deepEqual(rejected, { ok: false, verifiedSignature: false, payload: null });
});

test('createGatewayServer exposes the configured WhatsApp Cloud webhook route', { timeout: 15000 }, async t => {
  const gateway = await createGatewayServer({
    host: '127.0.0.1',
    port: 0,
    env: {
      [WHATSAPP_WEBHOOK_ENV.verifyToken]: 'gateway-verify-token',
      [WHATSAPP_WEBHOOK_ENV.appSecret]: appSecret,
    },
  });
  t.after(() => gateway.close());

  const challengeRes = await fetch(
    gateway.url + `${WHATSAPP_WEBHOOK_PATH}?hub.mode=subscribe&hub.verify_token=gateway-verify-token&hub.challenge=123456`,
  );
  assert.equal(challengeRes.status, 200);
  assert.equal(await challengeRes.text(), '123456');

  const signature = 'sha256=' + createHmac('sha256', appSecret).update(payloadText).digest('hex');
  const webhookRes = await fetch(gateway.url + WHATSAPP_WEBHOOK_PATH, {
    method: 'POST',
    headers: { 'x-hub-signature-256': signature, 'content-type': 'application/json' },
    body: payloadText,
  });
  assert.equal(webhookRes.status, 200);
  const webhook = await webhookRes.json();
  assert.equal(webhook.ok, true);
  assert.equal(webhook.verifiedSignature, true);
  assert.equal(webhook.payload.provider, 'whatsapp-cloud');
  assert.equal(webhook.payload.eventCount, 2);
});
