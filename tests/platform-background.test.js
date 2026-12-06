import test from 'node:test';
import assert from 'node:assert/strict';

test('worker routes each platform to its own queue adapter and rejects cross-platform or spoofed reports', async t => {
  const stored = {}, listeners = [], executed = [];
  const event = () => ({ addListener() {} });
  const tabs = new Map([
    [1, { id: 1, windowId: 1, active: true, url: 'https://music.youtube.com/' }],
    [2, { id: 2, windowId: 2, active: true, url: 'https://open.spotify.com/' }],
    [3, { id: 3, windowId: 3, active: true, url: 'https://music.apple.com/us/browse' }]
  ]);
  const own = { id: 'self', displayName: 'Test', sharePlayback: true, shareLastActive: true }, snapshot = { self: own, room: null, members: [] };
  const previousChrome = globalThis.chrome, previousSocket = globalThis.WebSocket;
  globalThis.WebSocket = class { static OPEN = 1; static CONNECTING = 0; readyState = 0; close() { this.readyState = 3; } };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/v1/session') return Response.json({ token: 'a'.repeat(64), state: snapshot });
    if (path === '/v1/me' && options?.method === 'PATCH') Object.assign(own, JSON.parse(options.body));
    return Response.json(path === '/v1/me' && options?.method === 'DELETE' ? { ok: true } : snapshot);
  });
  globalThis.chrome = {
    storage: { local: { async setAccessLevel() {}, async get() { return stored; }, async set(value) { Object.assign(stored, value); } } },
    alarms: { async create() {}, onAlarm: event() },
    windows: { async get(id) { return { id, state: 'normal' }; }, async update() {}, onFocusChanged: event() },
    tabs: { async get(id) { return tabs.get(id); }, async query(query) { return [...tabs.values()].filter(tab => !query.active || tab.active); }, async sendMessage() { return { ok: true }; }, async create() {}, onActivated: event(), onRemoved: event(), onUpdated: event() },
    runtime: { getURL: path => `chrome-extension://abcdefghijklmnopabcdefghijklmnop/${path}`, async sendMessage() {}, onMessage: { addListener(fn) { listeners.push(fn); } }, onStartup: event(), onInstalled: event() },
    scripting: { async executeScript(value) { executed.push(value); return [{ result: { ok: true } }]; } },
    permissions: { onAdded: event(), onRemoved: event() }
  };
  await import(`../extension/background.js?multi=${Date.now()}`);
  const send = (message, sender = { url: chrome.runtime.getURL('settings.html') }) => new Promise(resolve => listeners[0](message, sender, resolve));
  t.after(async () => {
    await send({ type: 'API', path: '/v1/me', method: 'DELETE' });
    globalThis.chrome = previousChrome; globalThis.WebSocket = previousSocket;
  });
  assert.equal((await send({ type: 'CONNECT', serverUrl: 'http://localhost:4317', displayName: 'Test' })).ok, true);
  await send({ type: 'UPDATE_SETTINGS', patch: { sharePlayback: false } });
  const tracks = {
    1: { title: 'YouTube', type: 'track', sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' },
    2: { title: 'Spotify', type: 'track', sourceUrl: 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b' },
    3: { title: 'Apple', type: 'track', sourceUrl: 'https://music.apple.com/us/song/123456789' }
  };
  const report = (id, state, sequence = 1, track = tracks[id]) => send({ type: 'SOURCE_REPORT', data: { sequence, state, track, capabilities: { queue: true, play: true, next: true, previous: true } } }, { url: tabs.get(id).url, tab: tabs.get(id), frameId: 0, documentId: `document-${id}` });
  await report(1, 'playing');
  assert.equal((await send({ type: 'QUEUE_NEXT', url: 'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh' })).ok, false);
  assert.equal(executed.length, 0);
  await report(1, 'paused', 2); await report(2, 'playing');
  let response = await send({ type: 'QUEUE_NEXT', url: 'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh' });
  assert.equal(response.ok, true, response.error);
  assert.equal(executed.at(-1).func.name, 'queueSpotifyInPage'); assert.equal(executed.at(-1).target.tabId, 2);
  assert.equal((await send({ type: 'GET_APP' })).data.controls.platform, 'spotify');
  assert.equal((await report(2, 'playing', 2, tracks[3])).ok, false, 'a Spotify tab cannot claim Apple Music playback');
  await report(2, 'paused', 3); await report(3, 'playing');
  response = await send({ type: 'QUEUE_NEXT', itemType: 'album', url: 'https://music.apple.com/us/album/987654321' });
  assert.equal(response.ok, true, response.error);
  assert.equal(executed.at(-1).func.name, 'queueAppleMusicInPage'); assert.equal(executed.at(-1).target.tabId, 3);
  assert.deepEqual(executed.at(-1).args, ['987654321', '123456789', 'album']);
  const count = executed.length;
  assert.equal((await send({ type: 'QUEUE_NEXT', url: 'https://music.youtube.com/watch?v=lmnopqrstuv' })).ok, false);
  assert.equal(executed.length, count);
});
