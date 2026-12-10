import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';
import { WebSocket } from 'ws';

const spotifyCurrent = '0VjIjW4GlUZAMYd2vXMi3b', spotifyTarget = '4iV5W9uYEdYUVa79Axb7Rh';
const spotifyFixture = `<!doctype html><meta charset="utf-8"><title>Spotify adapter fixture</title>
<input data-testid="search-input" role="searchbox"><div data-testid="now-playing-widget"><a data-testid="context-item-info-title" href="/intl-ko/album/2XhSVmF3l0I59LYAn9J6Ph">Spotify current</a><a href="/artist/fixture">Artist</a><img src="https://i.scdn.co/image/fixture"></div>
<aside data-testid="now-playing-view"><a id="playback-context" href="/playlist/context?uid=fixture&uri=spotify%3Atrack%3A${spotifyCurrent}">Current playlist</a></aside><video id="unused-preview"></video>
<button data-testid="control-button-playpause" aria-label="일시 정지하기">Play/pause</button><button data-testid="control-button-skip-back">Previous</button><button data-testid="control-button-skip-forward">Next</button>
<div data-testid="tracklist-row"><a href="/track/${spotifyTarget}">Spotify friend</a><button data-testid="more-button">More</button></div>
<div data-testid="tracklist-row"><a href="/album/${spotifyTarget}">Spotify album</a><button data-testid="more-button">More</button></div>
<span data-testid="playback-position">1:15</span><span data-testid="playback-duration">3:00</span>
<script>window.fixture={queue:['${spotifyCurrent}'],id:'${spotifyCurrent}',isPlaying:true,calls:[],controls:[]};
for(const row of document.querySelectorAll('[data-testid=tracklist-row]'))row.querySelector('button').onclick=()=>{
 document.querySelector('[role=menuitem]')?.remove();const menu=document.createElement('button');menu.setAttribute('role','menuitem');menu.dataset.testid='add-to-queue';menu.textContent='Add to queue';
 menu.onclick=()=>{fixture.calls.push(row.querySelector('a').getAttribute('href'));fixture.queue.push('${spotifyTarget}');menu.remove();const toast=document.createElement('div');toast.setAttribute('role','status');toast.textContent='Added to queue';document.body.append(toast);};document.body.append(menu);};
document.querySelector('[data-testid=control-button-playpause]').onclick=e=>{fixture.isPlaying=!fixture.isPlaying;e.currentTarget.setAttribute('aria-label',fixture.isPlaying?'일시 정지하기':'재생하기');};
document.querySelector('[data-testid=control-button-skip-back]').onclick=()=>{fixture.controls.push('previous');document.querySelector('[data-testid=playback-position]').textContent='0:00';};
document.querySelector('[data-testid=control-button-skip-forward]').onclick=()=>{fixture.controls.push('next');fixture.id=fixture.id==='${spotifyCurrent}'?'${spotifyTarget}':'${spotifyCurrent}';document.querySelector('#playback-context').href='/playlist/context?uri=spotify%3Atrack%3A'+fixture.id;document.querySelector('[data-testid=context-item-info-title]').textContent='Skipped '+fixture.id;document.querySelector('[data-testid=playback-position]').textContent='0:00';};
</script>`;
const appleFixture = `<!doctype html><title>Apple Music adapter fixture</title><div class="lcd"><a href="/us/song/123456789">Apple current</a><img src="https://is1-ssl.mzstatic.com/image/fixture.jpg"></div><amp-playback-controls-play><button class="playback-play__play" aria-hidden="true">Play</button><button class="playback-play__pause">Pause</button></amp-playback-controls-play><div class="previous" data-testid="playback-control-item-skip"><button>Previous</button></div><div class="next" data-testid="playback-control-item-skip"><button>Next</button></div>
<script>window.fixture={queue:['123456789'],isPlaying:true,position:20,calls:[],controls:[]};
const player={isAuthorized:true,get isPlaying(){return fixture.isPlaying},get currentPlaybackTime(){return fixture.position},currentPlaybackDuration:180,nowPlayingItem:{id:'123456789',attributes:{name:'Apple current',artistName:'Artist',playParams:{id:'123456789'}}},async setQueue({song}){this.nowPlayingItem={id:song,attributes:{name:'Synced '+song,playParams:{id:song}}};},async play(){fixture.isPlaying=true;},async pause(){fixture.isPlaying=false;},async seekToTime(time){fixture.position=time;},async playNext(value){fixture.calls.push(value);fixture.queue.splice(1,0,value.song||value.album);}};
document.querySelector('.previous button').onclick=()=>{fixture.controls.push('previous');fixture.position=0;};
document.querySelector('.next button').onclick=()=>{fixture.controls.push('next');const id=String(Number(player.nowPlayingItem.id)+1);player.nowPlayingItem={id,attributes:{name:'Skipped '+id,playParams:{id}}};fixture.position=0;};
window.MusicKit={getInstance:()=>player};for(const button of document.querySelectorAll('amp-playback-controls-play button'))button.onclick=()=>{fixture.isPlaying=!fixture.isPlaying;document.querySelector('.playback-play__play').setAttribute('aria-hidden',String(fixture.isPlaying));document.querySelector('.playback-play__pause').setAttribute('aria-hidden',String(!fixture.isPlaying));};</script>`;

