import test from 'node:test';
import assert from 'node:assert/strict';

test('worker routes app controls and queue without tab APIs; preferences and room identity survive disconnect', async t => {
  const stored = { settings: { sharePlayback: false }, spotifyAuth: { clientId: 'a'.repeat(32), accessToken: 'private-access', refreshToken: 'private-refresh', expiresAt: 1e15 },
    credentials: { 'https://sharflower-music-rooms.lucidchant5.chatgpt.site': 'room-token' }, snapshot: { self: { id: 'self', sharePlayback: false }, room: { id: 'room' }, members: [], rooms: [{ id: 'room' }] } };
  const listeners = [], events = () => ({ addListener() {} }); let tabGets = 0, socket, alarm; const writes = [];
  const previousChrome = globalThis.chrome, previousSocket = globalThis.WebSocket;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).startsWith('https://api.spotify.com/')) {
      assert.equal(options.headers.Authorization, 'Bearer private-access');
      if (new URL(url).pathname === '/v1/search') return Response.json({ tracks: { items: [{ id: '0000000000000000000002', type: 'track', name: 'Cross song', artists: [{ name: 'Artist' }], duration_ms: 180_000 }] } });
      if (options.method !== 'GET') { writes.push({ url, options }); return new Response(null, { status: 204 }); }
      if (writes.at(-1)?.options.body) return Response.json({ device: { id: 'mac', name: 'Mac' }, is_playing: true, progress_ms: 10_000,
        item: { id: '0000000000000000000002', type: 'track', name: 'Cross song', duration_ms: 180_000, artists: [{ name: 'Artist' }] } });
      return Response.json({ device: { id: 'mac', name: 'Mac' }, is_playing: true,
        item: { id: '0VjIjW4GlUZAMYd2vXMi3b', type: 'track', name: 'Native app song', artists: [{ name: 'Artist' }] } });
    }
    return Response.json(stored.snapshot);
  });
  globalThis.WebSocket = class { static OPEN = 1; static CONNECTING = 0; readyState = 0; constructor() { socket = this; } close() {} };
  globalThis.chrome = {
    runtime: { id: 'abcdefghijklmnopabcdefghijklmnop', getURL: path => `chrome-extension://abcdefghijklmnopabcdefghijklmnop/${path}`,
      async sendMessage() {}, onMessage: { addListener(fn) { listeners.push(fn); } }, onStartup: events(), onInstalled: events() },
    storage: { local: { async get() { return structuredClone(stored); }, async setAccessLevel() {}, async set(value) { Object.assign(stored, structuredClone(value)); } } },
    permissions: { async contains() { return true; }, onAdded: events(), onRemoved: events() },
    alarms: { async create() {}, onAlarm: { addListener(fn) { alarm = fn; } } },
    tabs: { async query() { return []; }, async get() { tabGets++; throw Error('app sources must never call tabs.get'); }, onActivated: events(), onUpdated: events(), onRemoved: events() },
    windows: { onFocusChanged: events() }
  };
  await import(`../extension/background.js?apps=${Date.now()}`);
  const send = (message, sender = { url: chrome.runtime.getURL('settings.html') }) => new Promise(resolve => listeners[0](message, sender, resolve));
  const rpc = async message => { const result = await send(message); assert.equal(result.ok, true, result.error); return result.data; };
  t.after(async () => { await send({ type: 'SPOTIFY_DISCONNECT' }); await send({ type: 'API', path: '/v1/me', method: 'DELETE' }); globalThis.chrome = previousChrome; globalThis.WebSocket = previousSocket; });
  let state;
  for (let n = 0; n < 50; n++) { state = await rpc({ type: 'GET_APP' }); if (state.source) break; await new Promise(resolve => setTimeout(resolve, 2)); }
  assert.equal(state.source.title, 'Native app song'); assert.equal(state.controls.kind, 'app');
  assert.doesNotMatch(JSON.stringify(state), /private-access|private-refresh|room-token/);
  assert.equal((await send({ type: 'SPOTIFY_DISCONNECT' }, { url: 'https://music.youtube.com/', tab: { id: 1 }, frameId: 0 })).ok, false, 'content scripts cannot access account settings');
  await rpc({ type: 'CONTROL', action: 'pause' }); await rpc({ type: 'QUEUE_NEXT', itemType: 'track', url: 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b' });
  assert.equal(tabGets, 0); assert.equal(writes.length, 2);
  const now = Date.now();
  const next = structuredClone(stored.snapshot); next.serverTime = now;
  next.members = [{ id: 'friend', displayName: 'Friend', online: true, sharePlayback: true, playback: { state: 'playing', receivedAt: now,
    track: { title: 'Cross song', artist: 'Artist', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' }, timing: { positionMs: 10_000, durationMs: 180_000, rate: 1 } } }];
  socket.onmessage({ data: JSON.stringify({ type: 'snapshot', data: next }) });
  await rpc({ type: 'START_FOLLOW', userId: 'friend', roomId: 'room' });
  for (let n = 0; n < 50 && (await rpc({ type: 'GET_APP' })).following.status !== 'verifying'; n++) await new Promise(resolve => setTimeout(resolve, 2));
  assert.equal((await rpc({ type: 'GET_APP' })).following.positionSynced, false);
  await new Promise(resolve => setTimeout(resolve, 5));
  alarm({ name: 'sharflower-reconnect' });
  for (let n = 0; n < 50 && (await rpc({ type: 'GET_APP' })).following.status !== 'following'; n++) await new Promise(resolve => setTimeout(resolve, 2));
  state = await rpc({ type: 'GET_APP' });
  assert.equal(state.following.status, 'following'); assert.equal(state.following.matchedTrack.platform, 'spotify'); assert.equal(state.following.positionSynced, true);
  assert.deepEqual(JSON.parse(writes.at(-1).options.body).uris, ['spotify:track:0000000000000000000002']);
  assert.equal(tabGets, 0, 'cross-platform matching for Spotify Connect uses its account API instead of tab APIs');
  assert.doesNotMatch(JSON.stringify(state), /private-access|private-refresh|room-token/); await rpc({ type: 'STOP_FOLLOW' });
  await rpc({ type: 'UPDATE_SETTINGS', patch: { preferredSource: 'web' } }); assert.equal((await rpc({ type: 'GET_APP' })).controls.connected, false);
  await rpc({ type: 'UPDATE_SETTINGS', patch: { preferredSource: 'spotify-app' } }); assert.equal((await rpc({ type: 'GET_APP' })).controls.connected, true);
  await rpc({ type: 'SPOTIFY_DISCONNECT' }); state = await rpc({ type: 'GET_APP' });
  assert.equal(state.controls.connected, false); assert.equal(state.room.id, 'room'); assert.equal(stored.credentials[state.settings.serverUrl], 'room-token');
});
