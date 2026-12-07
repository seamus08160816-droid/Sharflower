import test from 'node:test';
import assert from 'node:assert/strict';

test('worker routes app controls and queue without tab APIs; preferences and room identity survive disconnect', async t => {
  const stored = { settings: { sharePlayback: false }, spotifyAuth: { clientId: 'a'.repeat(32), accessToken: 'private-access', refreshToken: 'private-refresh', expiresAt: 1e15 },
    credentials: { 'https://sharflower-music-rooms.lucidchant5.chatgpt.site': 'room-token' }, snapshot: { self: { id: 'self', sharePlayback: false }, room: { id: 'room' }, members: [], rooms: [{ id: 'room' }] } };
  const listeners = [], events = () => ({ addListener() {} }); let tabGets = 0; const writes = [];
  const previousChrome = globalThis.chrome, previousSocket = globalThis.WebSocket;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).startsWith('https://api.spotify.com/')) {
      assert.equal(options.headers.Authorization, 'Bearer private-access');
      if (options.method !== 'GET') { writes.push({ url, options }); return new Response(null, { status: 204 }); }
      return Response.json({ device: { id: 'mac', name: 'Mac' }, is_playing: true,
        item: { id: '0VjIjW4GlUZAMYd2vXMi3b', type: 'track', name: 'Native app song', artists: [{ name: 'Artist' }] } });
    }
    return Response.json(stored.snapshot);
  });
  globalThis.WebSocket = class { static OPEN = 1; static CONNECTING = 0; readyState = 0; close() {} };
  globalThis.chrome = {
    runtime: { id: 'abcdefghijklmnopabcdefghijklmnop', getURL: path => `chrome-extension://abcdefghijklmnopabcdefghijklmnop/${path}`,
      async sendMessage() {}, onMessage: { addListener(fn) { listeners.push(fn); } }, onStartup: events(), onInstalled: events() },
    storage: { local: { async get() { return structuredClone(stored); }, async setAccessLevel() {}, async set(value) { Object.assign(stored, structuredClone(value)); } } },
    permissions: { async contains() { return true; }, onAdded: events(), onRemoved: events() },
    alarms: { async create() {}, onAlarm: events() },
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
  await rpc({ type: 'UPDATE_SETTINGS', patch: { preferredSource: 'web' } }); assert.equal((await rpc({ type: 'GET_APP' })).controls.connected, false);
  await rpc({ type: 'UPDATE_SETTINGS', patch: { preferredSource: 'spotify-app' } }); assert.equal((await rpc({ type: 'GET_APP' })).controls.connected, true);
  await rpc({ type: 'SPOTIFY_DISCONNECT' }); state = await rpc({ type: 'GET_APP' });
  assert.equal(state.controls.connected, false); assert.equal(state.room.id, 'room'); assert.equal(stored.credentials[state.settings.serverUrl], 'room-token');
});
