const hexDigest = /^[a-f0-9]{64}$/;
const revisionPin = /^[a-f0-9]{40}$/;

export async function sha256Text(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function failure(code) {
  return Object.assign(new Error(code), { code });
}

export async function openPresetCatalog(indexText, pin) {
  if (!pin || !revisionPin.test(pin.revision) || !hexDigest.test(pin.indexDigest) || !hexDigest.test(pin.sourceDigest)) {
    throw failure('missing_pin');
  }
  if (await sha256Text(indexText) !== pin.indexDigest) throw failure('stale_pin');
  const index = JSON.parse(indexText);
  if (index.schema !== 'gateway/preset-index/v1' || !Array.isArray(index.presets)) throw failure('unsupported_index');
  if (index.source?.revision !== pin.revision || index.source?.digest !== pin.sourceDigest) throw failure('stale_pin');
  const byKey = new Map();
  const byId = new Map();
  const bodies = new Set();
  for (const item of index.presets) {
    if (typeof item.id !== 'string' || !item.id || typeof item.slash_command !== 'string' || !item.slash_command.startsWith('/')
      || !hexDigest.test(item.bodyDigest) || ['prompt', 'override', 'overrides'].some(key => Object.hasOwn(item, key))) throw failure('invalid_preset');
    if (bodies.has(item.bodyDigest)) throw failure('duplicate_preset_body');
    bodies.add(item.bodyDigest);
    byId.set(item.id, item);
    for (const key of [item.id, item.slash_command]) {
      if (byKey.has(key)) throw failure('ambiguous_preset');
      byKey.set(key, item);
    }
  }
  for (const item of index.presets) {
    const seen = new Set([item.id]);
    let parent = item.extends;
    while (parent !== undefined) {
      const base = byId.get(parent);
      if (!base || seen.has(parent) || base.runtime_command !== item.runtime_command) throw failure('invalid_preset_extension');
      seen.add(parent);
      parent = base.extends;
    }
  }
  return Object.freeze({
    list() { return structuredClone(index.presets); },
    async select(key, readBody, options = {}) {
      const item = byKey.get(key);
      if (!item) throw failure('unknown_preset');
      options?.signal?.throwIfAborted?.();
      const text = await readBody(item.bodyDigest, options);
      options?.signal?.throwIfAborted?.();
      if (typeof text !== 'string' || await sha256Text(text) !== item.bodyDigest) throw failure('body_digest_mismatch');
      options?.signal?.throwIfAborted?.();
      return { metadata: structuredClone(item), prompt: text };
    },
  });
}