test('web-player adapters share platform labels and queue only within the current platform', { timeout: 60_000 }, async t => {
  const executablePath = await findChrome(); if (!executablePath) { t.skip('Chrome is required.'); return; }
  const app = createApp(); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  let context, friendSocket;
  t.after(async () => { friendSocket?.terminate(); await context?.close(); await app.close(); });
  context = await chromium.launchPersistentContext('', { executablePath, headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  context.setDefaultTimeout(12_000);
  // Simulate a background/throttled or already-running bridge: controls must
  // request current metadata, rather than wait for its periodic timer.
  await context.addInitScript(() => { const interval = window.setInterval; window.setInterval = (fn, ms, ...args) => [800, 1000].includes(ms) ? 0 : interval(fn, ms, ...args); });
  await context.route('https://open.spotify.com/**', route => route.fulfill({ contentType: 'text/html', body: spotifyFixture }));
  await context.route('https://music.apple.com/**', route => route.fulfill({ contentType: 'text/html', body: appleFixture }));
  await context.route(/https:\/\/[^/]*(?:scdn\.co|mzstatic\.com)\//, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="gold"/></svg>' }));
  const cdp = await context.browser().newBrowserCDPSession(); const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage(); await settings.goto(`chrome-extension://${id}/settings.html`);
  const rpc = async message => { const result = await settings.evaluate(message => chrome.runtime.sendMessage(message), message); assert.equal(result.ok, true, result.error); return result.data; };
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const api = async (path, token, method = 'GET', body) => { const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); const data = await r.json(); assert.ok(r.ok, data.error); return data; };
  await rpc({ type: 'CONNECT', serverUrl: base, displayName: 'Multi-platform' });
  const room = await rpc({ type: 'API', path: '/v1/rooms', method: 'POST', body: { name: 'Mixed platforms', requestId: crypto.randomUUID() } });
  const friend = await api('/v1/session', null, 'POST', { displayName: 'Friend' });
  friendSocket = new WebSocket(base.replace('http:', 'ws:') + '/realtime');
  await new Promise((resolve, reject) => { friendSocket.once('open', resolve); friendSocket.once('error', reject); });
  friendSocket.send(JSON.stringify({ type: 'auth', token: friend.token }));
  await api('/v1/rooms/join', friend.token, 'POST', { code: room.room.code });
  await api('/v1/me', friend.token, 'PATCH', { sharePlayback: true });
  const appleTrack = { title: 'Apple friend', type: 'track', sourceUrl: 'https://music.apple.com/us/song/987654321' };
  const spotifyTrack = { title: 'Spotify friend', type: 'track', sourceUrl: `https://open.spotify.com/track/${spotifyTarget}` };
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: appleTrack });
  const spotify = await context.newPage(); await spotify.goto(`https://open.spotify.com/track/${spotifyCurrent}`);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).controls.platform).toBe('spotify');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.playback?.track?.sourceUrl).toBe(`https://open.spotify.com/track/${spotifyCurrent}`);
  await expect.poll(async () => (await api('/v1/state', friend.token)).members.find(member => member.id === room.self.id)?.playback?.state).toBe('playing');
  const row = spotify.locator(`#sharflower-root [data-user-id="${friend.state.self.id}"]`);
  await row.locator('.main-cover').click();
  await expect(spotify.locator('#sharflower-root .song-platform')).toHaveText('플랫폼: Apple Music · 곡');
  await expect(spotify.locator('#sharflower-root .queue-next')).toBeDisabled();
  await expect(spotify.locator('#sharflower-root .queue-reason')).toContainText('같은 플랫폼');
  await spotify.keyboard.press('Escape');
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: spotifyTrack });
  await expect(row.locator('.bubble')).toHaveText('Spotify friend');
  await row.locator('.bubble').click();
  await expect(spotify.locator('#sharflower-root .song-platform')).toHaveText('플랫폼: Spotify · 곡');
  await spotify.locator('#sharflower-root .queue-next').click();
  await expect.poll(() => spotify.evaluate(() => fixture.queue.length)).toBe(2);
  assert.equal(await spotify.evaluate(() => fixture.isPlaying), true);
  assert.equal(await spotify.evaluate(() => fixture.queue[0]), spotifyCurrent);
  await api('/v1/recommendations', friend.token, 'POST', { item: { ...spotifyTrack, type: 'album', sourceUrl: `https://open.spotify.com/album/${spotifyTarget}` }, requestId: crypto.randomUUID() });
  await row.locator('.recommended').click({ position: { x: 8, y: 15 } });
  await expect(spotify.locator('#sharflower-root .song-platform')).toHaveText('플랫폼: Spotify · 앨범');
  await spotify.locator('#sharflower-root .queue-next').click();
  await expect.poll(() => spotify.evaluate(() => fixture.calls.length)).toBe(2);
  assert.equal(await spotify.evaluate(() => fixture.calls.at(-1)), `/album/${spotifyTarget}`);
  const ownSpotify = spotify.locator(`#sharflower-root [data-user-id="${room.self.id}"]`);
  await ownSpotify.getByRole('button', { name: '이전 곡', exact: true }).click();
  await expect(ownSpotify.getByRole('button', { name: '이전 곡', exact: true })).toHaveAttribute('aria-busy', 'false');
  await ownSpotify.getByRole('button', { name: '다음 곡', exact: true }).click({ clickCount: 6 });
  await expect.poll(() => spotify.evaluate(() => fixture.controls)).toEqual(['previous', ...Array(6).fill('next')]);
  await expect(ownSpotify.getByRole('button', { name: '다음 곡', exact: true })).toHaveAttribute('aria-busy', 'false');
  await spotify.evaluate(id => {
    document.querySelector('#playback-context').href = `/playlist/context?uri=spotify%3Atrack%3A${id}`;
    document.querySelector('[data-testid=context-item-info-title]').textContent = 'Changed current';
  }, spotifyTarget);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.playback?.track?.sourceUrl).toBe(`https://open.spotify.com/track/${spotifyTarget}`);
  await spotify.locator(`#sharflower-root [data-user-id="${room.self.id}"]`).getByRole('button', { name: '일시정지', exact: true }).click();
  const apple = await context.newPage(); await apple.goto('https://music.apple.com/us/song/123456789');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).controls.platform).toBe('apple-music');
  const appleRow = apple.locator(`#sharflower-root [data-user-id="${friend.state.self.id}"]`);
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: appleTrack });
  await expect(appleRow.locator('.bubble')).toHaveText('Apple friend'); await appleRow.locator('.main-cover').click();
  await expect(apple.locator('#sharflower-root .song-platform')).toHaveText('플랫폼: Apple Music · 곡');
  await apple.locator('#sharflower-root .queue-next').click();
  await expect.poll(() => apple.evaluate(() => fixture.queue[1])).toBe('987654321');
  assert.equal(await apple.evaluate(() => fixture.isPlaying), true);
  assert.equal(await apple.evaluate(() => fixture.queue[0]), '123456789');
  const ownApple = apple.locator(`#sharflower-root [data-user-id="${room.self.id}"]`);
  await ownApple.getByRole('button', { name: '이전 곡', exact: true }).click();
  await expect.poll(() => apple.evaluate(() => fixture.position)).toBe(0);
  await expect(ownApple.getByRole('button', { name: '이전 곡', exact: true })).toHaveAttribute('aria-busy', 'false');
  assert.equal(await apple.evaluate(() => fixture.controls.length), 1, 'restarting the same Apple Music song is confirmed once');
  await ownApple.locator('.control').nth(1).click({ clickCount: 2 });
  await expect(ownApple.locator('.control').nth(1)).toHaveAttribute('aria-busy', 'false');
  assert.equal(await apple.evaluate(() => fixture.isPlaying), true, 'pause/play after previous remains responsive');
  await ownApple.getByRole('button', { name: '다음 곡', exact: true }).click({ clickCount: 6 });
  await expect.poll(() => apple.evaluate(() => fixture.controls.filter(action => action === 'next').length)).toBe(6);
  await expect(ownApple.getByRole('button', { name: '다음 곡', exact: true })).toHaveAttribute('aria-busy', 'false');
  await expect(ownApple.locator('.bubble')).toHaveText('Skipped 123456795');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).controls.sync).toBe(true);
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: appleTrack, timing: { positionMs: 12_000, durationMs: 180_000, rate: 1 } });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(member => member.id === friend.state.self.id)?.online).toBe(true);
  await rpc({ type: 'START_FOLLOW', userId: friend.state.self.id, roomId: room.room.id });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).following.status).toBe('following');
  assert.equal((await rpc({ type: 'GET_APP' })).following.positionSynced, true);
  assert.ok(await apple.evaluate(() => fixture.position >= 12 && fixture.position < 16));
  await rpc({ type: 'STOP_FOLLOW' });

});
