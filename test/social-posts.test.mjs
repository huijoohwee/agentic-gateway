import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as connector from '../connectors/social-posts.mjs';

const { createSocialPosts, hashtagOf, mentions, socialSearchLinks, thumbnailUrl } = connector;
const NOW = Date.parse('2026-12-28T14:00:00Z'), THUMB = 'https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:a/one';
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const bluesky = (key, text, extra = {}) => ({
  uri: `at://did:plc:a/app.bsky.feed.post/${key}`, likeCount: 0, repostCount: 0, replyCount: 0, quoteCount: 0,
  author: { handle: `${key}.example`, displayName: key, labels: [] }, record: { text, createdAt: '2026-12-20T01:00:00Z' }, ...extra,
});
const mastodon = (id, content, extra = {}) => ({
  id, url: `https://social.example/@cook/${id}`, content, created_at: '2026-12-21T01:00:00Z', visibility: 'public', sensitive: false, spoiler_text: '',
  account: { acct: `cook${id}@social.example`, display_name: 'Cook', bot: false }, favourites_count: 1, reblogs_count: 0, replies_count: 0, media_attachments: [], ...extra,
});
function host(answers) {
  const calls = [];
  const fetchImpl = async (href, init) => { const url = new URL(href); calls.push({ url, init }); return answers(url, init); };
  return { calls, posts: createSocialPosts({ fetchImpl, now: () => NOW, sleep: async () => {} }) };
}

test('a search asks both networks, keeps matching posts and ranks them by reactions', async () => {
  const { calls, posts } = host(url => url.hostname === 'api.bsky.app' ? json({ posts: [
    bluesky('quiet', 'Lunch at Maxwell Food Centre'),
    bluesky('loud', 'MAXWELL  food centre queue', { likeCount: 9, repostCount: 2, replyCount: 1, embed: { images: [{ thumb: THUMB, alt: 'A queue' }] } }),
    bluesky('fuzzy', 'Maxwell opened a food court in the town centre', { likeCount: 99 }),
    bluesky('old', 'Maxwell Food Centre', { likeCount: 50, record: { text: 'Maxwell Food Centre', createdAt: '2026-10-01T00:00:00Z' } }),
  ] }) : json([mastodon('7', '<p>Kopi &amp; toast<br>at <a href="https://x.example">#MaxwellFoodCentre</a> &lt;3</p>')]));
  const result = await posts.search({ queries: [{ phrase: 'Maxwell Food Centre' }], tags: ['Maxwell Food Centre'], days: 30 });
  assert.deepEqual(result.posts.map(item => [item.network, item.reactions]), [['bluesky', 12], ['mastodon', 1], ['bluesky', 0]]);
  assert.deepEqual(result.posts[0].picture, { url: THUMB, kind: 'photo', alt: 'A queue' });
  assert.equal(result.posts[0].url, 'https://bsky.app/profile/did:plc:a/post/loud');
  assert.equal(result.posts[1].text, 'Kopi & toast at #MaxwellFoodCentre <3');
  assert.equal('searchText' in result.posts[0], false);
  assert.deepEqual(result.networks.map(item => [item.label, item.status, item.shown]), [['Bluesky', 'ok', 2], ['Mastodon', 'ok', 1]]);
  assert.equal(result.costUsd, 0);
  const [first, second] = calls;
  assert.equal(first.url.searchParams.get('q'), '"Maxwell Food Centre"');
  assert.equal(first.url.searchParams.get('since'), '2026-11-28T00:00:00.000Z');
  assert.equal(second.url.pathname, '/api/v1/timelines/tag/maxwellfoodcentre');
  for (const { init } of calls) assert.deepEqual([init.credentials, init.redirect, init.referrerPolicy, 'Authorization' in init.headers], ['omit', 'error', 'no-referrer', false]);
  await posts.search({ queries: [{ phrase: 'Maxwell Food Centre' }], tags: ['Maxwell Food Centre'], days: 30 });
  assert.equal(calls.length, 2, 'a repeated search is answered from memory');
});

test('posts whose author or label asks for care are left out', async () => {
  const { posts } = host(url => url.hostname === 'api.bsky.app' ? json({ posts: [
    bluesky('signedin', 'laksa', { author: { handle: 'a.example', labels: [{ val: '!no-unauthenticated' }] } }),
    bluesky('adult', 'laksa', { labels: [{ val: 'porn' }] }), bluesky('robot', 'laksa', { author: { handle: 'b.example', labels: [{ val: 'bot' }] } }),
    bluesky('fine', 'laksa'),
  ] }) : json([mastodon('1', 'a', { sensitive: true }), mastodon('2', 'b', { spoiler_text: 'cw' }), mastodon('3', 'c', { visibility: 'unlisted' }),
    mastodon('4', 'd', { account: { acct: 'r', bot: true } }), mastodon('5', 'e', { account: { acct: 'n', noindex: true } }), mastodon('6', 'f', { url: 'javascript:alert(1)' })]));
  const result = await posts.search({ queries: [{ words: ['laksa'] }], tags: ['laksa'] });
  assert.deepEqual(result.posts.map(item => item.id), ['bluesky-did:plc:a-fine']);
});

