// WhatsApp Cloud API connector.
//
// The host owns the access token and the bound business identifiers. This module
// only admits caller arguments, builds bounded Graph API requests, and projects
// responses into stable shapes suitable for gateway reuse. Message text, reply
// buttons, lists and location requests are admitted by whatsapp-interactive.mjs.

import {
  admitWhatsAppInteractive,
  admitWhatsAppRecipient,
  admitWhatsAppText,
  buildWhatsAppInteractive,
} from './whatsapp-interactive.mjs';

export const WHATSAPP_CLOUD_PROVIDER = 'whatsapp-cloud';
export const WHATSAPP_CLOUD_VERSION = 'v23.0';
export const WHATSAPP_CLOUD_BASE_URL = `https://graph.facebook.com/${WHATSAPP_CLOUD_VERSION}/`;
export const WHATSAPP_CLOUD_DOCS_URL = 'https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started';
export const WHATSAPP_CLOUD_HOST_ENV = Object.freeze({
  accessToken: 'WHATSAPP_CLOUD_ACCESS_TOKEN',
  phoneNumberId: 'WHATSAPP_CLOUD_PHONE_NUMBER_ID',
  businessAccountId: 'WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID',
});

const TOOL_CATALOG = Object.freeze({
  'messages/send_text': Object.freeze({ method: 'POST', scope: 'phone-number', path: id => `${id}/messages`, readOnly: false }),
  'messages/send_template': Object.freeze({ method: 'POST', scope: 'phone-number', path: id => `${id}/messages`, readOnly: false }),
  'messages/send_buttons': Object.freeze({ method: 'POST', scope: 'phone-number', path: id => `${id}/messages`, readOnly: false, interactive: 'buttons' }),
  'messages/send_list': Object.freeze({ method: 'POST', scope: 'phone-number', path: id => `${id}/messages`, readOnly: false, interactive: 'list' }),
  'messages/request_location': Object.freeze({ method: 'POST', scope: 'phone-number', path: id => `${id}/messages`, readOnly: false, interactive: 'location-request' }),
  'phone_numbers/get': Object.freeze({ method: 'GET', scope: 'business-account', path: id => `${id}/phone_numbers`, readOnly: true }),
  'templates/list': Object.freeze({ method: 'GET', scope: 'business-account', path: id => `${id}/message_templates`, readOnly: true }),
});

export const whatsappCloudTools = Object.freeze(Object.keys(TOOL_CATALOG));
export const whatsappCloudReadOnlyTools = Object.freeze(
  whatsappCloudTools.filter(tool => TOOL_CATALOG[tool].readOnly),
);
export const whatsappCloudWriteTools = Object.freeze(
  whatsappCloudTools.filter(tool => !TOOL_CATALOG[tool].readOnly),
);

const ENCODER = new TextEncoder();
const MAX_COMPONENT_BYTES = 24_000;
const MAX_RESPONSE_BYTES = 262_144;
// Meta leaves status out unless it is asked for.
const PHONE_NUMBER_FIELDS = 'id,display_phone_number,verified_name,quality_rating,status,code_verification_status';

function reject(code, message = code) {
  throw Object.assign(new Error(message), { code });
}

function plain(value, code = 'WHATSAPP_INVALID_ARGUMENTS') {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    reject(code);
  }
  return value;
}

function exactKeys(value, allowed, code = 'WHATSAPP_INVALID_ARGUMENTS') {
  plain(value, code);
  const allow = new Set(allowed);
  for (const key of Object.keys(value)) if (!allow.has(key)) reject(code);
  return value;
}

function cleanText(value, max, code = 'WHATSAPP_INVALID_ARGUMENTS') {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value.trim();
}

function cleanId(value, code = 'WHATSAPP_INVALID_ID') {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) reject(code);
    return String(value);
  }
  if (typeof value !== 'string' || !/^\d{1,32}$/.test(value)) reject(code);
  return value;
}

function cleanBoundId(value, code) {
  if (value === undefined || value === null || value === '') return '';
  return cleanId(value, code);
}

function cleanLimit(value) {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < 1 || value > 100) reject('WHATSAPP_INVALID_LIMIT');
  return value;
}

function cleanCursor(value) {
  if (value === undefined || value === null) return null;
  return cleanText(value, 512, 'WHATSAPP_INVALID_CURSOR');
}

