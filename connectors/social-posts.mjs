// Public posts from open social networks that answer without an account, a key or a fee. Reads only, and stores nothing.
import { createOpenDataCache, createOpenDataHttpClient } from './open-data-http.mjs';

export const SOCIAL_POST_LIMITS = Object.freeze({
  maxQueries: 4,
  maxTags: 4,
  maxDays: 365,
  maxPosts: 60,
  maxTextLength: 300,
  cacheMs: 900_000,
  timeoutMs: 10_000,
  thumbnailMaxBytes: 1_000_000,
  clipMaxBytes: 40_000_000,
  clipSeconds: 12,
});

export const SOCIAL_NETWORKS = Object.freeze({
  bluesky: Object.freeze({ label: 'Bluesky', origin: 'https://api.bsky.app' }),
  mastodon: Object.freeze({ label: 'Mastodon', origin: 'https://mastodon.social' }),
});

const THUMBNAIL_PREFIXES = Object.freeze([
  'https://cdn.bsky.app/img/feed_thumbnail/plain/',
  'https://video.bsky.app/watch/',
  'https://video.cdn.bsky.app/hls/',
  'https://files.mastodon.social/',
]);
// A Bluesky clip is a playlist of short parts on its own hosts. A Mastodon clip is one MP4 file.
const CLIP_PLAYLIST = /^https:\/\/video\.bsky\.app\/watch\/[A-Za-z0-9:%._-]+\/[a-z0-9]+\/playlist\.m3u8$/;
const CLIP_FILE = /^https:\/\/files\.mastodon\.social\/[A-Za-z0-9/_.-]+\.mp4$/;
const CLIP_PART = /^https:\/\/(?:video\.bsky\.app\/watch|video\.cdn\.bsky\.app\/hls)\/[A-Za-z0-9:%._/-]+\.ts(?:\?[A-Za-z0-9=&._-]*)?$/;
const PLAYLIST_TYPE = 'application/vnd.apple.mpegurl';
const PLAYLIST_MAX_BYTES = 100_000;
const THUMBNAIL_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);
const BLUESKY_LIMIT = 50;
const MASTODON_LIMIT = 30;
const DAY_MS = 86_400_000;
// Labels that ask apps not to show a post here, or that mark it as adult, violent or automated.
const HIDDEN_LABELS = new Set([
  '!no-unauthenticated', '!hide', '!warn', '!takedown', 'porn', 'sexual', 'nudity', 'sexual-figurative',
  'graphic-media', 'gore', 'self-harm', 'intolerant', 'threat', 'rude', 'spam', 'bot',
]);
const ENTITIES = Object.freeze({ lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—' });

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

const fold = value => value.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
const count = value => (Number.isSafeInteger(value) && value > 0 ? value : 0);

function cleanTerm(value, name) {
  if (typeof value !== 'string') fail('SOCIAL_POSTS_INVALID_QUERY', `${name} must be text`);
  const clean = value.replace(/["\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 120 || !/[\p{L}\p{N}]/u.test(clean)) fail('SOCIAL_POSTS_INVALID_QUERY', `${name} needs 1 to 120 characters`);
  return clean;
}

function cleanInteger(value, max, name) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) fail('SOCIAL_POSTS_INVALID_QUERY', `${name} must be 1 to ${max}`);
  return value;
}

function cleanList(value, max, name) {
  if (!Array.isArray(value) || value.length > max) fail('SOCIAL_POSTS_INVALID_QUERY', `Give at most ${max} ${name}`);
  return value;
}

/** A name as people write it in a hashtag: “Maxwell Food Centre” is #maxwellfoodcentre. */
export function hashtagOf(name) {
  return fold(String(name ?? '')).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 100);
}

// These scripts put no space between words, so a name can only be found inside the sentence.
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;

/** Whether a text holds every term as whole words, ignoring case and accents. */
export function mentions(text, terms) {
  const words = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return terms.every(term => {
    const wanted = fold(term).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return Boolean(wanted) && words.includes(UNSPACED.test(wanted) ? wanted : ` ${wanted} `);
  });
}

function plainText(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>|<\/p>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (whole, decimal, hex, name) => {
      if (name) return name.toLowerCase() === 'amp' ? '&' : ENTITIES[name.toLowerCase()] ?? whole;
      const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
      return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' ';
    });
}

