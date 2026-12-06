import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../extension/web-music-source.js', import.meta.url), 'utf8');

test('Spotify web source canonicalizes current song, reports playback and confirms native pause', async () => {
  const reports = [], listeners = []; const media = { paused: false, ended: false, readyState: 4 };
  const play = { disabled: false, getAttribute: () => 'Pause', click() { media.paused = !media.paused; } };
  const root = {
    querySelector: selector => selector === 'img' ? { src: 'https://i.scdn.co/image/cover' } : { href: 'https://open.spotify.com/intl-ko/track/4iV5W9uYEdYUVa79Axb7Rh?si=tracking', textContent: 'Spotify title' },
    querySelectorAll: () => [{ textContent: 'Artist' }]
  };
  const context = { location: { hostname: 'open.spotify.com' }, URL, setTimeout, clearTimeout, setInterval() {}, MutationObserver: class { observe() {} },
    document: { addEventListener() {}, documentElement: {}, querySelector(selector) {
      if (selector === 'audio, video') return media;
      if (selector.includes('now-playing-widget')) return root;
      return play;
    } },
    chrome: { runtime: { async sendMessage(value) { reports.push(value); }, onMessage: { addListener(value) { listeners.push(value); } } } }
  };
  vm.runInNewContext(source, context);
  assert.equal(reports[0].data.track.sourceUrl, 'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh');
  assert.equal(reports[0].data.track.platform, 'spotify'); assert.equal(reports[0].data.state, 'playing'); assert.equal(reports[0].data.capabilities.queue, true);
  const response = await new Promise(resolve => listeners[0]({ type: 'SOURCE_CONTROL', action: 'pause', commandId: 'pause-1', expectedUrl: reports[0].data.track.sourceUrl }, {}, resolve));
  assert.equal(response.ok, true); assert.equal(media.paused, true); assert.equal(reports.at(-1).data.state, 'paused');
});

test('Apple Music page bridge exports only track metadata and the source uses MusicKit playback state', async () => {
  const reports = [], events = new Map(), interval = [];
  const player = { isAuthorized: true, isPlaying: true, musicUserToken: 'SHOULD_NEVER_BE_SENT', playNext() {}, nowPlayingItem: { id: '987654321', attributes: { name: 'Apple title', artistName: 'Artist', playParams: { id: '987654321' }, artwork: { url: 'https://is1-ssl.mzstatic.com/image/{w}x{h}{c}.{f}' } } } };
  const document = { documentElement: {}, querySelector: selector => selector === 'audio, video' ? { paused: true, ended: false, readyState: 4 } : null,
    addEventListener(type, listener) { events.set(type, listener); }, dispatchEvent(event) { events.get(event.type)?.(event); } };
  const context = { location: { hostname: 'music.apple.com', pathname: '/kr/browse' }, URL, setTimeout, clearTimeout, setInterval(fn) { interval.push(fn); }, MutationObserver: class { observe() {} },
    document, window: { MusicKit: { getInstance: () => player } }, navigator: { mediaSession: { metadata: null, playbackState: 'none' } }, CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    chrome: { runtime: { async sendMessage(value) { reports.push(value); }, onMessage: { addListener(fn) { context.listener = fn; } } } }
  };
  const sandbox = vm.createContext(context);
  vm.runInContext(source, sandbox);
  vm.runInContext(readFileSync(new URL('../extension/web-music-bridge.js', import.meta.url), 'utf8'), sandbox);
  interval.at(-1)();
  await new Promise(resolve => context.listener({ type: 'SOURCE_REFRESH' }, {}, resolve));
  const value = reports.at(-1).data;
  assert.equal(value.track.sourceUrl, 'https://music.apple.com/kr/song/987654321');
  assert.equal(value.track.coverUrl, 'https://is1-ssl.mzstatic.com/image/300x300bb.jpg');
  assert.equal(value.state, 'playing', 'MusicKit is authoritative even if an unused media element is paused');
  assert.equal(value.capabilities.queue, true);
  assert.equal(JSON.stringify(reports).includes('SHOULD_NEVER_BE_SENT'), false);
});
