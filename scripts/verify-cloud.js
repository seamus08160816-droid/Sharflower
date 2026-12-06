import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { DEFAULT_SETTINGS } from '../extension/shared.js';
import { findChrome } from './chrome.js';

// Uses disposable device accounts and deletes them even when verification fails.
const base = DEFAULT_SETTINGS.serverUrl;
const api = async (path, token, method = 'GET', body) => {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000) });
  const data = await response.json(); assert.ok(response.ok, `${response.status}: ${data.error}`); return data;
};
let context, ownToken, friend;
try {
  assert.equal((await api('/health')).ok, true);
  context = await chromium.launchPersistentContext('', { executablePath: await findChrome(), headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging', '--autoplay-policy=no-user-gesture-required'], viewport: { width: 1100, height: 850 } });
  context.setDefaultTimeout(15_000);
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const page = await context.newPage(); await page.goto(`chrome-extension://${id}/settings.html`);
  const rpc = message => page.evaluate(async message => { const result = await chrome.runtime.sendMessage(message); if (!result.ok) throw new Error(result.error); return result.data; }, message);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.getByLabel('내 이름', { exact: true }).fill('공용 서버 검증');
  assert.equal(await page.locator('details').evaluate(e => e.open), false, 'Advanced server setup is optional');
  await page.getByRole('button', { name: '연결하기', exact: true }).click();
  await page.getByLabel('방 이름', { exact: true }).waitFor();
  ownToken = await page.evaluate(async base => (await chrome.storage.local.get('credentials')).credentials[base], base);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).connected).toBe(true);
  assert.equal((await rpc({ type: 'GET_APP' })).transport, 'polling');
  const password = crypto.randomUUID();
  await page.getByLabel('방 이름', { exact: true }).fill('자동 검증 중 · 임시 방');
  await page.getByRole('checkbox', { name: '비밀번호 사용' }).check();
  await page.getByLabel('방 비밀번호', { exact: true }).fill(password);
  await page.getByRole('button', { name: '방 만들기', exact: true }).click();
  await page.locator('.room-code').waitFor();
  const own = await rpc({ type: 'GET_APP' });
  assert.equal(own.self.sharePlayback, true, 'New cloud accounts use the current sharing default');
  friend = await api('/v1/session', null, 'POST', { displayName: '공용 서버 친구' });
  const rejected = await fetch(base + '/v1/rooms/join', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${friend.token}` }, body: JSON.stringify({ code: own.room.code, password: 'wrong-password' }) });
  assert.equal(rejected.status, 403); await rejected.text();
  await api('/v1/rooms/join', friend.token, 'POST', { code: own.room.code, password });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.length, { timeout: 15_000 }).toBe(2);
  const item = { type: 'track', title: '공용 서버에서 함께 듣는 곡', sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' };
  const rec = await api('/v1/recommendations', friend.token, 'POST', { item, requestId: crypto.randomUUID() });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(u => u.id === friend.state.self.id)?.recommendation?.id, { timeout: 15_000 }).toBe(rec.id);
  await api('/v1/me', friend.token, 'PATCH', { displayName: '프로필 변경 확인', sharePlayback: true });
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: item });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(u => u.id === friend.state.self.id)?.playback?.track?.title, { timeout: 15_000 }).toBe(item.title);
  await api('/v1/playback', friend.token, 'POST', { state: 'paused', updateTitle: true, track: { ...item, title: '共有する曲名' } });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(u => u.id === friend.state.self.id)?.playback?.track?.title, { timeout: 15_000 }).toBe('共有する曲名');
  const profile = await api(`/v1/profiles/${friend.state.self.id}`, ownToken);
  assert.equal(profile.history[0].id, rec.id); assert.equal(profile.user.displayName, '프로필 변경 확인');
  for (const sample of [
    { platform: 'spotify', title: 'Spotify cloud verification', sourceUrl: 'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh' },
    { platform: 'apple-music', title: 'Apple cloud verification', sourceUrl: 'https://music.apple.com/us/song/987654321' }
  ]) {
    await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: sample });
    await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(u => u.id === friend.state.self.id)?.playback?.track?.platform, { timeout: 15_000 }).toBe(sample.platform);
  }
  const album = { platform: 'apple-music', type: 'album', title: 'Apple album cloud verification', sourceUrl: 'https://music.apple.com/us/album/123456789' };
  await api('/v1/recommendations', friend.token, 'POST', { item: album, requestId: crypto.randomUUID() });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(u => u.id === friend.state.self.id)?.recommendation?.item.platform, { timeout: 15_000 }).toBe('apple-music');

  // Real MV3 delivery through the production polling feed, including ACK deduplication.
  await context.route('https://music.youtube.com/**', route => route.fulfill({ path: resolve('tests/fixtures/music.html'), contentType: 'text/html' }));
  const music = await context.newPage(); music.on('pageerror', error => errors.push(error.message));
  await music.goto('https://music.youtube.com/watch?v=fixture0001');
  const root = music.locator('#sharflower-root');
  const friendRow = root.locator(`[data-user-id="${friend.state.self.id}"]`);
  await expect(friendRow.locator('.avatar')).toBeVisible();
  await expect.poll(async () => (await api('/v1/state', ownToken)).self.playback?.track?.title, { timeout: 15_000 }).toBe('첫 번째 곡');
  await music.evaluate(() => {
    globalThis.cloudReactionIds = [];
    const layer = document.querySelector('#sharflower-root').shadowRoot.querySelector('.reaction-layer');
    new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes) if (node.dataset?.reactionId) cloudReactionIds.push(node.dataset.reactionId); }).observe(layer, { childList: true });
  });
  await friendRow.locator('.avatar').click();
  const picker = root.getByRole('dialog', { name: '곡에 반응 보내기' });
  for (const label of ['하트', '느낌표', '폭죽', '따봉', '웃음']) await picker.getByRole('button', { name: `${label} 반응 보내기`, exact: true }).click({ force: true });
  await expect.poll(() => music.evaluate(() => cloudReactionIds.length)).toBe(5);
  assert.equal((await api('/v1/reactions/received', friend.token)).items.length, 5);
  const ownTrack = (await api('/v1/state', ownToken)).self.playback.track;
  for (let i = 0; i < 2; i++) await api('/v1/reactions', friend.token, 'POST', { roomId: own.room.id, recipientId: own.self.id, sourceUrl: ownTrack.sourceUrl, emoji: 'heart', requestId: crypto.randomUUID() });
  await expect.poll(() => music.evaluate(() => cloudReactionIds.length), { timeout: 15_000 }).toBe(7);
  assert.equal(new Set(await music.evaluate(() => cloudReactionIds)).size, 7, 'Polling and immediate acknowledgements must not duplicate effects');
  await music.keyboard.press('Escape');
  const followed = { title: 'Cloud follow test', sourceUrl: 'https://music.youtube.com/watch?v=fixture0002' };
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: followed });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(u => u.id === friend.state.self.id)?.playback?.track?.sourceUrl, { timeout: 15_000 }).toBe(followed.sourceUrl);
  await friendRow.locator('.avatar').click();
  await root.getByRole('button', { name: '동기화', exact: true }).click();
  await expect.poll(() => music.evaluate(() => fixture.index), { timeout: 15_000 }).toBe(1);
  await api('/v1/playback', friend.token, 'POST', { state: 'paused', track: followed });
  await expect.poll(() => music.evaluate(() => fixture.paused), { timeout: 15_000 }).toBe(true);
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: { ...followed, sourceUrl: 'https://music.youtube.com/watch?v=fixture0003' } });
  await expect.poll(() => music.evaluate(() => [fixture.index, fixture.paused]), { timeout: 15_000 }).toEqual([2, false]);
  await music.keyboard.press('Escape');
  await root.locator('.own').getByRole('button', { name: '동기화 중지', exact: true }).click();
  assert.equal((await rpc({ type: 'GET_APP' })).following.active, false);
  await music.close();

  await page.locator('.nav').getByRole('button', { name: '프로필', exact: true }).click();
  await expect(page.getByLabel('이름', { exact: true })).toBeVisible();
  await expect(page.locator('.received-reactions')).toContainText('❤️ 프로필 변경 확인 · 2회');
  await expect(page.locator('.received-reactions')).toContainText('첫 번째 곡');
  await page.getByLabel('이름', { exact: true }).fill('클라우드 프로필 저장 확인');
  await page.getByLabel('프로필 사진', { exact: true }).setInputFiles(resolve('extension/icons/icon-128.png'));
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.displayName).toBe('클라우드 프로필 저장 확인');
  assert.ok((await rpc({ type: 'GET_APP' })).self.avatarUrl.startsWith('data:image/webp;base64,'));
  await page.reload();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).connected).toBe(true);
  assert.equal((await rpc({ type: 'GET_APP' })).room.id, own.room.id);
  const pageCdp = await context.newCDPSession(page);
  await pageCdp.send('ServiceWorker.enable');
  await pageCdp.send('ServiceWorker.stopAllWorkers');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).connected).toBe(true);
  assert.equal((await rpc({ type: 'GET_APP' })).room.id, own.room.id);
  await api('/v1/presence', friend.token, 'POST', { online: false });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).members.find(u => u.id === friend.state.self.id)?.online, { timeout: 15_000 }).toBe(false);
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/cloud-extension.png', fullPage: true });
  await rpc({ type: 'API', path: '/v1/rooms/transfer', method: 'POST', body: { roomId: own.room.id, userId: friend.state.self.id } });
  assert.equal((await api('/v1/state', friend.token)).room.ownerId, friend.state.self.id);
  for (let index = 2; index <= 5; index++) await rpc({ type: 'API', path: '/v1/rooms', method: 'POST', body: { name: `다중 방 검증 ${index}`, requestId: crypto.randomUUID() } });
  const many = await rpc({ type: 'GET_APP' }); assert.equal(many.rooms.length, 5);
  const sixth = await fetch(base + '/v1/rooms', { method: 'POST', headers: { Authorization: `Bearer ${ownToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '거부되어야 하는 여섯 번째 방', requestId: crypto.randomUUID() }) });
  assert.equal(sixth.status, 409); await sixth.text();
  const switching = await context.newPage(); await switching.goto('https://music.youtube.com/watch?v=fixture0001');
  const dots = switching.locator('#sharflower-root .own .room-dot'); await expect(dots).toHaveCount(5);
  await dots.first().click(); await expect(dots.first()).toHaveAttribute('aria-pressed', 'true');
  assert.equal((await api('/v1/state', ownToken)).room.id, own.room.id);
  await dots.last().click(); await expect(dots.last()).toHaveAttribute('aria-pressed', 'true');
  const selected = (await rpc({ type: 'GET_APP' })).room;
  await rpc({ type: 'API', path: '/v1/rooms/leave', method: 'POST', body: { roomId: selected.id } });
  await expect(dots).toHaveCount(4); assert.equal((await api('/v1/state', ownToken)).room.id, own.room.id);
  await switching.close();
  assert.deepEqual(errors, []);
  console.log('Public HTTPS + isolated Chrome: continuous follow through polling, follow stop, thumbs-up and repeated reactions, ACK deduplication, private history, three-platform payloads, recommendations, profile autosave, reconnect, presence and multi-room checks passed.');
} finally {
  for (const token of [ownToken, friend?.token].filter(Boolean)) await api('/v1/me', token, 'DELETE').catch(error => console.error('Test account cleanup failed:', error.message));
  await context?.close();
}
