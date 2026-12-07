import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { DEFAULT_SETTINGS } from '../extension/shared.js';
import { findChrome } from './chrome.js';
// Production transport, disposable accounts and an isolated player; never reads a user's music session.
const base = process.env.SHARFLOWER_TEST_SERVER_URL || DEFAULT_SETTINGS.serverUrl;
const api = async (path, token, method = 'GET', body) => {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15_000) });
  const data = await response.json(); assert.ok(response.ok, `${response.status}: ${data.error}`); return data;
};
let context, ownToken, friend;
try {
  assert.equal((await api('/health')).playbackTiming, true);
  context = await chromium.launchPersistentContext('', { executablePath: await findChrome(), headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging', '--autoplay-policy=no-user-gesture-required'] });
  await context.route('https://music.youtube.com/**', route => route.fulfill({ path: resolve('tests/fixtures/music.html'), contentType: 'text/html' }));
  await context.route('https://lh3.googleusercontent.com/**', route => route.abort());
  const music = await context.newPage(); await music.goto('https://music.youtube.com/watch?v=fixture0001');
  const cdp = await context.browser().newBrowserCDPSession(), { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const page = await context.newPage(); await page.goto(`chrome-extension://${id}/settings.html`);
  const rpc = message => page.evaluate(async message => { const result = await chrome.runtime.sendMessage(message); if (!result.ok) throw Error(result.error); return result.data; }, message);
  await rpc({ type: 'CONNECT', serverUrl: base, displayName: '재생 위치 검증 · 임시' });
  ownToken = await page.evaluate(async base => (await chrome.storage.local.get('credentials')).credentials[base], base);
  const own = await rpc({ type: 'API', path: '/v1/rooms', method: 'POST', body: { name: '위치 검증 · 완료 후 삭제', requestId: crypto.randomUUID() } });
  friend = await api('/v1/session', null, 'POST', { displayName: '위치 공유 검증 · 임시' });
  await api('/v1/rooms/join', friend.token, 'POST', { code: own.room.code }); await api('/v1/presence', friend.token, 'POST', { online: true });
  const track = { title: '위치 동기화 테스트', sourceUrl: 'https://music.youtube.com/watch?v=fixture0002' };
  const publish = (positionMs, state = 'playing') => api('/v1/playback', friend.token, 'POST', { state, track, timing: { positionMs, durationMs: 30_000, rate: 1 } });
  await publish(12_000);
  await expect.poll(async () => { const app = await rpc({ type: 'GET_APP' }); return app.connected && app.controls.sync && app.members.find(member => member.id === friend.state.self.id)?.playback?.timing != null; }, { timeout: 20_000 }).toBe(true);
  await rpc({ type: 'START_FOLLOW', userId: friend.state.self.id, roomId: own.room.id });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).following.positionSynced, { timeout: 15_000 }).toBe(true);
  const server = await api('/v1/state', friend.token), actual = await music.evaluate(() => fixture.position);
  const expected = (server.self.playback.timing.positionMs + server.serverTime - server.self.playback.receivedAt) / 1000;
  assert.ok(Math.abs(actual - expected) < 1.5, `position drift ${Math.abs(actual - expected).toFixed(3)}s`);
  await publish(22_000); await expect.poll(() => music.evaluate(() => fixture.position >= 22 && fixture.position < 27), { timeout: 15_000 }).toBe(true);
  await publish(17_000, 'paused'); await expect.poll(() => music.evaluate(() => fixture.paused && Math.abs(fixture.position - 17) < .2), { timeout: 15_000 }).toBe(true);
  await rpc({ type: 'STOP_FOLLOW' }); await publish(4_000);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(member => member.id === friend.state.self.id)?.playback?.state, { timeout: 15_000 }).toBe('playing');
  assert.ok(await music.evaluate(() => fixture.paused && Math.abs(fixture.position - 17) < .2), 'stopped session never seeks later');
  console.log(`HTTPS playback-position sync verified: start drift ${Math.abs(actual - expected).toFixed(3)}s; seek, pause and stop passed.`);
} finally {
  if (friend?.token) await api('/v1/me', friend.token, 'DELETE').catch(() => {});
  if (ownToken) await api('/v1/me', ownToken, 'DELETE').catch(() => {});
  await context?.close();
}
