import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';
import { syncPlaybackInPage, cancelPlaybackSyncInPage } from '../extension/sync-playback.js';
import { searchTracksInPage } from '../extension/search-tracks.js';

test('listen-along player adapters: confirmed native operations and cancellation', { timeout: 40_000 }, async t => {
  const executablePath = await findChrome();
  if (!executablePath) { t.skip('Chrome required'); return; }
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext();
  await context.route('https://**/*', route => route.fulfill({ contentType: 'text/html', body: '<title>Isolated player test</title>' }));
  const page = await context.newPage();
  const args = (platform, id, state = 'playing', token = 'fixture-token-001') => ({ platform, id, state, token, title: 'Target', artist: 'Artist' });

  await t.test('YouTube Music follows track and desired state without toggling blindly', async () => {
    await page.goto('https://music.youtube.com/');
    await page.evaluate(() => {
      const player = document.createElement('div'); player.id = 'movie_player'; document.body.append(player);
      window.native = { id: 'fixture0001', state: 1, calls: [] };
      Object.assign(player, { getVideoData: () => ({ video_id: native.id }), getPlayerState: () => native.state,
        loadVideoById(id) { native.calls.push(`load:${id}`); native.id = id; native.state = 1; },
        playVideo() { native.calls.push('play'); native.state = 1; }, pauseVideo() { native.calls.push('pause'); native.state = 2; } });
    });
    assert.equal((await page.evaluate(syncPlaybackInPage, args('youtube-music', 'fixture0002'))).ok, true);
    assert.equal((await page.evaluate(syncPlaybackInPage, args('youtube-music', 'fixture0002', 'paused'))).ok, true);
    const waiting = await page.evaluate(syncPlaybackInPage, args('youtube-music', 'fixture0003', 'paused'));
    assert.equal(waiting.waiting, true);
    assert.equal(await page.evaluate(() => native.id), 'fixture0002', 'paused friend does not briefly play a different track');
    assert.equal((await page.evaluate(syncPlaybackInPage, args('youtube-music', 'fixture0003'))).ok, true);
    assert.deepEqual(await page.evaluate(() => native.calls), ['load:fixture0002', 'pause', 'pause', 'load:fixture0003']);
  });

  await t.test('Apple Music setQueue is followed by play; stopping during setQueue blocks late play', async () => {
    await page.goto('https://music.apple.com/kr/browse');
    await page.evaluate(() => {
      window.native = { nowPlayingItem: { id: '1' }, isAuthorized: true, isPlaying: true, calls: [],
        async setQueue({ song }) { this.calls.push(`queue:${song}`); if (this.delay) await new Promise(resolve => { window.release = resolve; }); this.nowPlayingItem = { attributes: { playParams: { catalogId: song } } }; },
        async play() { this.calls.push('play'); this.isPlaying = true; }, async pause() { this.calls.push('pause'); this.isPlaying = false; } };
      window.MusicKit = { getInstance: () => native };
    });
    assert.equal((await page.evaluate(syncPlaybackInPage, args('apple-music', '2'))).ok, true);
    assert.equal((await page.evaluate(syncPlaybackInPage, args('apple-music', '2', 'paused'))).ok, true);
    await page.evaluate(() => { native.delay = true; });
    await page.evaluate(`window.testSync = ${syncPlaybackInPage.toString()}`);
    await page.evaluate(input => { window.result = testSync(input); }, args('apple-music', '3', 'playing', 'cancel-fixture-001'));
    await expect.poll(() => page.evaluate(() => Boolean(window.release))).toBe(true);
    await page.evaluate(cancelPlaybackSyncInPage, 'cancel-fixture-001');
    await page.evaluate(() => release());
    const result = await page.evaluate(() => window.result);
    assert.equal(result.ok, false); assert.equal(result.cancelled, true);
    assert.deepEqual(await page.evaluate(() => native.calls), ['queue:2', 'play', 'pause', 'queue:3']);
    assert.equal(await page.evaluate(() => window.__sharflowerFollowBusy), null);
  });

  const setupSpotify = async () => {
    await page.goto('https://open.spotify.com/search');
    await page.setContent('<input data-testid="search-input" value="original search"><button data-testid="control-button-playpause" aria-label="Play"></button><main></main>');
    await page.evaluate(() => {
      window.native = { id: '0000000000000000000001', playing: false, calls: [] };
      window.SharflowerSpotifyTrack = () => ({ sourceUrl: `https://open.spotify.com/track/${native.id}` });
      const toggle = document.querySelector('button');
      toggle.onclick = () => { native.playing = !native.playing; native.calls.push('toggle'); toggle.setAttribute('aria-label', native.playing ? 'Pause' : 'Play'); };
      window.addTrack = (id, origin = location.origin) => {
        const row = document.createElement('div'); row.setAttribute('role', 'row');
        const anchor = document.createElement('a'); anchor.href = `${origin}/track/${id}`; anchor.textContent = 'Target';
        const play = document.createElement('button'); play.dataset.testid = 'play-button';
        play.onclick = () => { native.id = id; native.playing = true; native.calls.push(`play:${id}`); toggle.setAttribute('aria-label', 'Pause'); };
        row.append(anchor, play); document.querySelector('main').append(row);
      };
    });
  };
  await t.test('Spotify uses exact same-origin track ID and restores untouched search text', async () => {
    await setupSpotify();
    await page.evaluate(() => {
      addTrack('0000000000000000000002', 'https://untrusted.example');
      addTrack('0000000000000000000022');
      document.querySelector('input').oninput = event => { if (event.target.value === 'Target Artist') addTrack('0000000000000000000002'); };
    });
    assert.equal((await page.evaluate(syncPlaybackInPage, args('spotify', '0000000000000000000002'))).ok, true);
    assert.equal(await page.locator('input').inputValue(), 'original search');
    assert.deepEqual(await page.evaluate(() => native.calls), ['play:0000000000000000000002']);
    assert.equal((await page.evaluate(syncPlaybackInPage, args('spotify', '0000000000000000000002', 'paused'))).ok, true);
    assert.equal((await page.evaluate(syncPlaybackInPage, args('spotify', '0000000000000000000003', 'paused'))).waiting, true);
    assert.equal(await page.evaluate(() => native.playing), false);
  });

  await t.test('Spotify cancellation releases lock and preserves a user-edited query', async () => {
    await setupSpotify();
    await page.evaluate(`window.testSync = ${syncPlaybackInPage.toString()}`);
    await page.evaluate(input => { window.result = testSync(input); }, args('spotify', '0000000000000000000002'));
    await expect(page.locator('input')).toHaveValue('Target Artist');
    await page.locator('input').fill('my own query');
    await page.evaluate(cancelPlaybackSyncInPage, 'fixture-token-001');
    assert.equal((await page.evaluate(() => window.result)).cancelled, true);
    await page.evaluate(() => addTrack('0000000000000000000002'));
    assert.deepEqual(await page.evaluate(() => native.calls), []);
    assert.equal(await page.locator('input').inputValue(), 'my own query');
    assert.equal(await page.evaluate(() => window.__sharflowerFollowBusy), null);
  });

  await t.test('YouTube aligns after delayed loading, advances playing time and preserves a paused position', async () => {
    await page.goto('https://music.youtube.com/');
    await page.evaluate(() => {
      const player = document.createElement('div'); player.id = 'movie_player'; document.body.append(player);
      window.native = { id: 'fixture0001', state: 1, position: 0, at: performance.now(), rate: 1, seeks: [] };
      const position = () => native.position + (native.state === 1 ? (performance.now() - native.at) / 1000 * native.rate : 0);
      Object.assign(player, { getVideoData: () => ({ video_id: native.id }), getPlayerState: () => native.state,
        getCurrentTime: position, getDuration: () => 300, setPlaybackRate(value) { native.position = position(); native.at = performance.now(); native.rate = value; },
        loadVideoById(value) { native.loadStart = value.startSeconds; setTimeout(() => { native.id = value.videoId; native.position = value.startSeconds; native.at = performance.now(); native.state = 1; }, 400); },
        seekTo(value) { native.seeks.push(value); native.position = value; native.at = performance.now(); },
        playVideo() { native.at = performance.now(); native.state = 1; }, pauseVideo() { native.position = position(); native.state = 2; } });
    });
    const timing = { positionMs: 65_000, durationMs: 300_000, rate: 1, sampledAt: Date.now() - 2000 };
    const result = await page.evaluate(syncPlaybackInPage, { ...args('youtube-music', 'fixture0002'), timing });
    assert.equal(result.positionSynced, true); assert.ok(await page.evaluate(() => native.seeks.at(-1) >= 67.35 && native.seeks.at(-1) < 69));
    const paused = await page.evaluate(syncPlaybackInPage, { ...args('youtube-music', 'fixture0002', 'paused'), timing: { ...timing, positionMs: 42_000 } });
    assert.equal(paused.positionSynced, true); assert.equal(await page.evaluate(() => native.position), 42); assert.equal(await page.evaluate(() => native.state), 2);
  });
  await t.test('Apple Music seeks only after the requested item is ready and confirms its time', async () => {
    await page.goto('https://music.apple.com/kr/browse');
    await page.evaluate(() => {
      window.native = { nowPlayingItem: { id: '1' }, isAuthorized: true, isPlaying: false, currentPlaybackTime: 0, currentPlaybackDuration: 300,
        async setQueue({ song }) { await new Promise(resolve => setTimeout(resolve, 250)); this.nowPlayingItem = { id: song }; },
        async play() { this.isPlaying = true; }, async pause() { this.isPlaying = false; },
        async seekToTime(time) { this.seekItem = this.nowPlayingItem.id; this.currentPlaybackTime = time; } };
      window.MusicKit = { getInstance: () => native };
    });
    const result = await page.evaluate(syncPlaybackInPage, { ...args('apple-music', '2'), timing: { positionMs: 90_000, durationMs: 300_000, rate: 1, sampledAt: Date.now() - 1000 } });
    assert.equal(result.positionSynced, true); assert.equal(await page.evaluate(() => native.seekItem), '2'); assert.ok(await page.evaluate(() => native.currentPlaybackTime >= 91.2));
    for (const hang of [false, true]) {
      await page.evaluate(hang => { native.seekToTime = () => hang ? new Promise(() => {}) : Promise.reject(new Error('not ready')); }, hang);
      const failed = await page.evaluate(syncPlaybackInPage, { ...args('apple-music', '2'), timing: { positionMs: 20_000, durationMs: 300_000, rate: 1, sampledAt: Date.now() } });
      assert.deepEqual(failed, { ok: true, positionSynced: false });
    }
  });
  await t.test('Spotify native progress input seeks the exact track without changing playback state', async () => {
    await setupSpotify();
    await page.evaluate(() => {
      const position = document.createElement('span'); position.dataset.testid = 'playback-position'; position.textContent = '0:00';
      const duration = document.createElement('span'); duration.dataset.testid = 'playback-duration'; duration.textContent = '5:00';
      const slider = document.createElement('input'); slider.type = 'range'; slider.min = '0'; slider.max = '300'; slider.step = '.01'; slider.dataset.testid = 'playback-progressbar';
      slider.onchange = () => { const time = Number(slider.value); position.textContent = `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`; native.seek = time; };
      document.body.append(position, duration, slider);
    });
    const result = await page.evaluate(syncPlaybackInPage, { ...args('spotify', '0000000000000000000001', 'paused'), timing: { positionMs: 75_000, durationMs: 300_000, rate: 1, sampledAt: Date.now() - 5000 } });
    assert.equal(result.positionSynced, true); assert.equal(await page.evaluate(() => native.seek), 75); assert.equal(await page.evaluate(() => native.playing), false);
    await page.locator('[data-testid=playback-progressbar]').evaluate(element => element.remove());
    assert.equal((await page.evaluate(syncPlaybackInPage, { ...args('spotify', '0000000000000000000001', 'paused'), timing: { positionMs: 90_000, durationMs: 300_000, rate: 1, sampledAt: Date.now() } })).positionSynced, false, 'unavailable seek controls do not claim a position match');
  });

  await t.test('wrong host, invalid IDs, and concurrent queue mutations cannot operate the player', async () => {
    assert.equal((await page.evaluate(syncPlaybackInPage, args('apple-music', '2'))).ok, false);
    assert.equal((await page.evaluate(syncPlaybackInPage, args('spotify', '../bad'))).ok, false);
    await page.evaluate(() => { window.__sharflowerWebQueueBusy = true; });
    assert.equal((await page.evaluate(syncPlaybackInPage, args('spotify', '0000000000000000000002'))).ok, false);
  });
  await t.test('catalog search cancellation restores its query, preserves later user edits and never controls playback', async () => {
    await setupSpotify(); await page.evaluate(`window.testTrackSearch = ${searchTracksInPage.toString()}`);
    const search = async token => page.evaluate(input => { window.lookupResult = testTrackSearch(input); }, { platform: 'spotify', title: 'Target', artist: 'Artist', token });
    await search('lookup-cancel-001'); await expect(page.locator('input')).toHaveValue('Target Artist');
    await page.evaluate(cancelPlaybackSyncInPage, 'lookup-cancel-001');
    assert.equal((await page.evaluate(() => lookupResult)).candidates.length, 0); await expect(page.locator('input')).toHaveValue('original search');
    assert.equal(await page.evaluate(() => window.__sharflowerTrackSearch), null);
    await search('lookup-cancel-002'); await expect(page.locator('input')).toHaveValue('Target Artist');
    await page.locator('input').fill('my own search');
    assert.match((await page.evaluate(() => lookupResult)).error, /검색어/); await expect(page.locator('input')).toHaveValue('my own search');
    assert.deepEqual(await page.evaluate(() => native.calls), []);
  });
});
