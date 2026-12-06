import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { musicItem, musicLink, platformOfUrl, safeImage } from '../extension/music-protocol.js';
import { queueAppleMusicInPage, queueSpotifyInPage } from '../extension/web-queue.js';
const spotifyId = '4iV5W9uYEdYUVa79Axb7Rh', spotifyCurrent = '0VjIjW4GlUZAMYd2vXMi3b';

test('three platforms canonicalize track and album URLs and reject service spoofing', () => {
  const spotify = musicItem({ title: 'Spotify', sourceUrl: `https://open.spotify.com/intl-ko/track/${spotifyId}?si=tracking#x` });
  assert.equal(spotify.platform, 'spotify'); assert.equal(spotify.sourceUrl, `https://open.spotify.com/track/${spotifyId}`);
  const apple = musicItem({ title: 'Apple', sourceUrl: 'https://music.apple.com/kr/album/title/123456789?i=987654321&ls=1' });
  assert.equal(apple.type, 'track'); assert.equal(apple.sourceUrl, 'https://music.apple.com/kr/song/987654321');
  assert.equal(musicLink('https://music.apple.com/us/album/title/123456789').type, 'album');
  assert.equal(musicLink(`https://open.spotify.com/album/${spotifyId}`).type, 'album');
  assert.equal(musicLink('https://music.youtube.com/browse/MPREb_sample').type, 'album');
  assert.equal(platformOfUrl('https://open.spotify.com/'), 'spotify');
  for (const sourceUrl of [
    `https://open.spotify.com.evil.test/track/${spotifyId}`, `https://user:pass@open.spotify.com/track/${spotifyId}`,
    `http://open.spotify.com/track/${spotifyId}`, `https://open.spotify.com:8443/track/${spotifyId}`,
    'https://open.spotify.com/track/short', 'https://music.apple.com/kr/album/name/123?i=bad',
    'https://music.apple.com.evil.test/kr/song/123', 'javascript:alert(1)'
  ]) assert.throws(() => musicItem({ title: 'bad', sourceUrl }));
  assert.throws(() => musicItem({ title: 'spoof', platform: 'spotify', sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' }));
  assert.throws(() => musicItem({ title: 'wrong type', type: 'album', sourceUrl: `https://open.spotify.com/track/${spotifyId}` }));
  for (const cover of ['https://i.scdn.co/image/cover', 'https://image-cdn-ak.spotifycdn.com/image/cover', 'https://is1-ssl.mzstatic.com/image/cover.jpg']) assert.equal(safeImage(cover), cover);
  assert.equal(safeImage('https://i.scdn.co.evil.test/cover'), '');
});

function appleFixture() {
  const calls = [], queue = ['123456789', '222222222'];
  const player = { isAuthorized: true, isPlaying: true, nowPlayingItem: { id: '123456789' }, async playNext(value) { calls.push(value); queue.splice(1, 0, value.song || value.album); } };
  const context = { location: { origin: 'https://music.apple.com' }, window: { MusicKit: { getInstance: () => player } } };
  const run = (id = '987654321', expected = '123456789', type = 'track') => vm.runInNewContext(`(${queueAppleMusicInPage.toString()})(${JSON.stringify(id)},${JSON.stringify(expected)},${JSON.stringify(type)})`, context);
  return { calls, queue, player, context, run };
}
test('Apple Music play-next uses the existing player, supports albums, and preserves playback', async () => {
  for (const type of ['track', 'album']) {
    const f = appleFixture(); assert.equal((await f.run('987654321', '123456789', type)).ok, true);
    assert.deepEqual(f.queue, ['123456789', '987654321', '222222222']);
    assert.equal(f.player.isPlaying, true); assert.equal(f.player.nowPlayingItem.id, '123456789');
    assert.equal(JSON.stringify(f.calls[0]), JSON.stringify(type === 'album' ? { album: '987654321' } : { song: '987654321' }));
    assert.equal(f.context.window.__sharflowerWebQueueBusy, false);
  }
});
test('Apple Music refuses changed tracks, wrong sites, missing authorization and duplicate commands', async () => {
  const f = appleFixture();
  assert.equal((await f.run('987654321', '333333333')).ok, false);
  f.player.isAuthorized = false; assert.equal((await f.run()).ok, false); f.player.isAuthorized = true;
  f.context.window.__sharflowerWebQueueBusy = true; assert.equal((await f.run()).ok, false); delete f.context.window.__sharflowerWebQueueBusy;
  f.context.location.origin = 'https://evil.test'; assert.equal((await f.run()).ok, false);
  assert.equal(f.calls.length, 0); assert.deepEqual(f.queue, ['123456789', '222222222']);
});

test('Spotify uses native queue actions and confirms success without starting another track', async () => {
  let menuOpen = false, added = false;
  const calls = [], queue = [spotifyCurrent];
  const row = { querySelector: () => ({ disabled: false, click() { menuOpen = true; } }) };
  const anchor = { href: `https://open.spotify.com/track/${spotifyId}`, closest: selector => selector.includes('footer') ? null : row };
  const add = { disabled: false, textContent: 'Add to queue', getAttribute: key => key === 'data-testid' ? 'add-to-queue' : null,
    click() { calls.push(spotifyId); queue.push(spotifyId); added = true; } };
  const context = { location: { origin: 'https://open.spotify.com' }, window: {}, URL, setTimeout, Date,
    document: {
      querySelector: () => ({ querySelector: () => ({ href: `https://open.spotify.com/track/${spotifyCurrent}` }) }),
      querySelectorAll: selector => selector.startsWith('a[') ? [anchor] : selector.includes('menuitem') ? menuOpen ? [add] : [] : added ? [{ textContent: 'Added to queue' }] : []
    }
  };
  const result = await vm.runInNewContext(`(${queueSpotifyInPage.toString()})('${spotifyId}','${spotifyCurrent}')`, context);
  assert.equal(result.ok, true, result.error); assert.deepEqual(calls, [spotifyId]);
  assert.deepEqual(queue, [spotifyCurrent, spotifyId]); assert.equal(context.window.__sharflowerWebQueueBusy, false);
});
test('Spotify rejects a nonmatching player before clicking or searching', async () => {
  const context = { location: { origin: 'https://open.spotify.com' }, window: {}, URL, document: { querySelector: () => ({ querySelector: () => ({ href: `https://open.spotify.com/track/${spotifyId}` }) }) } };
  const result = await vm.runInNewContext(`(${queueSpotifyInPage.toString()})('${spotifyId}','${spotifyCurrent}')`, context);
  assert.equal(result.ok, false); assert.match(result.error, /현재 곡/);
});

test('Spotify searches by title, chooses the exact ID row, and restores the previous search', async () => {
  const queries = []; let found = false, menu = false, added = false;
  class Search {
    isConnected = true; current = 'previous query';
    get value() { return this.current; } set value(value) { this.current = value; }
    dispatchEvent() { queries.push(this.current); found = this.current === 'Song Artist'; }
  }
  const search = new Search();
  const more = { disabled: false, click() { menu = true; } }, row = { querySelector: () => more };
  const top = { href: `https://open.spotify.com/track/${spotifyId}`, closest: () => null };
  const exact = { href: `https://open.spotify.com/track/${spotifyId}`, closest: selector => selector.includes('footer') ? null : row };
  const add = { textContent: '대기열에 추가하기', getAttribute: () => null, click() { added = true; } };
  const context = { location: { origin: 'https://open.spotify.com' }, window: {}, URL, Date, setTimeout, HTMLInputElement: Search, Event: class {}, document: {
    querySelector: selector => selector.includes('search-input') ? search : { querySelector: () => ({ href: `https://open.spotify.com/track/${spotifyCurrent}` }) },
    querySelectorAll: selector => selector.startsWith('a[') ? found ? [top, exact] : [] : selector.includes('menuitem') ? menu ? [add] : [] : added ? [{ textContent: '대기열에 추가됨' }] : []
  } };
  const result = await vm.runInNewContext(`(${queueSpotifyInPage.toString()})('${spotifyId}','${spotifyCurrent}','track','Song Artist')`, context);
  assert.equal(result.ok, true, result.error); assert.deepEqual(queries, ['Song Artist', 'previous query']); assert.equal(search.value, 'previous query');
});