test('one malformed record is left out and never hides the rest', async () => {
  const odd = [null, 1, {}, bluesky('labels', 'laksa', { labels: { val: 'porn' } }), bluesky('facets', 'laksa', { record: { text: 'laksa', createdAt: '2026-12-20T01:00:00Z', facets: {} } }),
    bluesky('images', 'laksa', { embed: { images: [null] } })];
  const { posts } = host(url => url.hostname === 'api.bsky.app' ? json({ posts: [...odd, bluesky('fine', 'laksa')] })
    : json([null, {}, mastodon('8', 'no account', { account: {} }), mastodon('9', 'fine')]));
  const result = await posts.search({ queries: [{ words: ['laksa'] }], tags: ['laksa'] });
  assert.deepEqual(result.posts.map(item => item.id).sort(), ['bluesky-did:plc:a-fine', 'mastodon-9']);
  assert.deepEqual(result.networks.map(item => item.status), ['ok', 'ok']);
});

test('repeats, busy authors and posts without a picture can be left out', async () => {
  const picture = { embed: { external: { thumb: THUMB, title: 'Laksa' } } }, author = { handle: 'one.example' };
  const { posts } = host(url => url.hostname === 'api.bsky.app' ? json({ posts: [
    bluesky('a', 'laksa one', { ...picture, author }), bluesky('b', 'laksa two', { ...picture, author }), bluesky('c', 'Laksa  one', picture), bluesky('d', 'laksa four'),
    bluesky('e', 'laksa five', { embed: { external: { thumb: 'https://elsewhere.example/x.jpg' } } }),
  ] }) : json([]));
  const result = await posts.search({ queries: [{ words: ['laksa'] }], perAuthor: 1, pictured: true });
  assert.equal(result.posts.length, 1);
  assert.equal(result.posts[0].picture.kind, 'link');
  assert.equal(result.networks[1].status, 'not-asked');
});

test('one network that fails never hides the other, and the reason is kept', async () => {
  const down = host(url => url.hostname === 'api.bsky.app' ? json({ posts: [bluesky('a', 'laksa')] }) : new Response('no', { status: 500 }));
  const one = await down.posts.search({ queries: [{ words: ['laksa'] }], tags: ['laksa'] });
  assert.deepEqual([one.posts.length, one.networks.map(item => item.status)], [1, ['ok', 'unavailable']]);
  const busy = host(url => url.hostname === 'api.bsky.app' ? new Response('', { status: 429 }) : json({ changed: true }));
  const none = await busy.posts.search({ queries: [{ words: ['laksa'] }], tags: ['laksa'] });
  assert.deepEqual([none.posts.length, none.networks.map(item => item.status)], [0, ['busy', 'unavailable']]);
});

test('a search needs bounded words', async () => {
  const { calls, posts } = host(() => json([]));
  for (const query of [{}, { queries: [{}] }, { queries: [{ phrase: '""' }] }, { queries: [{ phrase: 'x'.repeat(121) }] }, { tags: Array(5).fill('a') },
    { tags: ['a'], days: 366 }, { tags: ['a'], limit: 0 }, { queries: Array(5).fill({ phrase: 'a' }) }])
    await assert.rejects(posts.search(query), { code: 'SOCIAL_POSTS_INVALID_QUERY' });
  assert.equal(calls.length, 0);
});

test('pictures come only from the networks’ own hosts, by type and size', async () => {
  const answers = { ok: () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/webp' } }),
    page: () => new Response('<script>', { headers: { 'Content-Type': 'text/html' } }),
    big: () => new Response(new Uint8Array(1_000_001), { headers: { 'Content-Type': 'image/png' } }) };
  const { calls, posts } = host(url => answers[url.pathname.split('/').at(-1)]());
  const at = name => `https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:a/${name}`;
  assert.deepEqual(await posts.thumbnail(at('ok')), { type: 'image/webp', bytes: new Uint8Array([1, 2, 3]) });
  await assert.rejects(posts.thumbnail(at('page')), { code: 'SOCIAL_POSTS_PICTURE_UNAVAILABLE' });
  await assert.rejects(posts.thumbnail(at('big')), { code: 'SOCIAL_POSTS_PICTURE_TOO_LARGE' });
  for (const url of ['http://cdn.bsky.app/img/feed_thumbnail/plain/a', 'https://cdn.bsky.app/other', 'https://cdn.bsky.app/img/feed_thumbnail/plain/../../x',
    'https://files.mastodon.social.evil.example/a', 'https://files.mastodon.social:8443/a', 'https://u@files.mastodon.social/a', 'https://127.0.0.1/a', null])
    await assert.rejects(posts.thumbnail(url), { code: 'SOCIAL_POSTS_PICTURE_REFUSED' }, String(url));
  assert.equal(calls.length, 3);
  assert.equal(thumbnailUrl('https://files.mastodon.social/cache/a.jpg'), 'https://files.mastodon.social/cache/a.jpg');
});

test('names, words and links are read the way people write them', () => {
  assert.equal(hashtagOf('People’s Park Food Centre'), 'peoplesparkfoodcentre');
  assert.equal(mentions('Café at People’s Park, Singapore!', ["people's park", 'cafe']), true);
  assert.equal(mentions('Singaporean food', ['singapore']), false);
  assert.equal(mentions('今天去2007饮食中心吃饭', ['2007饮食中心']), true, 'Chinese has no spaces between words');
  assert.deepEqual(socialSearchLinks('Laksa & kopi').map(item => item.label), ['TikTok', 'Instagram', 'YouTube', 'Reddit']);
  assert.ok(socialSearchLinks('Laksa & kopi').every(item => item.url.endsWith('=Laksa%20%26%20kopi')));
});

test('the type file names every export', () => {
  const types = readFileSync(new URL('../connectors/social-posts.d.mts', import.meta.url), 'utf8');
  for (const name of Object.keys(connector)) assert.ok(types.includes(name), name);
});
