import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../extension/web-music-source.js', import.meta.url), 'utf8');
const sourceControls = readFileSync(new URL('../extension/source-controls.js', import.meta.url), 'utf8');
const spotifyTrack = readFileSync(new URL('../extension/spotify-track.js', import.meta.url), 'utf8');

test('Spotify web source canonicalizes current song, reports playback and confirms native pause', async () => {
  const reports = [], listeners = []; const media = { paused: false, ended: false, readyState: 4 };
  const play = { disabled: false, getAttribute: name => name === 'aria-label' ? media.paused ? 'Play' : 'Pause' : null, click() { media.paused = !media.paused; } };
  const root = {
    querySelector: selector => selector === 'img' ? { src: 'https://i.scdn.co/image/cover' } : { href: 'https://open.spotify.com/intl-ko/track/4iV5W9uYEdYUVa79Axb7Rh?si=tracking', textContent: 'Spotify title' },
    querySelectorAll: () => [{ textContent: 'Artist' }]
  };
  const context = { location: { hostname: 'open.spotify.com' }, URL, setTimeout, clearTimeout, setInterval() {}, MutationObserver: class { observe() {} disconnect() {} },
    document: { addEventListener() {}, documentElement: {}, querySelector(selector) {
      if (selector === 'audio, video') return media;
      if (selector.includes('now-playing-widget')) return root;
      return play;
    } },
    chrome: { runtime: { id: 'fixture', async sendMessage(value) { reports.push(value); }, onMessage: { addListener(value) { listeners.push(value); } } } }
  };
  const sandbox = vm.createContext(context); vm.runInContext(spotifyTrack, sandbox); vm.runInContext(sourceControls, sandbox); vm.runInContext(source, sandbox);
  assert.equal(reports[0].data.track.sourceUrl, 'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh');
  assert.equal(reports[0].data.track.platform, 'spotify'); assert.equal(reports[0].data.state, 'playing'); assert.equal(reports[0].data.capabilities.queue, true);
  const response = await new Promise(resolve => listeners[0]({ type: 'SOURCE_CONTROL', action: 'pause', commandId: 'pause-1', expectedUrl: reports[0].data.track.sourceUrl }, {}, resolve));
  assert.equal(response.ok, true); assert.equal(media.paused, true); assert.equal(reports.at(-1).data.state, 'paused');
});

test('Spotify resolves album-linked current titles from the now-playing track URI and ignores unused paused videos', async () => {
  const reports = [], listeners = [];
  const id = '2cTK5kS6aPYBNdhUQCzFN7';
  const title = { href: 'https://open.spotify.com/intl-ko/album/22DH3kdbdLrelnvpkf6VHu', textContent: 'Square (2017)' };
  const artist = { textContent: '백예린' };
  const uri = { href: `https://open.spotify.com/playlist/example?uid=ignored&uri=spotify%3Atrack%3A${id}` };
  const root = { querySelector(selector) {
    if (selector === 'img') return { src: 'https://i.scdn.co/image/cover' };
    if (selector.includes('/track/')) return null;
    return title;
  }, querySelectorAll: selector => selector.includes('/artist/') ? [artist] : [title] };
  let playing = true;
  const play = { getAttribute: name => name === 'aria-label' ? playing ? '일시 정지하기' : '재생하기' : null, click() { playing = !playing; } };
  const context = { location: { hostname: 'open.spotify.com' }, URL, setTimeout, clearTimeout, setInterval() {}, MutationObserver: class { observe() {} disconnect() {} },
    document: { documentElement: {}, addEventListener() {}, querySelector(selector) {
      if (selector === 'audio, video') return { paused: true, readyState: 4, ended: false };
      if (selector.includes('now-playing-widget') || selector.includes('now-playing-bar') || selector === 'footer') return root;
      return play;
    }, querySelectorAll: selector => selector.includes('view') ? [] : [uri] },
    chrome: { runtime: { id: 'fixture', async sendMessage(message) { reports.push(message); }, onMessage: { addListener(listener) { listeners.push(listener); } } } }
  };
  const sandbox = vm.createContext(context); vm.runInContext(spotifyTrack, sandbox); vm.runInContext(sourceControls, sandbox); vm.runInContext(source, sandbox);
  assert.equal(reports[0].data.track.sourceUrl, `https://open.spotify.com/track/${id}`);
  assert.equal(reports[0].data.track.title, 'Square (2017)');
  assert.equal(reports[0].data.track.artist, '백예린');
  assert.equal(reports[0].data.state, 'playing');
  const result = await new Promise(resolve => listeners[0]({ type: 'SOURCE_CONTROL', action: 'pause', commandId: 'modern-pause' }, {}, resolve));
  assert.equal(result.ok, true); assert.equal(reports.at(-1).data.state, 'paused');
  uri.href = 'https://open.spotify.com/playlist/example?uri=spotify%3Atrack%3Ashort';
  await new Promise(resolve => listeners[0]({ type: 'SOURCE_REFRESH' }, {}, resolve));
  assert.equal(reports.at(-1).data.track, null, 'an album ID is never substituted for a missing song ID');
});