function cleanLanguageCode(value) {
  const code = cleanText(value, 32, 'WHATSAPP_INVALID_LANGUAGE');
  if (!/^[a-z]{2,3}(?:_[A-Z]{2})?$/u.test(code)) reject('WHATSAPP_INVALID_LANGUAGE');
  return code;
}

function cleanReplyContext(rawArgs) {
  return Object.hasOwn(rawArgs, 'reply_to_message_id')
    ? cleanText(rawArgs.reply_to_message_id, 256, 'WHATSAPP_INVALID_REPLY_CONTEXT')
    : null;
}

function cleanComponents(value) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length > 10) reject('WHATSAPP_INVALID_COMPONENTS');
  const normalized = value.map(entry => plain(entry, 'WHATSAPP_INVALID_COMPONENTS'));
  if (ENCODER.encode(JSON.stringify(normalized)).byteLength > MAX_COMPONENT_BYTES) reject('WHATSAPP_INVALID_COMPONENTS');
  return normalized;
}

function validateBusinessBinding({ phoneNumberId = '', businessAccountId = '' } = {}) {
  return {
    phoneNumberId: cleanBoundId(phoneNumberId, 'WHATSAPP_PHONE_NUMBER_ID_REQUIRED'),
    businessAccountId: cleanBoundId(businessAccountId, 'WHATSAPP_BUSINESS_ACCOUNT_ID_REQUIRED'),
  };
}

export function describeWhatsAppCloudTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(TOOL_CATALOG, tool)) {
    reject('WHATSAPP_UNSUPPORTED_TOOL', `Unknown WhatsApp Cloud tool: ${tool}`);
  }
  const meta = TOOL_CATALOG[tool];
  return Object.freeze({
    provider: WHATSAPP_CLOUD_PROVIDER,
    tool,
    method: meta.method,
    readOnly: meta.readOnly,
    scope: meta.scope,
  });
}

export function admitWhatsAppCloudTool(tool, rawArgs = {}, bindings = {}) {
  const meta = describeWhatsAppCloudTool(tool);
  const args = plain(rawArgs, 'WHATSAPP_INVALID_ARGUMENTS');
  const bound = validateBusinessBinding(bindings);

  if (tool === 'messages/send_text') {
    exactKeys(args, ['to', 'recipient', 'text', 'preview_url', 'reply_to_message_id']);
    const recipient = admitWhatsAppRecipient(args);
    const text = admitWhatsAppText(args.text, { code: 'WHATSAPP_INVALID_TEXT' });
    const previewUrl = Object.hasOwn(args, 'preview_url') ? args.preview_url : undefined;
    if (previewUrl !== undefined && typeof previewUrl !== 'boolean') reject('WHATSAPP_INVALID_TEXT');
    const replyToMessageId = cleanReplyContext(args);
    if (!bound.phoneNumberId) reject('WHATSAPP_PHONE_NUMBER_ID_REQUIRED');
    return {
      tool,
      readOnly: meta.readOnly,
      phoneNumberId: bound.phoneNumberId,
      businessAccountId: bound.businessAccountId || null,
      arguments: Object.freeze({ ...recipient, text, preview_url: previewUrl === true, reply_to_message_id: replyToMessageId }),
    };
  }

  if (TOOL_CATALOG[tool].interactive) {
    const { to: _to, recipient: _recipient, reply_to_message_id: _context, ...content } = args;
    const recipient = admitWhatsAppRecipient(args);
    const admitted = admitWhatsAppInteractive(TOOL_CATALOG[tool].interactive, content);
    const replyToMessageId = cleanReplyContext(args);
    if (!bound.phoneNumberId) reject('WHATSAPP_PHONE_NUMBER_ID_REQUIRED');
    return {
      tool,
      readOnly: meta.readOnly,
      phoneNumberId: bound.phoneNumberId,
      businessAccountId: bound.businessAccountId || null,
      arguments: Object.freeze({ ...recipient, ...admitted, reply_to_message_id: replyToMessageId }),
    };
  }

  if (tool === 'messages/send_template') {
    exactKeys(args, ['to', 'recipient', 'template_name', 'language_code', 'components']);
    const recipient = admitWhatsAppRecipient(args);
    const templateName = cleanText(args.template_name, 512, 'WHATSAPP_INVALID_TEMPLATE');
    const languageCode = cleanLanguageCode(args.language_code);
    const components = cleanComponents(args.components);
    if (!bound.phoneNumberId) reject('WHATSAPP_PHONE_NUMBER_ID_REQUIRED');
    return {
      tool,
      readOnly: meta.readOnly,
      phoneNumberId: bound.phoneNumberId,
      businessAccountId: bound.businessAccountId || null,
      arguments: Object.freeze({ ...recipient, template_name: templateName, language_code: languageCode, components }),
    };
  }

  if (tool === 'phone_numbers/get') {
    exactKeys(args, ['limit', 'after']);
    if (!bound.businessAccountId) reject('WHATSAPP_BUSINESS_ACCOUNT_ID_REQUIRED');
    return {
      tool,
      readOnly: meta.readOnly,
      phoneNumberId: bound.phoneNumberId || null,
      businessAccountId: bound.businessAccountId,
      arguments: Object.freeze({ limit: cleanLimit(args.limit), after: cleanCursor(args.after) }),
    };
  }

  exactKeys(args, ['limit', 'after', 'status', 'category', 'name']);
  if (!bound.businessAccountId) reject('WHATSAPP_BUSINESS_ACCOUNT_ID_REQUIRED');
  const status = Object.hasOwn(args, 'status') ? cleanText(args.status, 64, 'WHATSAPP_INVALID_FILTER') : null;
  const category = Object.hasOwn(args, 'category') ? cleanText(args.category, 64, 'WHATSAPP_INVALID_FILTER') : null;
  const name = Object.hasOwn(args, 'name') ? args.name : null;
  if (Object.hasOwn(args, 'name') && (typeof name !== 'string' || !/^[a-z0-9_]{1,512}$/u.test(name))) reject('WHATSAPP_INVALID_TEMPLATE');
  return {
    tool,
    readOnly: meta.readOnly,
    phoneNumberId: bound.phoneNumberId || null,
    businessAccountId: bound.businessAccountId,
    arguments: Object.freeze({ limit: cleanLimit(args.limit), after: cleanCursor(args.after), status, category, name }),
  };
}

