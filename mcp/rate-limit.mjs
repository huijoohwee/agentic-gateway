// Per-process token buckets for public HTTP endpoints. This limits bursts on one instance; it is not a global quota.
const MAX_CLIENTS = 10_000;
const DIRECT = Object.freeze({ capacity: 60, perSecond: 2 });
// Hosted Claude users share these published egress ranges, so they share one larger bucket.
// https://platform.claude.com/docs/en/api/ip-addresses
const SHARED = Object.freeze({ capacity: 600, perSecond: 100 });
const SHARED_IPV4 = Object.freeze([[0xa04f6800, 21], [0x993dd800, 21]]);
const SHARED_IPV6 = '2607:6bc0:0:';

function ipv4Number(address) {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address)?.slice(1).map(Number);
  return parts?.every(part => part <= 255) ? ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0 : null;
}

function ipv4Text(number) {
  return [24, 16, 8, 0].map(shift => (number >>> shift) & 255).join('.');
}

function ipv6Groups(address) {
  let text = address.split('%')[0].toLowerCase();
  const tail = /^(.*:)([\d.]+)$/.exec(text);
  const embedded = tail?.[2].includes('.') ? ipv4Number(tail[2]) : null;
  if (embedded !== null) text = `${tail[1]}${(embedded >>> 16).toString(16)}:${(embedded & 0xffff).toString(16)}`;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const [head, rest] = halves.map(half => half ? half.split(':') : []);
  const missing = 8 - head.length - (rest?.length ?? 0);
  if (rest ? missing < 1 : missing !== 0) return null;
  const groups = rest ? [...head, ...Array(missing).fill('0'), ...rest] : head;
  return groups.every(group => /^[0-9a-f]{1,4}$/.test(group)) ? groups.map(group => parseInt(group, 16)) : null;
}

/** One spelling per client: ports and brackets dropped, IPv6 cut to its /64. Null when it is not an IP address. */
export function canonicalAddress(value) {
  const text = String(value ?? '').trim().slice(0, 80);
  const bare = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(text)?.[1] ?? /^([\d.]+):\d{1,5}$/.exec(text)?.[1] ?? text;
  const ipv4 = ipv4Number(bare);
  if (ipv4 !== null) return ipv4Text(ipv4);
  const groups = bare.includes(':') ? ipv6Groups(bare) : null;
  if (!groups) return null;
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) return ipv4Text(((groups[6] << 16) | groups[7]) >>> 0);
  // One IPv6 customer usually holds a whole /64.
  return groups.slice(0, 4).map(group => group.toString(16)).join(':');
}

export function rateLimitClass(address) {
  const key = canonicalAddress(address) ?? 'unknown';
  const ipv4 = ipv4Number(key);
  const shared = ipv4 === null
    ? key.startsWith(SHARED_IPV6)
    : SHARED_IPV4.some(([base, bits]) => ipv4 >>> (32 - bits) === base >>> (32 - bits));
  return shared ? { key: 'shared', ...SHARED } : { key, ...DIRECT };
}

export function createRateLimiter({ now = () => Date.now(), maxClients = MAX_CLIENTS } = {}) {
  const buckets = new Map();
  /** Returns 0 when admitted, otherwise the whole seconds to wait. */
  return function take(address, cost = 1) {
    const { key, capacity, perSecond } = rateLimitClass(address);
    const time = now();
    const seen = buckets.get(key);
    const tokens = seen ? Math.min(capacity, seen.tokens + Math.max(0, time - seen.time) / 1000 * perSecond) : capacity;
    const admitted = tokens >= cost;
    buckets.delete(key);
    buckets.set(key, { tokens: admitted ? tokens - cost : tokens, time });
    if (buckets.size > maxClients) buckets.delete(buckets.keys().next().value);
    return admitted ? 0 : Math.max(1, Math.ceil((cost - tokens) / perSecond));
  };
}

/** One edge verdict per HTTP request. Batch weight and shared egress still use the native buckets. */
export function edgeRateLimiter(binding, take) {
  return async (address, cost, initial) => {
    const wait = take(address, cost);
    if (wait || !initial) return wait;
    if (typeof binding?.limit !== 'function') return 60;
    const { key } = rateLimitClass(address);
    if (key === 'shared') return 0;
    try {
      const bytes = new TextEncoder().encode('agentic-gateway/mcp/' + key);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      const opaque = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
      return (await binding.limit({ key: opaque }))?.success === true ? 0 : 60;
    } catch {
      return 60;
    }
  };
}