test('Apple Music page bridge exports only track metadata and the source uses MusicKit playback state', async () => {
  const reports = [], events = new Map(), interval = [];
  const player = { isAuthorized: true, isPlaying: true, currentPlaybackTime: 12.5, musicUserToken: 'SHOULD_NEVER_BE_SENT', playNext() {}, nowPlayingItem: { id: '987654321', attributes: { name: 'Apple title', artistName: 'Artist', playParams: { id: '987654321' }, artwork: { url: 'https://is1-ssl.mzstatic.com/image/{w}x{h}{c}.{f}' } } } };
  const document = { documentElement: {}, querySelector: selector => selector === 'audio, video' ? { paused: true, ended: false, readyState: 4 } : null,
    addEventListener(type, listener) { events.set(type, listener); }, dispatchEvent(event) { events.get(event.type)?.(event); } };
  const context = { location: { hostname: 'music.apple.com', pathname: '/kr/browse' }, URL, Event, setTimeout, clearTimeout, setInterval(fn) { interval.push(fn); }, MutationObserver: class { observe() {} disconnect() {} },
    document, window: { MusicKit: { getInstance: () => player } }, navigator: { mediaSession: { metadata: null, playbackState: 'none' } }, CustomEvent: class { constructor(type, { detail }) { this.type = type; this.detail = detail; } },
    chrome: { runtime: { id: 'fixture', async sendMessage(value) { reports.push(value); }, onMessage: { addListener(fn) { context.listener = fn; } } } }
  };
  const sandbox = vm.createContext(context);
  vm.runInContext(sourceControls, sandbox); vm.runInContext(source, sandbox);
  vm.runInContext(readFileSync(new URL('../extension/web-music-bridge.js', import.meta.url), 'utf8'), sandbox);
  interval.at(-1)();
  await new Promise(resolve => context.listener({ type: 'SOURCE_REFRESH' }, {}, resolve));
  const value = reports.at(-1).data;
  assert.equal(value.track.sourceUrl, 'https://music.apple.com/kr/song/987654321');
  assert.equal(value.track.coverUrl, 'https://is1-ssl.mzstatic.com/image/300x300bb.jpg');
  assert.equal(value.state, 'playing', 'MusicKit is authoritative even if an unused media element is paused');
  assert.equal(value.capabilities.queue, true);
  assert.equal(value.position, undefined, 'playhead position is kept inside the source adapter rather than shared with the room');
  assert.equal(JSON.stringify(reports).includes('SHOULD_NEVER_BE_SENT'), false);
});

test('Spotify closed-panel layouts use only matching widget track metadata without exporting other props', () => {
  const title = { href: 'https://open.spotify.com/album/22DH3kdbdLrelnvpkf6VHu', textContent: 'Square (2017)',
    __reactProps$fixture: { children: { props: { track: { uri: 'spotify:track:2cTK5kS6aPYBNdhUQCzFN7', name: 'Square (2017)' }, accessToken: 'DO_NOT_EXPORT' } } } };
  const root = { querySelector: selector => selector === 'img' ? null : title, querySelectorAll: () => [] };
  const context = { URL, document: { querySelector: () => root, querySelectorAll: () => [] } };
  vm.runInNewContext(spotifyTrack, context);
  const track = context.SharflowerSpotifyTrack();
  assert.equal(track.sourceUrl, 'https://open.spotify.com/track/2cTK5kS6aPYBNdhUQCzFN7');
  assert.equal(JSON.stringify(track).includes('DO_NOT_EXPORT'), false);
  title.textContent = 'A different current song';
  assert.equal(context.SharflowerSpotifyTrack(), null, 'stale widget metadata cannot rename another song');
});
