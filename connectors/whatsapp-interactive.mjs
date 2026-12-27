// WhatsApp Cloud reply content: recipients, multi-line text, reply buttons, lists and location requests.
//
// Pure admission and body building. Every refusal names the field and never repeats its value.

const freeze = Object.freeze;

// Read from Meta's message pages on 2026-12-25. Lengths count UTF-16 units, so a character outside
// the basic plane counts as two and the check never admits more than Meta does.
export const WHATSAPP_MESSAGE_LIMITS = freeze({
  text: 4096,
  buttonsText: 1024,
  listText: 4096,
  locationRequestText: 1024,
  footer: 60,
  buttons: 3,
  buttonId: 256,
  buttonTitle: 20,
  rows: 10,
  rowId: 200,
  rowTitle: 24,
  rowDescription: 72,
  menuButton: 20,
});

export const WHATSAPP_INTERACTIVE_KINDS = freeze(['buttons', 'list', 'location-request']);

const LIMITS = WHATSAPP_MESSAGE_LIMITS;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u;
const CONTROL_EXCEPT_LINE_BREAK = /[\u0000-\u0009\u000b-\u001f\u007f]/u;
const PHONE = /^\d{6,20}$/u;
// ISO 3166 alpha-2 country code, a period, an optional parent marker, then up to 128 alphanumerics.
const BUSINESS_SCOPED_ID = /^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$/u;
const OPAQUE_RECIPIENT = /^[A-Za-z0-9:_-]{6,128}$/u;

function refuse(code, field, limit) {
  const message = limit === undefined ? `${code}: ${field}` : `${code}: ${field} (limit ${limit})`;
  throw Object.assign(new Error(message), { code, field, ...(limit === undefined ? {} : { limit }) });
}

function present(value) {
  return value !== undefined && value !== null && value !== '';
}

function plain(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) refuse('WHATSAPP_INVALID_FIELD', field);
  return value;
}

function onlyKeys(value, allowed, prefix = '') {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key) || value[key] === undefined || value[key] === null) continue;
    refuse('WHATSAPP_UNKNOWN_FIELD', prefix + (/^\w{1,64}$/u.test(key) ? key : 'field'));
  }
}

function line(value, field, limit) {
  if (typeof value !== 'string' || !value.trim() || CONTROL_CHARACTERS.test(value)) refuse('WHATSAPP_INVALID_FIELD', field);
  const text = value.trim();
  if (text.length > limit) refuse('WHATSAPP_FIELD_LIMIT', field, limit);
  return text;
}

function identifier(value, field, limit) {
  if (typeof value !== 'string' || !value.trim() || CONTROL_CHARACTERS.test(value)) refuse('WHATSAPP_INVALID_FIELD', field);
  if (value !== value.trim()) refuse('WHATSAPP_INVALID_FIELD', field);
  if (value.length > limit) refuse('WHATSAPP_FIELD_LIMIT', field, limit);
  return value;
}

/** Admit message text, keeping line breaks and refusing every other control character. */
export function admitWhatsAppText(value, { field = 'text', limit = LIMITS.text, code } = {}) {
  if (typeof value !== 'string') refuse(code ?? 'WHATSAPP_INVALID_FIELD', field);
  const text = value.replace(/\r\n?/gu, '\n').trim();
  if (!text || CONTROL_EXCEPT_LINE_BREAK.test(text)) refuse(code ?? 'WHATSAPP_INVALID_FIELD', field);
  if (text.length > limit) refuse(code ?? 'WHATSAPP_FIELD_LIMIT', field, limit);
  return text;
}

/** Admit exactly one recipient: `to` for a phone number, `recipient` for a business-scoped ID. */
export function admitWhatsAppRecipient(input) {
  const hasTo = Object.hasOwn(input, 'to');
  if (hasTo === Object.hasOwn(input, 'recipient')) {
    throw Object.assign(new Error('Provide exactly one of to or recipient'), { code: 'WHATSAPP_RECIPIENT_REQUIRED', field: 'recipient' });
  }
  const field = hasTo ? 'to' : 'recipient';
  const value = typeof input[field] === 'string' ? input[field].trim() : '';
  const valid = hasTo ? PHONE.test(value) : BUSINESS_SCOPED_ID.test(value) || OPAQUE_RECIPIENT.test(value);
  if (!valid) refuse('WHATSAPP_INVALID_RECIPIENT', field);
  return freeze({ [field]: value });
}