export function buildWhatsAppCloudRequest(tool, rawArgs = {}, bindings = {}) {
  const admitted = admitWhatsAppCloudTool(tool, rawArgs, bindings);
  const meta = TOOL_CATALOG[tool];
  const scopeId = meta.scope === 'phone-number' ? admitted.phoneNumberId : admitted.businessAccountId;
  const url = new URL(meta.path(scopeId), WHATSAPP_CLOUD_BASE_URL);
  let body = null;
  if (meta.interactive) {
    const { to, recipient, reply_to_message_id: context, ...content } = admitted.arguments;
    body = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      type: 'interactive',
      ...(to ? { to } : { recipient }),
      ...(context ? { context: { message_id: context } } : {}),
      interactive: buildWhatsAppInteractive(meta.interactive, content),
    };
  } else if (tool === 'messages/send_text') {
    body = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      type: 'text',
      ...(Object.hasOwn(admitted.arguments, 'to') ? { to: admitted.arguments.to } : { recipient: admitted.arguments.recipient }),
      ...(admitted.arguments.reply_to_message_id ? { context: { message_id: admitted.arguments.reply_to_message_id } } : {}),
      text: {
        body: admitted.arguments.text,
        preview_url: admitted.arguments.preview_url === true,
      },
    };
  } else if (tool === 'messages/send_template') {
    body = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      type: 'template',
      ...(Object.hasOwn(admitted.arguments, 'to') ? { to: admitted.arguments.to } : { recipient: admitted.arguments.recipient }),
      template: {
        name: admitted.arguments.template_name,
        language: { code: admitted.arguments.language_code },
        ...(admitted.arguments.components ? { components: admitted.arguments.components } : {}),
      },
    };
  } else {
    if (tool === 'phone_numbers/get') url.searchParams.set('fields', PHONE_NUMBER_FIELDS);
    for (const [key, value] of Object.entries(admitted.arguments)) {
      if (value !== null && value !== undefined) url.searchParams.set(key, String(value));
    }
  }
  return Object.freeze({
    provider: WHATSAPP_CLOUD_PROVIDER,
    tool,
    readOnly: meta.readOnly,
    method: meta.method,
    url: url.href,
    headers: Object.freeze({
      Accept: 'application/json',
      Authorization: { env: WHATSAPP_CLOUD_HOST_ENV.accessToken, scheme: 'Bearer' },
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    }),
    body,
    phoneNumberId: admitted.phoneNumberId ?? null,
    businessAccountId: admitted.businessAccountId ?? null,
  });
}

