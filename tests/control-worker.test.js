import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../extension/shared.js';

test('multiple overlays cannot queue skips during a command or its cooldown', async t => {
  const listeners = [], event = () => ({ addListener() {} });
  const saved = { settings: { ...DEFAULT_SETTINGS, sharePlayback: false }, snapshot: { self: { id: 'self' }, members: [] } };
  let currentDocument = 'document-a', sequence = 0, native = async () => ({ ok: true, state: 'playing' });
  const previousChrome = globalThis.chrome;
  globalThis.chrome = {
    storage: { local: { async setAccessLevel() {}, async get() { return saved; }, async set(value) { Object.assign(saved, value); } } },
    alarms: { async create() {}, onAlarm: event() },
    windows: { onFocusChanged: event() },
    runtime: { getURL: path => `chrome-extension://abcdefghijklmnopabcdefghijklmnop/${path}`, async sendMessage() {},
      onMessage: { addListener(listener) { listeners.push(listener); } }, onStartup: event(), onInstalled: event() },
    tabs: { async get() { return { id: 1, url: 'https://music.apple.com/kr/browse' }; }, async query() { return []; },
      async sendMessage(id, message, options) { return message.type === 'SOURCE_CONTROL' ? native(message, options) : { ok: true }; },
      onActivated: event(), onRemoved: event(), onUpdated: event() },
    permissions: { onAdded: event(), onRemoved: event() }
  };
  t.after(() => { globalThis.chrome = previousChrome; });
  await import(`../extension/background.js?control-worker=${Date.now()}`);
  const send = (message, sender = { url: 'https://example.com', tab: { id: 2 }, frameId: 0 }) => new Promise(resolve => listeners[0](message, sender, resolve));
  const report = song => send({ type: 'SOURCE_REPORT', data: { sequence: ++sequence, state: 'playing',
    track: { type: 'track', title: `Song ${song}`, sourceUrl: `https://music.apple.com/kr/song/${song}` }, capabilities: { play: true, next: true, previous: true } } },
  { url: 'https://music.apple.com/kr/browse', tab: { id: 1 }, frameId: 0, documentId: currentDocument });
  currentDocument = undefined;
  assert.equal((await report(1)).ok, true, 'Chromium senders without a documentId can make their first report');
  currentDocument = 'document-a';
  await report(1);
  const calls = [], ids = new Set(); let inFlight = 0, maximum = 0, song = 1;
  native = async (message, options) => {
    assert.equal(options.documentId, 'document-a');
    assert.equal(message.expectedUrl, undefined, 'queued skips must not carry stale song URLs');
    assert.equal(ids.has(message.commandId), false); ids.add(message.commandId);
    inFlight++; maximum = Math.max(maximum, inFlight);
    await new Promise(resolve => setTimeout(resolve, 5));
    calls.push(message.action); await report(++song); inFlight--;
    return { ok: true, state: message.action === 'pause' ? 'paused' : 'playing' };
  };
  const actions = ['next', 'next', 'previous', 'pause', 'play', 'next'];
  const responses = await Promise.all(actions.map((action, i) => send({ type: 'CONTROL', action }, {
    url: `https://overlay-${i % 2}.example`, tab: { id: 2 + i % 2 }, frameId: 0
  })));
  assert.deepEqual(responses.map(r => r.ok), [true,false,false,true,true,false]);
  assert.deepEqual(calls, ['next','pause','play']); assert.equal(maximum, 1);
  assert.equal((await send({ type: 'CONTROL', action: 'invalid' })).ok, false);
  assert.equal((await send({ type: 'CONTROL', action: 'previous' })).ok, false);
  await new Promise(resolve => setTimeout(resolve, 820));
  let release;
  native = () => new Promise(resolve => { release = resolve; });
  const first = send({ type: 'CONTROL', action: 'next' });
  while (!release) await new Promise(resolve => setTimeout(resolve, 0));
  const later = send({ type: 'CONTROL', action: 'next' });
  currentDocument = 'document-b'; await report(20);
  release({ ok: true, state: 'playing' });
  assert.equal((await first).ok, true);
  assert.equal((await later).ok, false, 'a queued command never crosses a reload or a new player document');
  native = async (_message, options) => { assert.equal(options.documentId, 'document-b'); return { ok: true, state: 'paused' }; };
  assert.equal((await send({ type: 'CONTROL', action: 'pause' })).ok, true, 'fresh input recovers without a stuck busy flag');
});
