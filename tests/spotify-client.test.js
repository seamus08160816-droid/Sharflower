import test from 'node:test';
import assert from 'node:assert/strict';
import { SpotifyClient } from '../extension/spotify-client.js';
const id = 'a'.repeat(32), trackId = '0VjIjW4GlUZAMYd2vXMi3b';
const playback = (device = 'desktop') => ({ device: { id: device, name: 'My Mac', is_restricted: false }, is_playing: true,
  item: { id: trackId, type: 'track', name: 'Song', artists: [{ name: 'Artist' }], album: { images: [{ url: 'https://i.scdn.co/image/test' }] } } });
function client(fetch, auth = {}) {
  const data = { spotifyAuth: { clientId: id, ...auth } }, writes = [];
  const storage = { async get() { return structuredClone(data); }, async set(value) { writes.push(structuredClone(value)); Object.assign(data, structuredClone(value)); } };
  const identity = { getRedirectURL: () => 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/spotify' };
  const spotify = new SpotifyClient({ storage, identity, fetch, now: () => 100_000 });
  return { spotify, data, identity, writes };
}
test('catalog matching search is bounded, authenticated only to Spotify and exports only song metadata', async () => {
  const { spotify } = client(async (url, options) => {
    const parsed = new URL(url); assert.equal(parsed.origin, 'https://api.spotify.com'); assert.equal(parsed.pathname, '/v1/search');
    assert.equal(parsed.searchParams.get('limit'), '10'); assert.equal(parsed.searchParams.get('type'), 'track'); assert.ok(parsed.searchParams.get('q').length <= 250);
    assert.equal(options.headers.Authorization, 'Bearer private-access');
    return Response.json({ tracks: { items: [{ type: 'track', id: trackId, name: 'Song', artists: [{ name: 'Artist' }], album: { name: 'Album' }, duration_ms: 180_000, privateToken: 'DO_NOT_EXPORT' }, { type: 'episode', id: trackId }, { type: 'track', id: trackId, is_playable: false }] } });
  }, { accessToken: 'private-access', expiresAt: 1e15 });
  await spotify.init(); const candidates = await spotify.search({ title: 'a'.repeat(400), artist: 'Artist' });
  assert.equal(candidates.length, 1); assert.equal(candidates[0].durationMs, 180_000); assert.equal(candidates[0].album, 'Album');
  assert.doesNotMatch(JSON.stringify(candidates), /private-access|DO_NOT_EXPORT/);
  await assert.rejects(spotify.api('/search?q=x', { method: 'POST' }), /허용되지/);
});
test('Spotify OAuth uses S256 PKCE, validates state and keeps tokens out of view', async () => {
  let verifier, challenge;
  const { spotify, identity } = client(async (url, options) => {
    assert.equal(url, 'https://accounts.spotify.com/api/token');
    const body = new URLSearchParams(options.body); verifier = body.get('code_verifier');
    assert.equal(body.get('client_secret'), null); assert.equal(body.get('client_id'), id);
    return Response.json({ access_token: 'private-access', refresh_token: 'private-refresh', expires_in: 3600 });
  });
  await spotify.init();
  identity.launchWebAuthFlow = async options => {
    const url = new URL(options.url); challenge = url.searchParams.get('code_challenge');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    return `${identity.getRedirectURL()}?code=code&state=${url.searchParams.get('state')}`;
  };
  await spotify.connect();
  assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url'), challenge);
  assert.equal(spotify.view().authorized, true); assert.doesNotMatch(JSON.stringify(spotify.view()), /private-access|private-refresh/);
  identity.launchWebAuthFlow = async () => `${identity.getRedirectURL()}?code=code&state=forged`;
  await assert.rejects(spotify.connect(), /로그인 응답/);
});
test('late OAuth and refresh responses cannot restore a disconnected account', async () => {
  let resolveLogin;
  const { spotify, identity, data } = client(() => { throw Error('should not exchange'); });
  await spotify.init();
  identity.launchWebAuthFlow = () => new Promise(resolve => { resolveLogin = resolve; });
  const pending = spotify.connect();
  while (!resolveLogin) await new Promise(resolve => setImmediate(resolve));
  await spotify.disconnect(); resolveLogin(`${identity.getRedirectURL()}?code=x&state=bad`);
  await assert.rejects(pending, /변경/); assert.equal(spotify.view().authorized, false);
  let resolveRefresh;
  spotify.auth = { clientId: id, refreshToken: 'old' };
  spotify.fetch = () => new Promise(resolve => { resolveRefresh = resolve; });
  const refresh = spotify.access(); await spotify.disconnect();
  resolveRefresh(Response.json({ access_token: 'late', refresh_token: 'late', expires_in: 3600 }));
  await assert.rejects(refresh, /변경/); assert.equal(data.spotifyAuth.accessToken, undefined);
});
test('token refresh is single flight; a 401 refreshes once; 429 backs off without retrying mutations', async () => {
  let refreshes = 0, calls = 0;
  const { spotify } = client(async url => {
    if (url.includes('/api/token')) { refreshes++; return Response.json({ access_token: `access${refreshes}`, expires_in: 3600 }); }
    calls++; return calls === 1 ? new Response('', { status: 401 }) : Response.json(playback());
  }, { refreshToken: 'refresh' });
  await spotify.init(); await Promise.all([spotify.access(), spotify.access(), spotify.access()]); assert.equal(refreshes, 1);
  assert.equal((await spotify.read()).track.title, 'Song'); assert.equal(refreshes, 2); assert.equal(calls, 2);
  spotify.fetch = async () => { calls++; return new Response('', { status: 429, headers: { 'Retry-After': '60' } }); };
  await assert.rejects(spotify.api('/me/player/next', { method: 'POST' }), /요청이 많/);
  const before = calls; await assert.rejects(spotify.api('/me/player/next', { method: 'POST' }), /요청이 많/); assert.equal(calls, before);
  assert.equal(spotify.cooldown, 160_000);
});
test('read respects private sessions and unsupported items; device changes prevent commands', async () => {
  let current = playback(), mutations = [];
  const { spotify } = client(async (url, options) => {
    if (options.method === 'GET') return Response.json(current);
    mutations.push({ url, options }); return new Response(null, { status: 204 });
  }, { accessToken: 'valid', expiresAt: 1e9 });
  await spotify.init(); const source = await spotify.read(); assert.equal(source.documentId, 'desktop'); assert.equal(source.capabilities.queue, true);
  current.device.is_private_session = true; assert.equal(await spotify.read(), null);
  current = playback('phone'); await assert.rejects(spotify.control('next', 'desktop'), /기기가 변경/); assert.equal(mutations.length, 0);
  await spotify.control('next', 'phone'); assert.match(mutations.at(-1).url, /next\?device_id=phone/);
  await spotify.queue({ sourceUrl: `https://open.spotify.com/track/${trackId}`, type: 'track' }, 'phone');
  assert.match(mutations.at(-1).url, /uri=spotify%3Atrack%3A/);
  await assert.rejects(spotify.queue({ sourceUrl: `https://open.spotify.com/album/${trackId}`, type: 'album' }, 'phone'), /곡 단위/);
  current.device.is_restricted = true; assert.equal((await spotify.read()).capabilities.play, false);
  current = playback(); current.item.is_local = true; assert.equal((await spotify.read()).track, null);
});
test('uncertain network failures do not repeat skips and canceled follow does not send playback', async () => {
  let writes = 0;
  const { spotify } = client(async (url, options) => {
    if (options.method === 'GET') return Response.json(playback());
    writes++; throw Error('network timeout');
  }, { accessToken: 'valid', expiresAt: 1e9 });
  await spotify.init(); await assert.rejects(spotify.control('next', 'desktop'), /timeout/); assert.equal(writes, 1);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(spotify.follow({ sourceUrl: `https://open.spotify.com/track/${trackId}` }, 'playing', 'desktop', controller.signal)); assert.equal(writes, 1);
});

test('Spotify app starts at the projected position and seeks paused tracks without resuming them', async () => {
  const writes = [];
  const { spotify } = client(async (url, options) => { if (options.method === 'GET') return Response.json(playback()); writes.push({ url, options }); return new Response(null, { status: 204 }); }, { accessToken: 'valid', expiresAt: 1e9 });
  await spotify.init();
  const track = { sourceUrl: `https://open.spotify.com/track/${trackId}` }, timing = { positionMs: 30_000, durationMs: 200_000, rate: 1, sampledAt: 98_000 };
  const result = await spotify.follow(track, 'playing', 'desktop', undefined, timing);
  assert.equal(result.verifyPlayback, true); assert.equal(result.positionSynced, false);
  assert.equal(JSON.parse(writes[0].options.body).position_ms, 32_000);
  await spotify.follow(track, 'paused', 'desktop', undefined, timing);
  assert.match(writes[1].url, /pause\?/); assert.match(writes[2].url, /seek\?.*position_ms=30000/);
});
