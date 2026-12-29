import { admitWhatsAppRecipient, isWhatsAppBusinessScopedId } from './whatsapp-interactive.mjs';

export const WHATSAPP_WEBHOOK_PATH = '/webhooks/whatsapp-cloud';
// Meta sends payloads of up to 3 MB. The binary reading of 3 MB admits either meaning.
export const WHATSAPP_WEBHOOK_MAX_BYTES = 3 * 1024 * 1024;
export const WHATSAPP_WEBHOOK_ENV = Object.freeze({
  verifyToken: 'AGENTIC_GATEWAY_WHATSAPP_VERIFY_TOKEN',
  appSecret: 'AGENTIC_GATEWAY_WHATSAPP_APP_SECRET',
});

const ENCODER = new TextEncoder();
const CHANGE_TOKEN = /^[A-Z][A-Z0-9_]{0,63}$/u;
// Account changes the host may see. Phone numbers and display names are left out.
const CHANGE_FIELDS = Object.freeze({
  message_template_status_update: Object.freeze({
    event: CHANGE_TOKEN,
    message_template_name: /^[a-z0-9_]{1,512}$/u,
    message_template_language: /^[a-z]{2,3}(?:[_-][A-Z]{2})?$/u,
    reason: CHANGE_TOKEN,
  }),
  account_update: Object.freeze({ event: CHANGE_TOKEN }),
  phone_number_name_update: Object.freeze({ decision: CHANGE_TOKEN, rejection_reason: CHANGE_TOKEN }),
});
export const WHATSAPP_ACCOUNT_CHANGE_FIELDS = Object.freeze(Object.keys(CHANGE_FIELDS));

function accountChange(field, value) {
  return Object.freeze(Object.fromEntries(Object.entries(CHANGE_FIELDS[field]).map(([key, pattern]) =>
    [key, typeof value[key] === 'string' && pattern.test(value[key]) ? value[key] : null])));
}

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
        ...(typeof change.field === 'string' && Object.hasOwn(CHANGE_FIELDS, change.field) ? { change: accountChange(change.field, value) } : {}),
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

function token(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{0,63}$/u.test(value) ? value : null;
}

function providerTime(value) {
  if (typeof value !== 'string' || !/^\d{1,12}$/u.test(value)) return null;
  return Number(value) * 1000;
}