function shorten(text) {
  const clean = text.replace(/\s+/g, ' ').trim(), points = [...clean];
  return points.length <= SOCIAL_POST_LIMITS.maxTextLength ? clean : `${points.slice(0, SOCIAL_POST_LIMITS.maxTextLength - 1).join('').trimEnd()}…`;
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url.href : null;
  } catch {
    return null;
  }
}

/** The picture’s address when it is on a host this connector reads, or null. */
export function thumbnailUrl(value) {
  const href = httpsUrl(value);
  return href && THUMBNAIL_PREFIXES.some(prefix => href.startsWith(prefix)) ? href : null;
}

/** The address of a clip or of one part of it when this connector reads it, or null. */
export function clipUrl(value) {
  const href = httpsUrl(value);
  return href && [CLIP_PLAYLIST, CLIP_FILE, CLIP_PART].some(pattern => pattern.test(href)) ? href : null;
}

const post = fields => Object.freeze({ ...fields, reactions: fields.likes + fields.reposts + fields.replies });

function blueskyPicture(embed) {
  const media = embed?.media ?? embed;
  const [value, kind] = media?.images?.length ? [media.images[0].thumb, 'photo']
    : media?.items?.length ? [media.items[0].thumbnail, 'photo']
      : media?.thumbnail ? [media.thumbnail, 'video'] : [media?.external?.thumb, 'link'];
  const url = thumbnailUrl(value);
  return url ? { url, kind, alt: shorten(String(media.images?.[0]?.alt ?? media.items?.[0]?.alt ?? media.alt ?? '')) } : null;
}

const clipOf = value => (clipUrl(value) ? { url: clipUrl(value) } : null);

function readBluesky(item) {
  const author = item?.author, record = item?.record;
  const key = /^at:\/\/(did:[a-z]+:[A-Za-z0-9._:%-]+)\/app\.bsky\.feed\.post\/([A-Za-z0-9._~:-]+)$/.exec(item?.uri ?? '');
  const at = Date.parse(record?.createdAt ?? '');
  if (!key || !author || typeof record?.text !== 'string' || !Number.isFinite(at)) return null;
  if ([...(item.labels ?? []), ...(author.labels ?? [])].some(label => HIDDEN_LABELS.has(label?.val))) return null;
  const tags = (record.facets ?? []).flatMap(facet => facet?.features ?? []).map(feature => feature?.tag).filter(tag => typeof tag === 'string');
  return post({
    id: `bluesky-${key[1]}-${key[2]}`,
    network: 'bluesky',
    url: `https://bsky.app/profile/${key[1]}/post/${key[2]}`,
    text: shorten(record.text),
    searchText: `${record.text} ${tags.join(' ')} ${item.embed?.external?.title ?? ''}`,
    author: { name: shorten(String(author.displayName || author.handle || 'Unknown')), handle: `@${author.handle ?? key[1]}` },
    postedAt: new Date(at).toISOString(),
    likes: count(item.likeCount),
    reposts: count(item.repostCount) + count(item.quoteCount),
    replies: count(item.replyCount),
    picture: blueskyPicture(item.embed),
    clip: clipOf((item.embed?.media ?? item.embed)?.playlist),
  });
}

function readMastodon(item) {
  const account = item?.account, at = Date.parse(item?.created_at ?? ''), url = httpsUrl(item?.url);
  if (!account?.acct || !item.id || !url || !Number.isFinite(at) || item.visibility !== 'public' || item.sensitive || item.spoiler_text || account.bot || account.noindex) return null;
  const media = item.media_attachments?.[0], picture = thumbnailUrl(media?.preview_url ?? item.card?.image), text = plainText(item.content);
  return post({
    id: `mastodon-${String(item.id).replace(/[^0-9]/g, '')}`,
    network: 'mastodon',
    url,
    text: shorten(text),
    searchText: text,
    author: { name: shorten(String(account.display_name || account.username || 'Unknown')), handle: `@${account.acct}` },
    postedAt: new Date(at).toISOString(),
    likes: count(item.favourites_count),
    reposts: count(item.reblogs_count) + count(item.quotes_count),
    replies: count(item.replies_count),
    picture: picture ? { url: picture, kind: !media ? 'link' : media.type === 'image' ? 'photo' : 'video', alt: shorten(String(media?.description ?? '')) } : null,
    clip: ['video', 'gifv'].includes(media?.type) ? clipOf(media.url) : null,
  });
}

