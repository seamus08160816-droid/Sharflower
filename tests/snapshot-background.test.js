import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../extension/shared.js';

test('late snapshots cannot remove a newer recommendation, restore offline presence, or reverse playback state', async t => {
  const saved = { settings: { ...DEFAULT_SETTINGS, sharePlayback: false }, credentials: { [DEFAULT_SETTINGS.serverUrl]: 'a'.repeat(64) } };
  const previousChrome = globalThis.chrome, previousSocket = globalThis.WebSocket, listeners = [], event = () => ({ addListener() {} });
  let socket;
  globalThis.WebSocket = class { static OPEN = 1; static CONNECTING = 0; readyState = 0; constructor() { socket = this; } close() {} };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  globalThis.chrome = {
    storage: { local: { async setAccessLevel() {}, async get() { return saved; }, async set(value) { Object.assign(saved, value); } } },
    runtime: { getURL: path => `chrome-extension://abcdefghijklmnopabcdefghijklmnop/${path}`, async sendMessage() {}, onMessage: { addListener(fn) { listeners.push(fn); } }, onStartup: event(), onInstalled: event() },
    alarms: { async create() {}, onAlarm: event() }, windows: { onFocusChanged: event() },
    tabs: { async query() { return []; }, onActivated: event(), onRemoved: event(), onUpdated: event() }, permissions: { onAdded: event(), onRemoved: event() }
  };
  await import(`../extension/background.js?snapshot-order=${Date.now()}`);
  const send = message => new Promise(resolve => listeners[0](message, { url: chrome.runtime.getURL('settings.html') }, resolve));
  t.after(async () => { await send({ type: 'API', path: '/v1/me', method: 'DELETE' }); globalThis.chrome = previousChrome; globalThis.WebSocket = previousSocket; });
  await send({ type: 'GET_APP' });
  const track = { title: '친구의 곡', platform: 'youtube-music', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' };
  const fresh = { self: { id: 'self', sharePlayback: false }, room: { id: 'room' }, roomRevision: 1, serverTime: 2000,
    members: [{ id: 'friend', online: false, playback: { state: 'paused', track }, recommendation: { id: 'new', item: track } }] };
  const push = async value => { socket.onmessage({ data: JSON.stringify({ type: 'snapshot', data: value }) }); return (await send({ type: 'GET_APP' })).data; };
  await push(fresh);
  const old = structuredClone(fresh); old.serverTime = 1000; old.members[0].online = true; old.members[0].playback.state = 'playing'; old.members[0].recommendation = null;
  let state = await push(old);
  assert.equal(state.members[0].recommendation.id, 'new'); assert.equal(state.members[0].online, false); assert.equal(state.members[0].playback.state, 'paused');
  state = await push({ ...fresh, roomRevision: 2, room: { id: 'other' }, serverTime: 1900 });
  assert.equal(state.room.id, 'other', 'a newer room revision takes priority over a small server clock skew');
  const sender = { url: 'https://example.com', tab: { id: 1 }, frameId: 0 };
  const result = await new Promise(resolve => listeners[0]({ type: 'SET_OVERLAY_MINIMIZED', minimized: true }, sender, resolve));
  assert.equal(result.ok, true); assert.equal(saved.settings.overlayMinimized, true);
  assert.equal((await send({ type: 'GET_APP' })).data.settings.overlayMinimized, true);
  await send({ type: 'UPDATE_SETTINGS', patch: { maxVisibleFriends: -1 } }); assert.equal(saved.settings.maxVisibleFriends, 0);
});