export function projectWhatsAppCloudResponse(tool, responsePayload) {
  describeWhatsAppCloudTool(tool);
  let payload = responsePayload;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { reject('WHATSAPP_INVALID_RESPONSE', 'Response is not valid JSON'); }
  }
  plain(payload, 'WHATSAPP_INVALID_RESPONSE');
  if (payload.error && typeof payload.error === 'object') {
    const message = typeof payload.error.message === 'string' ? payload.error.message : 'WhatsApp Cloud API error';
    reject('WHATSAPP_UPSTREAM_ERROR', message);
  }
  if (!TOOL_CATALOG[tool].readOnly) {
    return Object.freeze({
      provider: WHATSAPP_CLOUD_PROVIDER,
      tool,
      messagingProduct: payload.messaging_product ?? 'whatsapp',
      contacts: Array.isArray(payload.contacts) ? payload.contacts : [],
      messages: Array.isArray(payload.messages) ? payload.messages : [],
    });
  }
  return Object.freeze({
    provider: WHATSAPP_CLOUD_PROVIDER,
    tool,
    data: Array.isArray(payload.data) ? payload.data : [],
    paging: payload.paging && typeof payload.paging === 'object' ? payload.paging : null,
  });
}

async function readBoundedJson(response, maxBytes = MAX_RESPONSE_BYTES) {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (ENCODER.encode(text).byteLength > maxBytes) reject('WHATSAPP_RESPONSE_TOO_LARGE');
    return text;
  }
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) reject('WHATSAPP_RESPONSE_TOO_LARGE');
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of chunks) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Page links and error messages from the provider reach the caller, so neither may carry the host token.
 * Values are searched after parsing, because JSON may escape any character. Text that cannot be searched is dropped,
 * so that it fails as an invalid answer.
 */
function withoutToken(text, token) {
  const hide = value => value.replaceAll(token, '<host-token>').replaceAll(encodeURIComponent(token), '<host-token>');
  try {
    return JSON.stringify(JSON.parse(text, (_key, value) => typeof value === 'string' ? hide(value) : value));
  } catch {
    return '';
  }
}

export async function callWhatsAppCloudTool({ tool, arguments: rawArgs, accessToken, phoneNumberId, businessAccountId, fetchImpl = globalThis.fetch, signal } = {}) {
  const token = typeof accessToken === 'string' ? accessToken.trim() : '';
  if (!token) reject('WHATSAPP_ACCESS_TOKEN_REQUIRED');
  // `fetch` repeats a header that it cannot send in its error, so a broken token must not get that far.
  if (!/^[\x21-\x7e]+$/u.test(token)) reject('WHATSAPP_ACCESS_TOKEN_INVALID', 'The access token has a space, a line break or another character inside it that does not belong there');
  if (typeof fetchImpl !== 'function') reject('WHATSAPP_FETCH_REQUIRED');
  const built = buildWhatsAppCloudRequest(tool, rawArgs, { phoneNumberId, businessAccountId });
  const response = await fetchImpl(built.url, {
    method: built.method,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(built.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: built.body ? JSON.stringify(built.body) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal,
  });
  const text = withoutToken(await readBoundedJson(response), token);
  if (!response.ok) {
    let failure = Object.assign(new Error(`WhatsApp Cloud API returned HTTP ${response.status}`), { code: 'WHATSAPP_UPSTREAM_HTTP_ERROR' });
    try { projectWhatsAppCloudResponse(tool, text); } catch (error) { failure = error; }
    // A caller that reserves quota needs to tell a refused send from one with an unknown result.
    throw Object.assign(failure, { status: response.status });
  }
  const projected = projectWhatsAppCloudResponse(tool, text);
  const name = tool === 'templates/list' ? new URL(built.url).searchParams.get('name') : null;
  // The provider's name filter may match more than one template.
  return name === null ? projected : Object.freeze({ ...projected, data: projected.data.filter(entry => entry?.name === name) });
}
