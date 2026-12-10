import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';

test('native extension: profile follow, continuous changes, stop/manual override, and current-song recommendation', { timeout: 60_000 }, async t => {
  const executablePath = await findChrome(); if (!executablePath) { t.skip('Chrome required'); return; }
  const app = createApp(); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let context, socket;
  t.after(async () => { socket?.terminate(); await context?.close(); await app.close(); });
  context = await chromium.launchPersistentContext('', { executablePath, headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--autoplay-policy=no-user-gesture-required'], viewport: { width: 1350, height: 900 } });
  await context.route('https://music.youtube.com/**', route => route.fulfill({ path: resolve('tests/fixtures/music.html'), contentType: 'text/html' }));
  await context.route('https://lh3.googleusercontent.com/**', route => route.abort());
  const errors = [];
  const music = await context.newPage(); music.on('pageerror', error => errors.push(error.message));
  await music.goto('https://music.youtube.com/watch?v=fixture0001');
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage(); await settings.goto(`chrome-extension://${id}/settings.html`);
  const raw = message => settings.evaluate(message => chrome.runtime.sendMessage(message), message);
  const rpc = async message => { const result = await raw(message); assert.equal(result.ok, true, result.error); return result.data; };
  await rpc({ type: 'CONNECT', serverUrl: base, displayName: '나' });
  await rpc({ type: 'API', path: '/v1/rooms', method: 'POST', body: { name: '동기화 검증', requestId: crypto.randomUUID() } });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).controls.sync).toBe(true);
  const initial = await rpc({ type: 'GET_APP' });
  const api = async (path, token, method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json(); assert.ok(response.ok, result.error); return result;
  };
  const friend = await api('/v1/session', null, 'POST', { displayName: '동기화 친구' });
  await api('/v1/rooms/join', friend.token, 'POST', { code: initial.room.code });
  socket = new WebSocket(base.replace('http:', 'ws:') + '/realtime');
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  socket.send(JSON.stringify({ type: 'auth', token: friend.token }));
  const publish = (suffix, state = 'playing', sourceUrl = `https://music.youtube.com/watch?v=fixture000${suffix}`, timing = null) => api('/v1/playback', friend.token, 'POST', {
    state, timing, track: { title: `Friend song ${suffix}`, artist: 'Artist', sourceUrl } });
  await publish('2', 'playing', undefined, { positionMs: 12_000, durationMs: 30_000, rate: 1 });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(member => member.id === friend.state.self.id)?.online).toBe(true);
  await music.bringToFront();
  const root = music.locator('#sharflower-root'), own = root.locator(`[data-user-id="${initial.self.id}"]`), other = root.locator(`[data-user-id="${friend.state.self.id}"]`);
  await other.locator('.avatar').click();
  await root.getByRole('button', { name: '동기화', exact: true }).click();
  await expect.poll(() => music.evaluate(() => fixture.index)).toBe(1);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).following.status).toBe('following');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).following.positionSynced).toBe(true);
  assert.ok(await music.evaluate(() => fixture.position >= 12 && fixture.position < 16), 'start at the friend position including transport and player delay');
  await expect.poll(() => settings.evaluate(async () => (await chrome.storage.local.get('listenAlong')).listenAlong?.userId)).toBe(friend.state.self.id);
  const workerCdp = await context.newCDPSession(settings);
  await workerCdp.send('ServiceWorker.enable'); await workerCdp.send('ServiceWorker.stopAllWorkers');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).following.status).toBe('following');
  assert.equal((await rpc({ type: 'GET_APP' })).following.userId, friend.state.self.id);
  await publish('2', 'playing', undefined, { positionMs: 21_000, durationMs: 30_000, rate: 1 });
  await expect.poll(() => music.evaluate(() => fixture.position >= 21 && fixture.position < 24)).toBe(true);
  await publish('2', 'paused', undefined, { positionMs: 19_000, durationMs: 30_000, rate: 1 });
  await expect.poll(() => music.evaluate(() => fixture.paused && Math.abs(fixture.position - 19) < .2)).toBe(true);
  await expect.poll(async () => { const published = await api('/v1/state', friend.token); const timing = published.members.find(member => member.id === initial.self.id).playback.timing; return timing && timing.positionMs >= 12_000; }).toBe(true);
  await music.keyboard.press('Escape');
  await expect(own.getByRole('button', { name: '동기화 중지', exact: true })).toBeVisible();
  await publish('2', 'paused'); await expect.poll(() => music.evaluate(() => fixture.paused)).toBe(true);
  await publish('3', 'paused');
  // The server retains the last played track for paused reports.
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(member => member.id === friend.state.self.id).playback.state).toBe('paused');
  assert.equal(await music.evaluate(() => fixture.index), 1);
  await publish('3'); await expect.poll(() => music.evaluate(() => [fixture.index, fixture.paused])).toEqual([2, false]);
  await own.getByRole('button', { name: '동기화 중지', exact: true }).click();
  assert.equal((await rpc({ type: 'GET_APP' })).following.active, false);
  const clicks = await music.evaluate(() => fixture.clicks.length);
  await publish('1');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(member => member.id === friend.state.self.id).playback.track.title).toBe('Friend song 1');
  assert.equal(await music.evaluate(() => fixture.clicks.length), clicks, 'stopped follow cannot issue late native commands');

  // The full profile also exposes the same action.
  await publish('1', 'paused');
  await settings.goto(`chrome-extension://${id}/settings.html?profile=${friend.state.self.id}`);
  await settings.getByRole('button', { name: '동기화', exact: true }).click();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).following.status).toBe('waiting');
  assert.equal(await music.evaluate(() => fixture.index), 2);
  await publish('1');
  await expect.poll(() => music.evaluate(() => fixture.index)).toBe(0);
  await music.bringToFront(); await own.getByRole('button', { name: '다음 곡', exact: true }).click();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).following.active).toBe(false);
  await expect.poll(() => music.evaluate(() => fixture.index)).toBe(1);
  await publish('1', 'paused');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(member => member.id === friend.state.self.id).playback.state).toBe('paused');
  assert.equal(await music.evaluate(() => fixture.paused), false, 'own controls take over from following');

  await expect(own.locator('.bubble')).toHaveText('두 번째 곡');
  await own.locator('.bubble').click();
  await root.getByRole('button', { name: '현재 곡 추천', exact: true }).click();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.recommendation?.item.sourceUrl).toBe('https://music.youtube.com/watch?v=fixture0002');
  assert.equal((await raw({ type: 'RECOMMEND_CURRENT', roomId: initial.room.id, sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' })).ok, false);
  assert.equal((await raw({ type: 'RECOMMEND_CURRENT', roomId: 'old-room', sourceUrl: 'https://music.youtube.com/watch?v=fixture0002' })).ok, false);

  await publish('S', 'playing', 'https://open.spotify.com/track/0000000000000000000001');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(member => member.id === friend.state.self.id).playback.track.platform).toBe('spotify');
  await other.locator('.avatar').click();
  await expect(root.getByRole('button', { name: '동기화', exact: true })).toBeVisible();
  assert.equal((await raw({ type: 'START_FOLLOW', userId: friend.state.self.id, roomId: initial.room.id })).ok, true);
  await rpc({ type: 'STOP_FOLLOW' });
  assert.deepEqual(errors, []);
});