function coordinate(value, limit) {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

function optionalText(value) {
  return typeof value === 'string' && value.trim() ? value : null;
}

function chosen(id, title) {
  return typeof id === 'string' && id ? { kind: 'choice', choice: { id, title: typeof title === 'string' ? title : '' } } : null;
}

function readLocation(location) {
  if (!coordinate(location?.latitude, 90) || !coordinate(location?.longitude, 180)) return null;
  return {
    kind: 'location',
    location: {
      latitude: location.latitude,
      longitude: location.longitude,
      name: optionalText(location.name),
      address: optionalText(location.address),
    },
  };
}

// Text, a button or list reply, or a shared location. Everything else is named, never dropped.
function messageContent(message) {
  const { type } = message;
  let content = null;
  let nested = null;
  if (type === 'text') {
    content = typeof message.text?.body === 'string' ? { kind: 'text', text: message.text.body } : null;
  } else if (type === 'location') {
    content = readLocation(message.location);
  } else if (type === 'interactive') {
    nested = message.interactive?.type;
    if (nested === 'button_reply' || nested === 'list_reply') {
      content = chosen(message.interactive[nested]?.id, message.interactive[nested]?.title);
    }
  } else if (type === 'button') {
    content = chosen(message.button?.payload, message.button?.text);
  } else if (type === 'unsupported') {
    nested = message.unsupported?.type;
  }
  return content ?? { kind: 'unsupported', unsupportedType: token(nested) ?? token(type) ?? 'unknown' };
}

// Prefer the business-scoped ID: Meta always sends it, while the phone number may be absent.
function replyAddress(message) {
  if (isWhatsAppBusinessScopedId(message.from_user_id)) return admitWhatsAppRecipient({ recipient: message.from_user_id });
  try { return admitWhatsAppRecipient({ to: message.from }); } catch { return null; }
}

/**
 * Project a verified payload into message content, charge signals and named refusals.
 * The channel adds the turn ID and sender key, because only it holds the key.
 */
export function projectWhatsAppMessages(payload) {
  const messages = [];
  const statuses = [];
  const refusals = [];
  const changes = [];
  for (const entry of payload.entries) {
    if (entry.change && Object.hasOwn(CHANGE_FIELDS, entry.field)) {
      changes.push({ field: entry.field, change: accountChange(entry.field, entry.change) });
      continue;
    }
    if (entry.field !== 'messages') {
      refusals.push({ code: 'unsupported_field', source: entry });
      continue;
    }
    const phoneNumberId = typeof entry.metadata?.phone_number_id === 'string' ? entry.metadata.phone_number_id : null;
    for (const message of entry.messages) {
      const refuse = code => refusals.push({ code, source: message });
      if (!message || typeof message !== 'object' || typeof message.id !== 'string' || !message.id || message.id.length > 512) {
        refuse('message_malformed');
        continue;
      }
      const at = providerTime(message.timestamp);
      const address = replyAddress(message);
      if (message.type === 'system') refuse('system_message');
      else if (typeof message.group_id === 'string') refuse('group_message');
      else if (at === null) refuse('timestamp_missing');
      else if (!address) refuse('sender_missing');
      else messages.push({ phoneNumberId, messageId: message.id, address, at, content: messageContent(message), source: message });
    }
    for (const status of entry.statuses) {
      if (!status || typeof status !== 'object') continue;
      const errorCode = status.errors?.[0]?.code;
      statuses.push({
        status: token(status.status),
        // Meta plans to retire `billable`, and names a charged message `regular`.
        charged: status.pricing?.billable === true || status.pricing?.type === 'regular',
        errorCode: Number.isSafeInteger(errorCode) ? errorCode : null,
      });
    }
  }
  return { messages, statuses, refusals, changes };
}

const UNUSABLE_BODY = new Set(['WHATSAPP_INVALID_WEBHOOK', 'WHATSAPP_UNSUPPORTED_WEBHOOK_OBJECT']);
const reply = (status, body, stored = false) => Object.freeze({ status, body: Object.freeze(body), stored });

/**
 * Decide the HTTP answer for one POST. Meta retries every status except 200, so only a failure that a
 * retry can fix answers otherwise. With a channel, the answer never repeats message content.
 */
export async function receiveWhatsAppWebhook({ body, signature, appSecret, channel = null } = {}) {
  const bytes = rawBodyBytes(body);
  const unsigned = () => reply(401, { error: 'invalid_signature' });
  if (typeof appSecret !== 'string' || !appSecret.trim() || typeof signature !== 'string') return unsigned();
  try {
    const verified = await verifyWhatsAppWebhookSignature({ body: bytes, signature, appSecret });
    if (!verified.ok) return unsigned();
  } catch (error) {
    if (error?.code === 'WHATSAPP_INVALID_SIGNATURE') return unsigned();
    throw error;
  }

  let payload = null;
  let refusal = null;
  try {
    payload = projectWhatsAppWebhookPayload(bytes);
  } catch (error) {
    if (!UNUSABLE_BODY.has(error?.code)) throw error;
    refusal = error.code;
  }
  try {
    if (refusal) {
      if (channel) await channel.refuse(refusal, bytes);
      return reply(200, { ok: false, verifiedSignature: true, refusal });
    }
    if (!channel) return reply(200, { ok: true, verifiedSignature: true, payload });
    return reply(200, { ok: true, verifiedSignature: true, ...await channel.receive(payload) }, true);
  } catch (error) {
    if (error?.code === 'MESSAGE_STORE_UNAVAILABLE') return reply(503, { error: 'turn_store_unavailable' });
    throw error;
  }
}
