import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

test('extension worker routes own controls, rejects stale source reports, and keeps offline filtering local', async t => {
  const app = createApp(); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const storage = {}; const listeners = []; const delivered = [];
  const injected = []; let queueResult = { ok: true }; let queueHold; let musicUrl = 'https://music.youtube.com/';
  const updatedTabs = [], updatedWindows = [], createdTabs = [];
  let windowState = 'maximized'; let sourceClosed = false;
  const fetchActual = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const address = new URL(url);
    if (address.pathname === '/v1/session' && options?.method === 'POST') {
      // Model an existing server that still creates accounts with sharing off.
      const response = await fetchActual(url, options);
      const result = await response.json();
      const state = await fetchActual(`${address.origin}/v1/me`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${result.token}` }, body: JSON.stringify({ sharePlayback: false }) });
      return Response.json({ ...result, state: await state.json() }, { status: response.status });
    }
    if (address.origin !== 'https://music.youtube.com') return fetchActual(url, options);
    const title = address.searchParams.get('hl') === 'ja' ? '日本語の曲名' : 'English title';
    return new Response(`<meta property="og:url" content="https://music.youtube.com/watch?v=abcdefghijk"><meta property="og:title" content="${title}">`);
  });
  const event = () => ({ addListener() {} });
  const extensionUrl = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/';
  globalThis.chrome = {
    storage: { local: {
      async setAccessLevel(value) { storage.access = value.accessLevel; },
      async get() { return storage; }, async set(value) { Object.assign(storage, value); }
    } },
    alarms: { async create() {}, onAlarm: event() },
    windows: {
      async getLastFocused() { return { id: 1, focused: true }; },
      async get(id) { return { id, state: windowState }; },
      async update(id, patch) { updatedWindows.push({ id, patch }); }, onFocusChanged: event()
    },
    tabs: {
      async get(id) { if (id === 1 && sourceClosed) throw new Error('Tab closed'); return { id, windowId: 1, url: id === 1 ? musicUrl : 'https://example.com/' }; },
      async update(id, patch) { updatedTabs.push({ id, patch }); },
      async query(query) {
        const tabs = [
          { id: 1, windowId: 1, active: false, url: 'https://music.youtube.com/' },
          { id: 2, windowId: 1, active: true, url: 'https://example.com/' },
          { id: 3, windowId: 2, active: true, url: 'https://second.example.com/' },
          { id: 4, windowId: 3, active: true, url: 'chrome://extensions/' }
        ];
        return query.active ? tabs.filter(tab => tab.active) : tabs;
      },
      async sendMessage(tabId, message, options) { delivered.push({ tabId, message, options }); return { ok: true }; },
      async create(options) { createdTabs.push(options); }, onActivated: event(), onRemoved: event(), onUpdated: event()
    },
    runtime: {
      getURL: path => extensionUrl + path,
      onMessage: { addListener(listener) { listeners.push(listener); } },
      async sendMessage() {}, onStartup: event(), onInstalled: event()
    },
    permissions: { async getAll() { return { origins: [] }; }, onAdded: event(), onRemoved: event() },
    scripting: { async getRegisteredContentScripts() { return []; }, async executeScript(options) {
      if (!options.func) return [];
      injected.push(options); if (queueHold) await queueHold;
      return [{ result: queueResult }];
    } }
  };
  await import(`../extension/background.js?test=${Date.now()}`);
  const ui = { url: extensionUrl + 'settings.html' };
  function send(message, sender = ui) {
    return new Promise(resolve => { const result = listeners[0](message, sender, resolve); assert.equal(result, true); });
  }
  t.after(async () => {
    await send({ type: 'API', path: '/v1/me', method: 'DELETE' });
    await app.close(); delete globalThis.chrome;
  });
  let result = await send({ type: 'CONNECT', serverUrl: base, displayName: '나' });
  assert.equal(result.ok, true);
  const visibility = tab => send({ type: 'GET_OVERLAY' }, { tab, url: tab.url, frameId: 0 });
  assert.equal((await visibility({ id: 2, url: 'https://example.com/' })).data.active, true);
  assert.equal((await visibility({ id: 3, url: 'https://second.example.com/' })).data.active, true, 'each Chrome window keeps its selected tab visible');
  assert.equal((await visibility({ id: 1, url: 'https://music.youtube.com/' })).data.active, false, 'inactive tabs remain hidden');
  assert.equal((await visibility({ id: 4, url: 'chrome://extensions/' })).data.active, false, 'Chrome internal pages are excluded');
  const start = delivered.length;
  await send({ type: 'UPDATE_SETTINGS', patch: { hiddenSites: ['second.example.com'] } });
  const updates = delivered.slice(start).filter(entry => entry.message.type === 'OVERLAY_STATE');
  assert.ok(updates.some(entry => entry.tabId === 2 && entry.message.data.active));
  assert.ok(!updates.some(entry => entry.tabId === 1), 'regular room snapshots skip inactive tabs');
  assert.equal((await visibility({ id: 3, url: 'https://second.example.com/' })).data.active, false, 'site exclusions apply to every window');
  await send({ type: 'UPDATE_SETTINGS', patch: { hiddenSites: [] } });
  assert.equal(result.data.settings.sharePlayback, true, 'new accounts start sharing even when connected to an older server');
  assert.equal((await send({ type: 'QUEUE_NEXT', url: 'https://music.youtube.com/watch?v=lmnopqrstuv' })).ok, false, 'queueing needs a connected music source');
  assert.equal((await send({ type: 'FOCUS_MUSIC_SOURCE' })).ok, false, 'no connected source means no new tab');
  await send({ type: 'UPDATE_SETTINGS', patch: { sharePlayback: false } });
  assert.equal(storage.access, 'TRUSTED_CONTEXTS');
  const track = { type: 'track', title: 'Own music', artist: 'Artist', sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk', coverUrl: '' };
  const source = { url: 'https://music.youtube.com/watch?v=abcdefghijk', tab: { id: 1 }, frameId: 0, documentId: 'source-document' };
  result = await send({ type: 'SOURCE_REPORT', data: { sequence: 2, state: 'playing', track, capabilities: { play: true, previous: true, next: true } } }, source);
  assert.equal(result.ok, true);
  assert.equal((await send({ type: 'FOCUS_MUSIC_SOURCE' })).ok, true);
  assert.deepEqual(updatedTabs.at(-1), { id: 1, patch: { active: true } }, 'activate the source without navigating its URL');
  assert.deepEqual(updatedWindows.at(-1), { id: 1, patch: { focused: true } }, 'preserve a maximized window');
  windowState = 'minimized';
  assert.equal((await send({ type: 'FOCUS_MUSIC_SOURCE' })).ok, true);
  assert.deepEqual(updatedWindows.at(-1), { id: 1, patch: { focused: true, state: 'normal' } });
  sourceClosed = true;
  assert.equal((await send({ type: 'FOCUS_MUSIC_SOURCE' })).ok, false, 'do not replace a closed source with a new tab');
  sourceClosed = false;
  assert.equal(createdTabs.length, 0);
  const ownState = (await send({ type: 'GET_APP' })).data;
  assert.equal(ownState.self.playback.track.title, 'Own music');
  assert.equal(ownState.settings.sharePlayback, false, 'own playback works while sharing is disabled');
  await send({ type: 'UPDATE_SETTINGS', patch: { songTitleLanguage: 'ja' } });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await send({ type: 'GET_APP' })).data.self.playback.track.title, '日本語の曲名');
  assert.equal(storage.settings.songTitleLanguage, 'ja');
  assert.equal(storage.lastOwnTrack.title, 'Own music', 'original titles remain available when switching back');
  await send({ type: 'UPDATE_SETTINGS', patch: { songTitleLanguage: '__proto__' } });
  assert.equal(storage.settings.songTitleLanguage, 'ja');
  await send({ type: 'UPDATE_SETTINGS', patch: { songTitleLanguage: 'auto' } });
  assert.equal((await send({ type: 'GET_APP' })).data.self.playback.track.title, 'Own music');
  await send({ type: 'SOURCE_REPORT', data: { sequence: 1, state: 'paused', track, capabilities: {} } }, source);
  assert.equal((await send({ type: 'GET_APP' })).data.self.playback.state, 'playing');
  result = await send({ type: 'CONTROL', action: 'pause' }, { url: 'https://example.com/', tab: { id: 2 }, frameId: 0 });
  assert.equal(result.ok, true);
  const control = delivered.find(entry => entry.message.type === 'SOURCE_CONTROL');
  assert.equal(control.tabId, 1); assert.equal(control.options.documentId, 'source-document');
  assert.equal(control.message.action, 'pause');
  result = await send({ type: 'QUEUE_NEXT', url: 'https://music.youtube.com/watch?v=lmnopqrstuv' });
  assert.equal(result.ok, true);
  assert.equal(injected[0].target.tabId, 1);
  assert.deepEqual(injected[0].target.documentIds, ['source-document']);
  assert.equal(injected[0].world, 'MAIN');
  assert.deepEqual(injected[0].args, ['lmnopqrstuv', 'abcdefghijk']);
  assert.equal((await send({ type: 'QUEUE_NEXT', url: 'javascript:alert(1)' })).ok, false);
  let releaseQueue; queueHold = new Promise(resolve => { releaseQueue = resolve; });
  const firstQueue = send({ type: 'QUEUE_NEXT', url: 'https://music.youtube.com/watch?v=lmnopqrstuv' });
  assert.equal((await send({ type: 'QUEUE_NEXT', url: 'https://music.youtube.com/watch?v=lmnopqrstuv' })).ok, false);
  releaseQueue(); assert.equal((await firstQueue).ok, true); queueHold = null;
  queueResult = { ok: false, error: '재생목록 연결 실패' };
  assert.equal((await send({ type: 'QUEUE_NEXT', url: 'https://music.youtube.com/watch?v=lmnopqrstuv' })).error, '재생목록 연결 실패');
  musicUrl = 'https://example.com/';
  const focusedCount = updatedTabs.length;
  assert.equal((await send({ type: 'FOCUS_MUSIC_SOURCE' })).ok, false);
  assert.equal(updatedTabs.length, focusedCount, 'never activate a source after it navigates away from YouTube Music');
  const injectionCount = injected.length;
  assert.equal((await send({ type: 'QUEUE_NEXT', url: 'https://music.youtube.com/watch?v=lmnopqrstuv' })).ok, false);
  assert.equal(injected.length, injectionCount, 'never inject a queue command after the music tab navigates away');
  musicUrl = 'https://music.youtube.com/';
  await send({ type: 'UPDATE_SETTINGS', patch: { hideOfflineUsers: true } });
  assert.equal(storage.settings.hideOfflineUsers, true);
  assert.equal((await send({ type: 'GET_APP' })).data.controls.connected, true);
  result = await send({ type: 'CONNECT', serverUrl: base, displayName: '나' });
  assert.equal(result.data.settings.sharePlayback, false, 'reconnecting preserves an existing account’s saved preference');
  const unsafe = await send({ type: 'OPEN_MUSIC', url: 'javascript:alert(1)' }); assert.equal(unsafe.ok, false);
  const unauthorized = await send({ type: 'API', path: '/v1/me', method: 'DELETE' }, source); assert.equal(unauthorized.ok, false);
  assert.equal((await send({ type: 'OPEN_FLOATING' }, source)).ok, false, 'a content script cannot open a floating controller');
  assert.equal((await send({ type: 'GET_APP' }, { url: extensionUrl + 'floating.html', tab: { id: 99 } })).ok, true, 'the extension’s floating controller can read its own app state');
});
