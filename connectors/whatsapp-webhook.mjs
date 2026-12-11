export const WHATSAPP_WEBHOOK_PATH = '/webhooks/whatsapp-cloud';
export const WHATSAPP_WEBHOOK_ENV = Object.freeze({
  verifyToken: 'AGENTIC_GATEWAY_WHATSAPP_VERIFY_TOKEN',
  appSecret: 'AGENTIC_GATEWAY_WHATSAPP_APP_SECRET',
});

const ENCODER = new TextEncoder();

function reject(code, message = code) {
  throw Object.assign(new Error(message), { code });
}

function plain(value, code = 'WHATSAPP_INVALID_WEBHOOK') {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    reject(code);
  }
  return value;
}

function cleanText(value, max, code) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value.trim();
}

function rawBodyBytes(body) {
  if (body instanceof Uint8Array) return body;
  if (typeof body === 'string') return ENCODER.encode(body);
  reject('WHATSAPP_RAW_BODY_REQUIRED');
}

export function verifyWhatsAppWebhookChallenge({ mode, verifyToken, challenge } = {}, { expectedVerifyToken } = {}) {
  const expected = cleanText(expectedVerifyToken, 512, 'WHATSAPP_VERIFY_TOKEN_REQUIRED');
  if (cleanText(mode, 32, 'WHATSAPP_INVALID_WEBHOOK') !== 'subscribe') reject('WHATSAPP_INVALID_CHALLENGE_MODE');
  if (cleanText(verifyToken, 512, 'WHATSAPP_INVALID_VERIFY_TOKEN') !== expected) reject('WHATSAPP_VERIFY_TOKEN_MISMATCH');
  return cleanText(challenge, 2048, 'WHATSAPP_INVALID_CHALLENGE');
}

export async function verifyWhatsAppWebhookSignature({ body, signature, appSecret } = {}) {
  const secret = cleanText(appSecret, 512, 'WHATSAPP_APP_SECRET_REQUIRED');
  const value = cleanText(signature, 512, 'WHATSAPP_INVALID_SIGNATURE');
  if (!value.startsWith('sha256=')) reject('WHATSAPP_INVALID_SIGNATURE');
  const actualHex = value.slice('sha256='.length);
  if (!/^[0-9a-f]{64}$/u.test(actualHex)) reject('WHATSAPP_INVALID_SIGNATURE');
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) reject('WHATSAPP_CRYPTO_UNAVAILABLE');
  const key = await subtle.importKey('raw', ENCODER.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const signatureBytes = Uint8Array.from({ length: 32 }, (_, index) => Number.parseInt(actualHex.slice(index * 2, index * 2 + 2), 16));
  const ok = await subtle.verify('HMAC', key, signatureBytes, rawBodyBytes(body));
  return Object.freeze({ ok, algorithm: 'sha256' });
}

export function projectWhatsAppWebhookPayload(payloadInput) {
  let payload = payloadInput;
  if (payload instanceof Uint8Array) payload = new TextDecoder('utf-8', { fatal: false }).decode(payload);
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { reject('WHATSAPP_INVALID_WEBHOOK', 'Webhook body is not valid JSON'); }
  }
  plain(payload, 'WHATSAPP_INVALID_WEBHOOK');
  if (payload.object !== 'whatsapp_business_account') reject('WHATSAPP_UNSUPPORTED_WEBHOOK_OBJECT');
  if (!Array.isArray(payload.entry) || payload.entry.length > 128) reject('WHATSAPP_INVALID_WEBHOOK');

  const entries = [];
  const events = [];
  for (const entry of payload.entry) {
    plain(entry, 'WHATSAPP_INVALID_WEBHOOK');
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      plain(change, 'WHATSAPP_INVALID_WEBHOOK');
      const value = plain(change.value ?? {}, 'WHATSAPP_INVALID_WEBHOOK');
      const metadata = value.metadata && typeof value.metadata === 'object' ? value.metadata : {};
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const errors = Array.isArray(value.errors) ? value.errors : [];
      entries.push(Object.freeze({
        id: typeof entry.id === 'string' ? entry.id : null,
        field: typeof change.field === 'string' ? change.field : null,
        metadata,
        contacts,
        messages,
        statuses,
        errors,
      }));
      for (const message of messages) {
        if (!message || typeof message !== 'object') continue;
        events.push(Object.freeze({
          kind: 'message',
          field: change.field ?? null,
          from: typeof message.from === 'string' ? message.from : null,
          messageId: typeof message.id === 'string' ? message.id : null,
          type: typeof message.type === 'string' ? message.type : null,
          timestamp: typeof message.timestamp === 'string' ? message.timestamp : null,
          metadata,
        }));
      }
      for (const status of statuses) {
        if (!status || typeof status !== 'object') continue;
        events.push(Object.freeze({
          kind: 'status',
          field: change.field ?? null,
          status: typeof status.status === 'string' ? status.status : null,
          messageId: typeof status.id === 'string' ? status.id : null,
          recipientId: typeof status.recipient_id === 'string' ? status.recipient_id : null,
          timestamp: typeof status.timestamp === 'string' ? status.timestamp : null,
          metadata,
        }));
      }
      for (const error of errors) {
        if (!error || typeof error !== 'object') continue;
        events.push(Object.freeze({
          kind: 'error',
          field: change.field ?? null,
          code: Number.isSafeInteger(error.code) ? error.code : null,
          title: typeof error.title === 'string' ? error.title : null,
          details: typeof error.details === 'string' ? error.details : null,
          metadata,
        }));
      }
    }
  }

  return Object.freeze({
    provider: 'whatsapp-cloud',
    object: payload.object,
    entryCount: payload.entry.length,
    eventCount: events.length,
    entries: Object.freeze(entries),
    events: Object.freeze(events),
  });
}

export async function readWhatsAppWebhook({ body, signature, appSecret } = {}) {
  const bytes = rawBodyBytes(body);
  if (typeof appSecret !== 'string' || !appSecret.trim() || typeof signature !== 'string' || !signature.trim()) {
    return Object.freeze({ ok: false, verifiedSignature: false, payload: null });
  }
  const verified = await verifyWhatsAppWebhookSignature({ body: bytes, signature, appSecret });
  if (!verified.ok) return Object.freeze({ ok: false, verifiedSignature: false, payload: null });
  return Object.freeze({ ok: true, verifiedSignature: true, payload: projectWhatsAppWebhookPayload(bytes) });
}