export function isWhatsAppBusinessScopedId(value) {
  return typeof value === 'string' && BUSINESS_SCOPED_ID.test(value);
}

function entries(value, field, max) {
  if (!Array.isArray(value) || value.length === 0) refuse('WHATSAPP_INVALID_FIELD', field);
  if (value.length > max) refuse('WHATSAPP_FIELD_LIMIT', field, max);
  return value;
}

function refuseRepeats(items, key, field) {
  const seen = new Set();
  items.forEach((item, index) => {
    if (seen.has(item[key])) refuse('WHATSAPP_REPEATED_FIELD', `${field}[${index}].${key}`);
    seen.add(item[key]);
  });
}

function admitButtons(input) {
  onlyKeys(input, ['text', 'buttons', 'footer']);
  const buttons = entries(input.buttons, 'buttons', LIMITS.buttons).map((entry, index) => {
    const field = `buttons[${index}]`;
    onlyKeys(plain(entry, field), ['id', 'title'], `${field}.`);
    return freeze({
      id: identifier(entry.id, `${field}.id`, LIMITS.buttonId),
      title: line(entry.title, `${field}.title`, LIMITS.buttonTitle),
    });
  });
  refuseRepeats(buttons, 'id', 'buttons');
  refuseRepeats(buttons, 'title', 'buttons');
  return { text: admitWhatsAppText(input.text, { limit: LIMITS.buttonsText }), buttons: freeze(buttons) };
}

function admitList(input) {
  onlyKeys(input, ['text', 'button', 'rows', 'footer']);
  const rows = entries(input.rows, 'rows', LIMITS.rows).map((entry, index) => {
    const field = `rows[${index}]`;
    onlyKeys(plain(entry, field), ['id', 'title', 'description'], `${field}.`);
    return freeze({
      id: identifier(entry.id, `${field}.id`, LIMITS.rowId),
      title: line(entry.title, `${field}.title`, LIMITS.rowTitle),
      ...(present(entry.description)
        ? { description: line(entry.description, `${field}.description`, LIMITS.rowDescription) }
        : {}),
    });
  });
  // Two places may share a name, so only the ID that comes back in the reply must be unique.
  refuseRepeats(rows, 'id', 'rows');
  return {
    text: admitWhatsAppText(input.text, { limit: LIMITS.listText }),
    button: line(input.button, 'button', LIMITS.menuButton),
    rows: freeze(rows),
  };
}

function admitLocationRequest(input) {
  onlyKeys(input, ['text']);
  return { text: admitWhatsAppText(input.text, { limit: LIMITS.locationRequestText }) };
}

const ADMIT = freeze({ buttons: admitButtons, list: admitList, 'location-request': admitLocationRequest });

/** Validate interactive content against Meta's limits. Returns frozen content without a recipient. */
export function admitWhatsAppInteractive(kind, input) {
  if (!Object.hasOwn(ADMIT, kind ?? '')) refuse('WHATSAPP_UNSUPPORTED_KIND', 'kind');
  const content = ADMIT[kind](plain(input, 'content'));
  return freeze({ ...content, ...(present(input.footer) ? { footer: line(input.footer, 'footer', LIMITS.footer) } : {}) });
}

/** Build the `interactive` object of a Cloud API message from content that this module admits. */
export function buildWhatsAppInteractive(kind, input) {
  const content = admitWhatsAppInteractive(kind, input);
  const body = { text: content.text };
  if (kind === 'location-request') {
    return { type: 'location_request_message', body, action: { name: 'send_location' } };
  }
  const footer = content.footer ? { footer: { text: content.footer } } : {};
  if (kind === 'buttons') {
    return {
      type: 'button',
      body,
      ...footer,
      action: { buttons: content.buttons.map(({ id, title }) => ({ type: 'reply', reply: { id, title } })) },
    };
  }
  return {
    type: 'list',
    body,
    ...footer,
    // Meta requires a section title. The menu label is always within its 24-character limit.
    action: { button: content.button, sections: [{ title: content.button, rows: content.rows.map(row => ({ ...row })) }] },
  };
}
