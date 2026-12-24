import test from 'node:test';
import assert from 'node:assert/strict';
import { AppleMusicApp, matchAppleTrack } from '../extension/apple-music-app.js';
const metadata = { title: 'Song', artist: 'Artist', album: 'Album', duration: 200 };
const result = { kind: 'song', trackId: 123, trackName: 'Song', artistName: 'Artist', collectionName: 'Album', trackTimeMillis: 200000,
  trackViewUrl: 'https://music.apple.com/kr/album/album/456?i=123', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/test.jpg' };
test('Apple matching requires exact title, artist, album, duration and one unique public catalog link', () => {
  assert.equal(matchAppleTrack(metadata, [result]).sourceUrl, 'https://music.apple.com/kr/song/123');
  assert.equal(matchAppleTrack(metadata, [{ ...result, trackName: 'Song (Live)' }]), null);
  assert.equal(matchAppleTrack(metadata, [{ ...result, collectionName: 'Other Album' }]), null);
  assert.equal(matchAppleTrack(metadata, [{ ...result, trackTimeMillis: 210000 }]), null);
  assert.equal(matchAppleTrack(metadata, [result, { ...result, trackId: 124, trackViewUrl: 'https://music.apple.com/kr/song/124' }]), null);
  assert.equal(matchAppleTrack(metadata, [{ ...result, trackViewUrl: 'https://evil.test/song' }]), null);
  assert.equal(matchAppleTrack({ ...metadata, duration: 0 }, [result]), null);
});
test('native requests correlate replies, surface automation denial and never run arbitrary scripts', async () => {
  const messages = []; let onMessage, onDisconnect;
  const port = { onMessage: { addListener(fn) { onMessage = fn; } }, onDisconnect: { addListener(fn) { onDisconnect = fn; } },
    postMessage(message) { messages.push(message); }, disconnect() {} };
  const apple = new AppleMusicApp({ runtime: { connectNative(name) { assert.equal(name, 'com.sharflower.apple_music'); return port; } } });
  const first = apple.request('status'), second = apple.request('read');
  onMessage({ id: messages[1].id, ok: false, code: -1743, error: '자동화 권한' });
  await assert.rejects(second, error => error.permissionDenied === true);
  onMessage({ id: messages[0].id, ok: true, data: { protocol: 1 } }); assert.deepEqual(await first, { protocol: 1 });
  const pending = apple.request('status'); onDisconnect(); await assert.rejects(pending, /설치/);
  apple.close();
});
test('catalog queries are cached and rate limited; unmatched songs never get invented links', async () => {
  let calls = 0;
  const apple = new AppleMusicApp({ runtime: {}, now: () => 100_000, fetch: async url => {
    calls++; assert.equal(new URL(url).hostname, 'itunes.apple.com'); return Response.json({ results: [result] });
  } });
  assert.ok(await apple.resolve(metadata, 'kr')); assert.ok(await apple.resolve(metadata, 'kr')); assert.equal(calls, 1);
  assert.equal(await apple.resolve({ ...metadata, title: 'Unknown' }, 'kr'), null); assert.equal(calls, 1);
});

test('native command cancellation closes the port and late responses cannot restore it', async () => {
  let onMessage, disconnected = 0, request;
  const port = { onMessage: { addListener(fn) { onMessage = fn; } }, onDisconnect: { addListener() {} }, postMessage(value) { request = value; }, disconnect() { disconnected++; } };
  const apple = new AppleMusicApp({ runtime: { connectNative() { return port; } } });
  const controller = new AbortController(), pending = apple.request('control', { action: 'next', session: 123 }, controller.signal);
  controller.abort(); await assert.rejects(pending, /취소/); assert.equal(disconnected, 1);
  onMessage({ id: request.id, ok: true, data: { state: 'playing' } }); assert.equal(apple.pending.size, 0); assert.equal(apple.port, null);
});
test('song changing while Apple catalog lookup is pending is never published as current playback', async () => {
  const apple = new AppleMusicApp({ runtime: {} }); let reads = 0;
  apple.request = async command => command === 'status' ? { protocol: 1, running: true, session: 42 } : ++reads === 1 ? { ...metadata, persistentId: 'original', state: 'playing' } : { ...metadata, title: 'Different', persistentId: 'different', state: 'playing' };
  apple.resolve = async () => matchAppleTrack(metadata, [result]);
  const state = await apple.read(); assert.equal(state.source, null); assert.match(state.detail, /곡이 변경/);
});

test('empty Korean storefront tries US once and keeps only a verified catalog link', async () => {
  const countries = [];
  const apple = new AppleMusicApp({ runtime: {}, fetch: async function(url) {
    assert.equal(this, globalThis);
    const country = new URL(url).searchParams.get('country'); countries.push(country);
    return Response.json({ results: country === 'kr' ? [] : [{ ...result, trackViewUrl: 'https://music.apple.com/us/song/123' }] });
  } });
  assert.equal((await apple.resolve(metadata, 'kr')).sourceUrl, 'https://music.apple.com/us/song/123');
  await apple.resolve(metadata, 'kr'); assert.deepEqual(countries, ['kr', 'us']);
});

test('catalog errors preserve local Mac title and playback controls without sharing a guessed URL', async () => {
  const apple = new AppleMusicApp({ runtime: {}, fetch: async () => { throw new TypeError('Network error'); } });
  apple.request = async command => command === 'status' ? { protocol: 1, session: 4, running: true } :
    { ...metadata, persistentId: 'local', state: 'playing', position: 13 };
  const { source, detail } = await apple.read();
  assert.equal(source.track, null); assert.equal(source.localTitle, metadata.title);
  assert.equal(source.state, 'playing'); assert.ok(source.capabilities.play && source.capabilities.next);
  assert.equal(source.timing, null); assert.match(detail, /다시 시도/);
});

test('Mac artwork stays local, is reused per track and cannot follow a track change', async () => {
  const { readFile } = await import('node:fs/promises');
  const coverUrl = JSON.parse(await readFile('tests/fixtures/atelier/playing.json')).data.track.coverUrl;
  const apple = new AppleMusicApp({ runtime: {}, fetch: async () => Response.json({ results: [] }) });
  let reads = 0, persistentId = 'first';
  apple.request = async command => {
    if (command === 'status') return { protocol: 1, session: 1, running: true, artwork: true };
    if (command === 'artwork') { reads++; return { ...metadata, persistentId: 'first', coverUrl }; }
    return { ...metadata, persistentId, state: 'paused' };
  };
  const { source } = await apple.read();
  assert.equal(source.track, null); assert.equal(source.appleDisplay.coverUrl, coverUrl);
  assert.equal((await apple.read()).source.appleDisplay.id, source.appleDisplay.id);
  assert.equal(reads, 1);
  persistentId = 'second';
  const next = (await apple.read()).source;
  assert.notEqual(next.appleDisplay.id, source.appleDisplay.id); assert.equal(next.appleDisplay.coverUrl, '');
});
test('unconfirmed Apple tracks provide choices without publishing the first match', async () => {
  const apple = new AppleMusicApp({ runtime: {}, fetch: async () => Response.json({ results: [result, { ...result, trackId: 124, trackViewUrl: 'https://music.apple.com/kr/song/124' }] }) });
  apple.request = async command => command === 'status' ? { protocol: 1, running: true, session: 1 } : { ...metadata, state: 'playing' };
  const { source } = await apple.read();
  assert.equal(source.track, null); assert.equal(source.appleDisplay.choices.length, 2);
  assert.equal(source.appleDisplay.coverUrl, result.artworkUrl100);
  assert.equal(matchAppleTrack(metadata, [{ ...result, collectionName: 'Album - Single', artworkUrl100: '', artworkUrl60: result.artworkUrl100 }]).coverUrl, result.artworkUrl100);
});