// People write these records, so one that is malformed is left out and never hides the rest.
function readSafely(read, item) {
  try { return read(item); } catch { return null; }
}

/** Searches in other apps that need their own site. Nothing is requested until a person opens one. */
export function socialSearchLinks(text) {
  const query = encodeURIComponent(cleanTerm(text, 'text'));
  return [
    { label: 'TikTok', url: `https://www.tiktok.com/search?q=${query}` },
    { label: 'Instagram', url: `https://www.instagram.com/explore/search/keyword/?q=${query}` },
    { label: 'YouTube', url: `https://www.youtube.com/results?search_query=${query}` },
    { label: 'Reddit', url: `https://www.reddit.com/search/?q=${query}` },
    { label: 'X', url: `https://x.com/search?q=${query}` },
  ];
}

/** fetchImpl, now and sleep are for tests. A client for another network never joins this one, because its origins are fixed. */
export function createSocialPosts({ fetchImpl = globalThis.fetch, now = () => Date.now(), sleep } = {}) {
  const client = createOpenDataHttpClient({
    allowedOrigins: Object.values(SOCIAL_NETWORKS).map(({ origin }) => origin),
    fetchImpl, now, ...(sleep ? { sleep } : {}),
    cache: createOpenDataCache({ maxEntries: 24, maxBytes: 8_000_000, now }),
    spacingMs: 200, maxBytes: 480_000, timeoutMs: SOCIAL_POST_LIMITS.timeoutMs, maxRetries: 1,
  });

  // A wait is as long as the slowest reply, not the sum, and one network that is down never hides the other.
  async function ask(network, requests, read) {
    if (!requests.length) return { network, label: SOCIAL_NETWORKS[network].label, status: 'not-asked', posts: [] };
    const replies = await Promise.allSettled(requests.map(async ({ accept, ...request }) => {
      const { data } = await client.getJson({ origin: SOCIAL_NETWORKS[network].origin, ttlMs: SOCIAL_POST_LIMITS.cacheMs, ...request });
      const items = network === 'bluesky' ? data?.posts : data;
      if (!Array.isArray(items)) fail('SOCIAL_POSTS_UNEXPECTED_REPLY', 'The network changed its reply');
      return items.map(item => readSafely(read, item)).filter(item => item && accept(item));
    }));
    const failed = replies.filter(reply => reply.status === 'rejected');
    const status = !failed.length ? 'ok' : failed.length < replies.length ? 'partial'
      : failed.some(({ reason }) => reason?.status === 429) ? 'busy' : 'unavailable';
    return { network, label: SOCIAL_NETWORKS[network].label, status, posts: replies.flatMap(reply => reply.value ?? []) };
  }

  /**
   * queries: up to four of {phrase} for an exact name, {words} for words a post must all hold, or both. tags: hashtags without “#”.
   * pictured keeps only posts with a picture. The most reactions come first.
   */
  async function search({ queries = [], tags = [], days = 30, limit = 30, perAuthor = 3, pictured = false, signal } = {}) {
    const wanted = cleanList(queries, SOCIAL_POST_LIMITS.maxQueries, 'queries').map(({ phrase, words = [] } = {}) => ({
      phrase: phrase === undefined ? null : cleanTerm(phrase, 'phrase'),
      words: cleanList(words, 6, 'words').map(word => cleanTerm(word, 'word')),
    }));
    const wantedTags = [...new Set(cleanList(tags, SOCIAL_POST_LIMITS.maxTags, 'tags').map(hashtagOf))].filter(Boolean);
    if (wanted.some(({ phrase, words }) => !phrase && !words.length) || !wanted.length && !wantedTags.length)
      fail('SOCIAL_POSTS_INVALID_QUERY', 'Give a phrase, words or a hashtag');
    cleanInteger(days, SOCIAL_POST_LIMITS.maxDays, 'days');
    cleanInteger(limit, SOCIAL_POST_LIMITS.maxPosts, 'limit');
    cleanInteger(perAuthor, SOCIAL_POST_LIMITS.maxPosts, 'perAuthor');
    // The start of the day keeps a repeated search the same request, so the cache can answer it.
    const from = Math.floor(now() / DAY_MS) * DAY_MS - days * DAY_MS;
    const recent = item => Date.parse(item.postedAt) >= from && Date.parse(item.postedAt) <= now() + DAY_MS;

    const answers = await Promise.all([
      ask('bluesky', wanted.map(({ phrase, words }) => ({
        path: '/xrpc/app.bsky.feed.searchPosts',
        query: { q: [phrase && `"${phrase}"`, ...words].filter(Boolean).join(' '), sort: 'top', limit: BLUESKY_LIMIT, since: new Date(from).toISOString() },
        signal,
        accept: item => mentions(item.searchText, [phrase, ...words].filter(Boolean)),
      })), readBluesky),
      ask('mastodon', wantedTags.map(tag => ({
        path: `/api/v1/timelines/tag/${encodeURIComponent(tag)}`, query: { limit: MASTODON_LIMIT }, signal, accept: () => true,
      })), readMastodon),
    ]);
    signal?.throwIfAborted?.();

    const ids = new Set(), texts = new Set(), pictures = new Set(), authors = new Map(), posts = [];
    const ranked = answers.flatMap(answer => answer.posts).filter(item => recent(item) && (!pictured || item.picture))
      .sort((a, b) => b.reactions - a.reactions || Date.parse(b.postedAt) - Date.parse(a.postedAt) || (a.id < b.id ? -1 : 1));
    for (const { searchText, ...item } of ranked) {
      const words = fold(item.text), author = `${item.network} ${item.author.handle}`, already = authors.get(author) ?? 0;
      // Bluesky names a picture by its content, so the same one in two posts ends the same way.
      const picture = item.network === 'bluesky' && item.picture?.kind !== 'video' ? item.picture?.url.split('/').at(-1) : item.picture?.url;
      if (ids.has(item.id) || words && texts.has(words) || pictured && pictures.has(picture) || already >= perAuthor) continue;
      ids.add(item.id); texts.add(words); pictures.add(picture); authors.set(author, already + 1);
      posts.push(Object.freeze(item));
      if (posts.length === limit) break;
    }
    return Object.freeze({
      authority: false, costUsd: 0, days, retrievedAt: new Date(now()).toISOString(), posts,
      networks: answers.map(({ network, label, status }) => ({ network, label, status, shown: posts.filter(item => item.network === network).length })),
    });
  }

  const timed = signal => { const deadline = AbortSignal.timeout(SOCIAL_POST_LIMITS.timeoutMs); return signal ? AbortSignal.any([signal, deadline]) : deadline; };
  const request = (url, headers, signal, redirect) => fetchImpl(url, {
    method: 'GET', redirect, credentials: 'omit', referrerPolicy: 'no-referrer', headers, signal,
  });
  /** Reads one address. The network may move it once, and only to an address that is allowed too. */
  async function follow(url, headers, signal, allowed, code) {
    const response = await request(url, headers, signal, 'manual');
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const to = response.headers.get('location');
    let next = null;
    try { next = to && allowed(new URL(to, url)); } catch { /* An address that cannot be read is refused below. */ }
    if (!next) refuse(response, code, 'That moved to an address this connector does not read');
    response.body?.cancel?.().catch(() => {});
    return request(next, headers, signal, 'error');
  }
  const typeOf = response => (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  function refuse(response, code, message) {
    response.body?.cancel?.().catch(() => {});
    fail(code, message);
  }
  async function readAll(response, max, code, message) {
    const parts = [];
    let size = 0;
    for await (const part of response.body) {
      size += part.byteLength;
      if (size > max) fail(code, message);
      parts.push(part);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
    return bytes;
  }

  /** One picture named by a search result. Any other address, type or size is refused. */
  async function thumbnail(value, { signal } = {}) {
    const url = thumbnailUrl(value);
    if (!url) fail('SOCIAL_POSTS_PICTURE_REFUSED', 'That picture is not on a host this connector reads');
    const response = await follow(url, { Accept: 'image/webp,image/jpeg,image/png' }, timed(signal), thumbnailUrl, 'SOCIAL_POSTS_PICTURE_REFUSED'), type = typeOf(response);
    if (!response.ok || !THUMBNAIL_TYPES.has(type)) refuse(response, 'SOCIAL_POSTS_PICTURE_UNAVAILABLE', `The picture is unavailable (${response.status})`);
    return { type, bytes: await readAll(response, SOCIAL_POST_LIMITS.thumbnailMaxBytes, 'SOCIAL_POSTS_PICTURE_TOO_LARGE', 'The picture is too large') };
  }

  async function playlist(url, signal) {
    const response = await request(url, { Accept: PLAYLIST_TYPE }, signal, 'error');
    if (!response.ok || typeOf(response) !== PLAYLIST_TYPE) refuse(response, 'SOCIAL_POSTS_CLIP_UNAVAILABLE', `The clip is unavailable (${response.status})`);
    return new TextDecoder().decode(await readAll(response, PLAYLIST_MAX_BYTES, 'SOCIAL_POSTS_CLIP_UNAVAILABLE', 'The clip’s playlist is too long')).split(/\r?\n/);
  }

  /**
   * A clip for a preview. A file returns its stream, for the byte range asked for. A playlist returns parts, which are the
   * addresses of its first seconds at the smallest size. Ask for each part the same way. The caller serves both to its own page.
   */
  async function clip(value, { range, signal } = {}) {
    const url = clipUrl(value);
    if (!url || range !== undefined && !/^bytes=\d{1,12}-\d{0,12}$/.test(range)) fail('SOCIAL_POSTS_CLIP_REFUSED', 'That clip is not one this connector reads');
    const until = timed(signal);
    if (CLIP_PLAYLIST.test(url)) {
      const sizes = await playlist(url, until), choices = sizes.flatMap((line, index) => {
        const width = /^#EXT-X-STREAM-INF:.*?\bBANDWIDTH=(\d+)/.exec(line)?.[1];
        return width && sizes[index + 1] ? [{ width: Number(width), path: sizes[index + 1] }] : [];
      }).sort((a, b) => a.width - b.width);
      const chosen = choices.length ? httpsUrl(new URL(choices[0].path, url)) : null;
      if (!chosen?.startsWith(url.slice(0, -'playlist.m3u8'.length))) fail('SOCIAL_POSTS_CLIP_UNAVAILABLE', 'The clip’s playlist changed');
      const lines = await playlist(chosen, until), parts = [];
      let seconds = 0;
      for (let index = 0; index < lines.length && seconds < SOCIAL_POST_LIMITS.clipSeconds; index += 1) {
        const length = Number(/^#EXTINF:([\d.]+)/.exec(lines[index])?.[1]);
        const part = length > 0 && length <= 30 && lines[index + 1] ? clipUrl(new URL(lines[index + 1], chosen)) : null;
        if (part && CLIP_PART.test(part)) { parts.push({ url: part, seconds: length }); seconds += length; }
      }
      if (!parts.length) fail('SOCIAL_POSTS_CLIP_UNAVAILABLE', 'The clip has no part to play');
      return { type: PLAYLIST_TYPE, parts };
    }
    const wanted = CLIP_FILE.test(url) ? 'video/mp4' : 'video/mp2t', headers = { Accept: wanted, ...(range ? { Range: range } : {}) };
    // The deadline covers the first answer. A page then reads the file as slowly as it plays.
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), SOCIAL_POST_LIMITS.timeoutMs);
    const open = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
    try {
      const part = value => { const href = clipUrl(value); return href && CLIP_PART.test(href) ? href : null; };
      const response = await follow(url, headers, open, wanted === 'video/mp2t' ? part : () => null, 'SOCIAL_POSTS_CLIP_REFUSED');
      const contentRange = response.headers.get('content-range'), length = Number(response.headers.get('content-length')) || null;
      const total = Number(/\/(\d+)$/.exec(contentRange ?? '')?.[1]) || length;
      if (![200, 206].includes(response.status) || typeOf(response) !== wanted) refuse(response, 'SOCIAL_POSTS_CLIP_UNAVAILABLE', `The clip is unavailable (${response.status})`);
      if (!total || total > SOCIAL_POST_LIMITS.clipMaxBytes) refuse(response, 'SOCIAL_POSTS_CLIP_TOO_LARGE', 'The clip is too large');
      return { type: wanted, status: response.status, length, contentRange, body: response.body };
    } finally { clearTimeout(timer); }
  }

  return Object.freeze({ search, thumbnail, clip });
}
