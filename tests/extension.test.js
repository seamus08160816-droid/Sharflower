import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';

test('native extension: real manifest, settings, music adapter, room sharing, and control messages', { timeout: 60_000 }, async t => {
  const executablePath = await findChrome();
  if (!executablePath) { t.skip('Set SHARFLOWER_CHROME to a recent Chrome/Chromium executable for native extension checks.'); return; }
  const app = createApp();
  let profileReads = 0;
  app.server.on('request', request => {
    if (request.method === 'GET' && request.url.startsWith('/v1/profiles/')) profileReads++;
  });
  const realtimeSockets = new Set();
  app.server.on('upgrade', (_request, socket) => {
    realtimeSockets.add(socket); socket.once('close', () => realtimeSockets.delete(socket));
  });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let context; let friendSocket;
  t.after(async () => { friendSocket?.terminate(); await context?.close(); await app.close(); });
  context = await chromium.launchPersistentContext('', {
    executablePath, headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--autoplay-policy=no-user-gesture-required'], viewport: { width: 1280, height: 900 }
  });
  context.setDefaultTimeout(10_000);
  await context.route('https://music.youtube.com/**', route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('sf-overlay-only')) return route.fulfill({ contentType: 'text/html', body: '<title>탭 이동 검증</title><p>재생하지 않는 유튜브 뮤직 탭</p>' });
    if (url.searchParams.has('hl')) {
      const title = { ko: '첫 번째 곡', en: 'First song', ja: '最初の曲' }[url.searchParams.get('hl')];
      return route.fulfill({ contentType: 'text/html', body: `<meta property="og:url" content="https://music.youtube.com/watch?v=${url.searchParams.get('v')}"><meta property="og:title" content="${title}">` });
    }
    return route.fulfill({ path: resolve('tests/fixtures/music.html'), contentType: 'text/html' });
  });
  await context.route('https://lh3.googleusercontent.com/sharflower-fixture-*', route => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#77917e"/><circle cx="32" cy="32" r="17" fill="#b8ceaa"/></svg>'
  }));
  const errors = [];
  const music = await context.newPage(); music.on('pageerror', error => errors.push(error.message));
  await music.goto('https://music.youtube.com/watch?v=fixture0001');
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage();
  settings.on('pageerror', error => errors.push(error.message));
  await settings.goto(`chrome-extension://${id}/settings.html`);
  const rpc = async message => {
    const response = await settings.evaluate(message => chrome.runtime.sendMessage(message), message);
    assert.equal(response.ok, true, response.error); return response.data;
  };
  await settings.getByLabel('내 이름', { exact: true }).fill('나');
  await settings.getByText('서버 설정 (선택)', { exact: true }).click();
  await settings.getByLabel('공유 서버', { exact: true }).fill(base);
  await settings.getByRole('button', { name: '연결하기', exact: true }).click();
  await settings.getByLabel('방 이름', { exact: true }).waitFor().catch(async error => {
    const diagnostics = await settings.evaluate(() => ({ status: document.querySelector('#status')?.textContent, pane: document.querySelector('#pane')?.textContent }));
    throw new Error(`${error.message}\nConnection diagnostics: ${JSON.stringify(diagnostics)}`);
  });
  await settings.getByLabel('방 이름', { exact: true }).fill('실제 확장 프로그램 검증');
  await settings.getByRole('checkbox', { name: '비밀번호 사용' }).check();
  await settings.getByLabel('방 비밀번호', { exact: true }).fill('native-test-password');
  await settings.getByRole('button', { name: '방 만들기', exact: true }).click();
  await settings.locator('.room-code').waitFor();
  const initial = await rpc({ type: 'GET_APP' });
  assert.equal(initial.settings.sharePlayback, true, 'playback sharing is enabled on first connection');
  assert.ok(initial.room.id);
  const selfId = initial.self.id;
  const own = music.locator(`#sharflower-root [data-user-id="${selfId}"]`);
  await music.bringToFront();
  await expect(own.locator('.bubble')).toHaveText('첫 번째 곡');
  const sourceTab = await settings.evaluate(async () => (await chrome.tabs.query({ url: 'https://music.youtube.com/*' })).find(tab => tab.url.includes('v=fixture0001')));
  const marker = await music.evaluate(() => { window.focusSourceMarker = crypto.randomUUID(); return window.focusSourceMarker; });
  const observerPage = context.waitForEvent('page');
  await settings.evaluate(() => chrome.windows.create({ url: 'https://music.youtube.com/?sf-overlay-only=1', focused: true }));
  const observer = await observerPage;
  const observerOwn = observer.locator(`#sharflower-root [data-user-id="${selfId}"]`);
  const tabCount = await settings.evaluate(async () => (await chrome.tabs.query({})).length);
  for (const selector of ['.main-cover']) {
    await observer.bringToFront();
    await observerOwn.locator(selector).click();
    await expect.poll(() => settings.evaluate(async id => (await chrome.tabs.get(id)).active, sourceTab.id)).toBe(true);
    await expect.poll(() => settings.evaluate(async id => (await chrome.windows.get(id)).focused, sourceTab.windowId)).toBe(true);
    assert.equal(await settings.evaluate(async () => (await chrome.tabs.query({})).length), tabCount, 'own song clicks never create tabs');
    assert.equal(await music.evaluate(() => window.focusSourceMarker), marker, 'source document is never reloaded');
    assert.equal(await music.evaluate(() => fixture.paused), false, 'playback continues in the existing source');
  }
  await observer.bringToFront();
  await observerOwn.locator('.bubble').click();
  await expect(observer.getByRole('dialog', { name: '내 곡 추천' }).getByRole('button', { name: '현재 곡 추천', exact: true })).toBeEnabled();
  assert.equal(await settings.evaluate(async () => (await chrome.tabs.query({})).length), tabCount);
  await observer.keyboard.press('Escape');
  const profileUrl = `chrome-extension://${id}/panel.html#profile`;
  await observerOwn.locator('.avatar').click();
  await expect.poll(() => !!observer.frame({ url: profileUrl })).toBe(true);
  const profilePanel = observer.frame({ url: profileUrl });
  await expect(profilePanel.locator('#pane')).toHaveAttribute('data-pane', 'profile');
  await expect(profilePanel.getByLabel('이름', { exact: true })).toHaveValue('나');
  await expect(profilePanel.getByLabel('프로필 사진', { exact: true })).toBeVisible();
  assert.equal(await settings.evaluate(async () => (await chrome.tabs.query({})).length), tabCount);
  await profilePanel.locator('.panel-close').click();
  await expect.poll(() => !!observer.frame({ url: profileUrl })).toBe(false);
  await observer.close();
  await settings.bringToFront();
  const api = async (path, token, method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json(); assert.ok(response.ok, data.error); return data;
  };
  await settings.locator('.nav').getByRole('button', { name: '프로필', exact: true }).click();
  await expect(settings.getByRole('heading', { name: '내 프로필', exact: true })).toBeVisible();
  assert.equal(profileReads, 0, 'editing your profile does not fetch recommendation history');
  await expect(settings.getByLabel('이름', { exact: true })).toBeVisible();
  await expect(settings.getByLabel('프로필 사진', { exact: true })).toBeVisible();
  await settings.getByLabel('이름', { exact: true }).fill('수정한 프로필');
  await settings.getByLabel('프로필 사진', { exact: true }).setInputFiles(resolve('extension/icons/icon-128.png'));
  await rpc({ type: 'UPDATE_SETTINGS', patch: { hideOfflineUsers: true } });
  await expect(settings.getByLabel('이름', { exact: true })).toHaveValue('수정한 프로필');
  assert.equal(await settings.getByLabel('프로필 사진', { exact: true }).evaluate(input => input.files.length), 1);
  await expect(settings.getByRole('button', { name: '프로필 저장', exact: true })).toHaveCount(0);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.displayName).toBe('수정한 프로필');
  await expect(settings.getByLabel('이름', { exact: true })).toHaveValue('수정한 프로필');
  assert.match((await rpc({ type: 'GET_APP' })).self.avatarUrl, /^data:image\/webp;base64,/);
  await expect(settings.locator('.profile-head h2')).toHaveText('수정한 프로필');
  const avatar = settings.locator('.profile-head .face');
  await expect(avatar.locator('img')).toBeVisible();
  const faceBox = await avatar.boundingBox();
  const photoBox = await avatar.locator('img').boundingBox();
  assert.deepEqual(photoBox, faceBox, 'Uploaded photo fills its circular avatar');
  await mkdir('artifacts', { recursive: true });
  await settings.screenshot({ path: 'artifacts/settings-profile.png', fullPage: true });
  await rpc({ type: 'UPDATE_SETTINGS', patch: { hideOfflineUsers: false } });
  assert.ok(profileReads <= 4, `Profile state updates must reuse loaded data; received ${profileReads} reads`);
  // A solo member can recommend the local song even with playback sharing disabled.
  await rpc({ type: 'UPDATE_SETTINGS', patch: { sharePlayback: false } });
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.playback?.track?.title).toBe('첫 번째 곡');
  assert.equal((await rpc({ type: 'GET_APP' })).members.length, 1);
  assert.equal((await rpc({ type: 'GET_APP' })).settings.sharePlayback, false);
  await settings.locator('.nav').getByRole('button', { name: '곡 추천', exact: true }).click();
  await expect(settings.getByRole('button', { name: '지금 곡 추천', exact: true })).toBeEnabled();
  await settings.getByRole('button', { name: '지금 곡 추천', exact: true }).click();
  await expect(settings.getByText('추천 중', { exact: true })).toBeVisible();
  await expect(settings.locator('#status')).toHaveText('추천했어요.');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.recommendation?.item.title).toBe('첫 번째 곡');

  // HTTP saves must still update the local view if the realtime connection is down.
  const upgradeHandlers = app.server.listeners('upgrade');
  app.server.removeAllListeners('upgrade');
  app.server.on('upgrade', (_request, socket) => socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n'));
  for (const socket of realtimeSockets) socket.destroy();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).connected).toBe(false);
  await settings.getByRole('button', { name: '추천 해제', exact: true }).click();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.recommendation).toBe(null);
  await settings.getByRole('button', { name: '지금 곡 추천', exact: true }).click();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.recommendation?.item.title).toBe('첫 번째 곡');
  await music.bringToFront();
  await expect(own.locator('.recommended')).toBeVisible();
  await expect(own.locator('.recommended')).toHaveAttribute('href', 'https://music.youtube.com/watch?v=fixture0001');
  app.server.removeAllListeners('upgrade');
  for (const handler of upgradeHandlers) app.server.on('upgrade', handler);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).connected, { timeout: 10_000 }).toBe(true);

  const friend = await api('/v1/session', null, 'POST', { displayName: '친구' });
  const joined = await api('/v1/rooms/join', friend.token, 'POST', { code: initial.room.code, password: 'native-test-password' });
  assert.equal(joined.members.find(member => member.id === selfId).recommendation.item.title, '첫 번째 곡');
  friendSocket = new WebSocket(base.replace('http:', 'ws:') + '/realtime');
  await new Promise((resolve, reject) => { friendSocket.once('open', resolve); friendSocket.once('error', reject); });
  friendSocket.send(JSON.stringify({ type: 'auth', token: friend.token }));
  await rpc({ type: 'UPDATE_SETTINGS', patch: { sharePlayback: true } });
  await music.bringToFront();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.playback?.track?.title).toBe('첫 번째 곡');
  await expect(own.locator('.bubble')).toBeVisible();
  await expect(own.locator('.bubble')).toHaveText('첫 번째 곡');
  await settings.bringToFront();
  await settings.locator('.nav').getByRole('button', { name: '설정', exact: true }).click();
  await settings.getByLabel('내 곡명 공유 언어', { exact: true }).selectOption('ja');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.playback?.track?.title).toBe('最初の曲');
  await settings.reload();
  // The selected tab is not persisted; reopen settings to verify the saved preference.
  await settings.locator('.nav').getByRole('button', { name: '설정', exact: true }).click();
  await expect(settings.getByLabel('내 곡명 공유 언어', { exact: true })).toHaveValue('ja');
  await settings.screenshot({ path: 'artifacts/settings-language.png', fullPage: true });
  await expect.poll(async () => {
    const state = await api('/v1/state', friend.token);
    return state.members.find(member => member.id === selfId)?.playback?.track?.title;
  }, { timeout: 10_000 }).toBe('最初の曲');
  await api('/v1/me', friend.token, 'PATCH', { sharePlayback: true });
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: { type: 'track', title: 'Friend-selected title', artist: '친구', sourceUrl: 'https://music.youtube.com/watch?v=fixture0003' } });
  await music.bringToFront();
  await expect(music.locator(`#sharflower-root [data-user-id="${friend.state.self.id}"] .bubble`)).toHaveText('Friend-selected title');
  await expect(own.locator('.bubble')).toHaveText('最初の曲');
  await own.getByRole('button', { name: '일시정지', exact: true }).click();
  await expect.poll(() => music.evaluate(() => fixture.paused)).toBe(true);
  await expect(own.getByRole('button', { name: '재생', exact: true })).toBeEnabled();
  await rpc({ type: 'UPDATE_SETTINGS', patch: { songTitleLanguage: 'auto' } });
  await expect.poll(async () => {
    const state = await api('/v1/state', friend.token);
    const playback = state.members.find(member => member.id === selfId)?.playback;
    return [playback?.track?.title, playback?.state];
  }).toEqual(['첫 번째 곡', 'paused']);
  await own.getByRole('button', { name: '재생', exact: true }).click();
  await expect.poll(() => music.evaluate(() => fixture.paused)).toBe(false);
  await own.getByRole('button', { name: '다음 곡', exact: true }).click();
  await expect(own.locator('.bubble')).toHaveText('두 번째 곡');
  await expect.poll(async () => {
    const state = await api('/v1/state', friend.token);
    return state.members.find(member => member.id === selfId)?.playback?.track?.title;
  }).toBe('두 번째 곡');
  const rec = { type: 'track', title: '방 전체 추천곡', artist: '친구', sourceUrl: 'https://music.youtube.com/watch?v=fixture0003', coverUrl: '' };
  await api('/v1/recommendations', friend.token, 'POST', { item: rec, requestId: 'native-recommendation' });
  const friendRow = music.locator(`#sharflower-root [data-user-id="${friend.state.self.id}"]`);
  await expect(friendRow.locator('.recommended')).toBeVisible();
  await expect(friendRow.locator('.recommended')).toHaveAttribute('href', rec.sourceUrl);
  await expect(own.locator('.bubble')).toHaveText('두 번째 곡');
  // Queue a friend's song in the actual music tab without interrupting the current track.
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: { ...rec, title: '친구가 다시 듣는 곡', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' } });
  await expect(friendRow.locator('.bubble')).toHaveText('친구가 다시 듣는 곡');
  await friendRow.locator('.bubble').click();
  await music.locator('#sharflower-root').getByRole('button', { name: '내 다음 곡으로 추가', exact: true }).click();
  await expect(music.locator('#sharflower-root .notice')).toHaveText('내 다음 곡으로 추가했어요.');
  await expect(own.locator('.bubble')).toHaveText('두 번째 곡');
  assert.equal(await music.evaluate(() => fixture.queueRequests.length), 1);
  assert.deepEqual(await music.evaluate(() => fixture.queueState.items.map(item => item.playlistPanelVideoRenderer.videoId)), ['fixture0001', 'fixture0002', 'fixture0001', 'fixture0003']);
  await own.getByRole('button', { name: '다음 곡', exact: true }).click();
  await expect(own.locator('.bubble')).toHaveText('첫 번째 곡');
  await rpc({ type: 'UPDATE_SETTINGS', patch: { hideOfflineUsers: true } });
  friendSocket.close();
  await expect(friendRow).toHaveCount(0);
  await expect(own.getByRole('button', { name: '다음 곡', exact: true })).toBeVisible();
  await rpc({ type: 'UPDATE_SETTINGS', patch: { hideOfflineUsers: false } });
  await expect(friendRow).toHaveCount(1);
  await expect(friendRow.locator('.recommended')).toBeVisible();
  await mkdir('artifacts', { recursive: true });
  await music.screenshot({ path: 'artifacts/extension-native.png', fullPage: true });
  await music.goto(base + '/preview');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).controls.connected).toBe(false);
  const stopped = await rpc({ type: 'GET_APP' });
  assert.equal(stopped.self.playback.track.title, '첫 번째 곡');
  assert.equal(stopped.self.playback.state, 'paused');
  await expect.poll(async () => {
    const state = await api('/v1/state', friend.token);
    return state.members.find(member => member.id === selfId)?.playback?.state;
  }).toBe('stopped');
  const firstWindowPage = context.waitForEvent('page');
  await settings.evaluate(() => chrome.windows.create({ url: 'https://music.youtube.com/watch?v=fixture0001', focused: true }));
  const firstWindowMusic = await firstWindowPage;
  const secondWindowPage = context.waitForEvent('page');
  await settings.evaluate(() => chrome.windows.create({ url: 'https://music.youtube.com/watch?v=fixture0002', focused: true }));
  const secondWindowMusic = await secondWindowPage;
  // Both windows retain their overlay while a different window has focus.
  await expect(firstWindowMusic.locator('#sharflower-root .stack')).toBeVisible();
  await expect(secondWindowMusic.locator('#sharflower-root .stack')).toBeVisible();
  await settings.bringToFront();
  await expect(firstWindowMusic.locator('#sharflower-root .stack')).toBeVisible();
  await expect(secondWindowMusic.locator('#sharflower-root .stack')).toBeVisible();
  assert.deepEqual(errors, []);
});
