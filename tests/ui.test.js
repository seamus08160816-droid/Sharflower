import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app.js';
import { DEFAULT_SETTINGS } from '../extension/shared.js';
import { findChrome } from '../scripts/chrome.js';

test('browser: reference layout, recommendation hit target, own controls, offline filtering, and settings', { timeout: 60_000 }, async t => {
  const executablePath = await findChrome();
  if (!executablePath) { t.skip('Set SHARFLOWER_CHROME to a Chrome/Chromium executable to run browser checks.'); return; }
  const app = createApp(); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let browser;
  t.after(async () => { await browser?.close(); await app.close(); });
  browser = await chromium.launch({ executablePath, headless: true });
  await mkdir('artifacts', { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(10_000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/preview');
  const root = page.locator('#sharflower-root');
  const friend = root.locator('[data-user-id="minjun"]');
  const own = root.locator('[data-user-id="me"]');
  await friend.waitFor(); await page.waitForTimeout(450);
  const cover = await friend.locator('.main-cover').boundingBox();
  const bubble = await friend.locator('.bubble').boundingBox();
  const avatar = await friend.locator('.avatar').boundingBox();
  assert.ok(cover.x < bubble.x && bubble.x < avatar.x, 'cover → song → profile follows the drawing');
  const rec = friend.locator('.recommended'); const recBox = await rec.boundingBox();
  assert.ok(recBox.x < cover.x);
  assert.equal(recBox.y + recBox.height / 2, cover.y + cover.height / 2);
  assert.ok(Number(await rec.evaluate(e => getComputedStyle(e).opacity)) < .5);
  const disc = rec.locator('.vinyl');
  assert.equal(await rec.evaluate(e => getComputedStyle(e).borderRadius), '50%');
  assert.notEqual(await disc.evaluate(e => getComputedStyle(e).transform), 'matrix(1, 0, 0, 1, 0, 0)');
  const capture = async name => page.screenshot({ path: 'artifacts/vinyl-' + name + '.png',
    clip: { x: Math.floor(cover.x - 90), y: Math.floor(cover.y - 28), width: 380, height: 100 } });
  await capture('rest');
  await page.mouse.move(cover.x - 3, cover.y + 20);
  await expect(rec).toHaveCSS('opacity', '1');
  await expect(disc).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  const openRecord = await rec.boundingBox();
  assert.ok(openRecord.x + openRecord.width < cover.x);
  assert.equal(openRecord.y, recBox.y);
  await capture('open');
  await page.mouse.move(openRecord.x + 26, openRecord.y + 26, { steps: 8 });
  assert.ok(await rec.evaluate(e => e.matches(':hover')));
  await page.mouse.move(10, 10);
  await expect(rec).toHaveCSS('opacity', '0.42');
  await own.locator('.main-cover').click();
  assert.match(await page.locator('#activity').textContent(), /연결된 유튜브 뮤직 탭으로 이동/);
  await own.locator('.bubble').click();
  await root.getByRole('button', { name: '현재 곡 추천', exact: true }).click();
  assert.match(await page.locator('#activity').textContent(), /현재 곡 추천/);
  await rec.click({ position: { x: 8, y: 15 } });
  assert.match(await root.locator('.song-platform').textContent(), /YouTube Music/);
  await root.getByRole('button', { name: '유튜브 뮤직에서 열기', exact: true }).click();
  assert.match(await page.locator('#activity').textContent(), /Afterglow/);
  assert.equal(await friend.locator('.main-cover').getAttribute('href'), 'https://music.youtube.com/watch?v=demo0000001');
  await own.getByRole('button', { name: '일시정지', exact: true }).click();
  assert.equal(await own.getByRole('button', { name: '재생', exact: true }).count(), 1);
  await own.getByRole('button', { name: '다음 곡', exact: true }).click();
  assert.equal(await own.locator('.bubble').textContent(), 'Sunday, Slowly');
  assert.equal(await friend.locator('.controls').isVisible(), false);
  await friend.locator('.bubble').click();
  const songMenu = root.getByRole('dialog', { name: '곡 선택' });
  await songMenu.getByRole('button', { name: '유튜브 뮤직에서 열기', exact: true }).click();
  assert.match(await page.locator('#activity').textContent(), /Soft Landing/);
  await friend.locator('.main-cover').click();
  await page.screenshot({ path: 'artifacts/song-menu.png', fullPage: true });
  await songMenu.getByRole('button', { name: '내 다음 곡으로 추가', exact: true }).click();
  assert.equal(await own.locator('.bubble').textContent(), 'Sunday, Slowly', 'queueing leaves the current song playing');
  assert.match(await page.locator('#activity').textContent(), /내 다음 곡으로 추가/);
  assert.equal(await songMenu.count(), 0);
  await own.getByRole('button', { name: '다음 곡', exact: true }).click();
  assert.equal(await own.locator('.bubble').textContent(), 'Soft Landing');
  await friend.locator('.bubble').focus(); await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  assert.equal(await songMenu.count(), 0);
  assert.equal(await friend.locator('.bubble').evaluate(e => e === e.getRootNode().activeElement), true);
  await page.evaluate(() => { sharflowerPreview.state.controls.connected = false; sharflowerPreview.overlay.setState(sharflowerPreview.state); });
  await friend.locator('.bubble').click();
  assert.equal(await songMenu.getByRole('button', { name: '내 다음 곡으로 추가' }).isDisabled(), true);
  assert.equal(await songMenu.getByRole('button', { name: '유튜브 뮤직에서 열기' }).isEnabled(), true);
  await songMenu.getByRole('button', { name: '곡 메뉴 닫기' }).click();
  await page.evaluate(() => { sharflowerPreview.state.controls.connected = true; sharflowerPreview.overlay.setState(sharflowerPreview.state); });
  await page.getByRole('switch', { name: '서연 오프라인으로 전환' }).check();
  assert.equal(await root.locator('[data-user-id="seoyeon"]').count(), 1);
  await page.getByRole('switch', { name: '오프라인 사용자 숨기기' }).check();
  assert.equal(await root.locator('[data-user-id="seoyeon"]').count(), 0);
  assert.equal(await own.count(), 1);
  await page.getByRole('switch', { name: '서연 오프라인으로 전환' }).uncheck();
  assert.equal(await root.locator('[data-user-id="seoyeon"]').count(), 1, 'online paused users stay visible');
  await page.getByRole('switch', { name: '오프라인 사용자 숨기기' }).uncheck();
  await page.evaluate(() => { document.querySelector('#activity').hidden = true; });
  await page.waitForTimeout(450);
  await page.screenshot({ path: 'artifacts/preview-desktop.png', fullPage: true });
  await page.getByRole('button', { name: '민준의 추천 해제' }).click();
  assert.equal(await friend.locator('.recommended').isVisible(), false);
  assert.equal(await friend.locator('.main-cover').isVisible(), true);
  await page.getByRole('button', { name: '민준의 추천 바꾸기' }).click();
  await friend.locator('.recommended').focus();
  await page.waitForTimeout(450);
  await page.evaluate(() => sharflowerPreview.overlay.setState(sharflowerPreview.state));
  assert.equal(await friend.locator('.recommended').evaluate(e => e === e.getRootNode().activeElement), true, 'state updates preserve keyboard focus');
  await page.getByRole('switch', { name: '다크 배경' }).check();
  await page.waitForTimeout(500); await page.screenshot({ path: 'artifacts/preview-dark.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(450);
  const bounds = await root.boundingBox(); assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 391);
  await page.screenshot({ path: 'artifacts/preview-compact.png', fullPage: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [390, 350, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await rec.hover({position:{x:12,y:22}});
    const record = await rec.boundingBox();
    const list = await root.locator('.friend-list').boundingBox();
    assert.ok(record.x >= Math.max(0, list.x), 'rolled-out record remains inside viewport and scroll area');
    assert.ok(record.x + record.width <= (await friend.locator('.main-cover').boundingBox()).x);
    await page.mouse.move(5, 5);
  }
  assert.deepEqual(errors, []);

  // Exercise the actual settings UI and HTTP service; only Chrome's transport/permission APIs are stubbed.
  const userResponse = await fetch(base + '/v1/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: '지우' }) });
  const user = await userResponse.json(); let settings = { ...DEFAULT_SETTINGS, serverUrl: base };
  let failProfileHistory = true;
  let profileReads = 0;
  let holdAppRead = false, releaseAppRead;
  const ui = await browser.newPage({ viewport: { width: 1200, height: 960 } });
  ui.setDefaultTimeout(10_000);
  await ui.exposeFunction('testChromeRequest', async message => {
    try {
      if (message.type === 'GET_APP') {
        const res = await fetch(base + '/v1/state', { headers: { Authorization: `Bearer ${user.token}` } });
        const value = { ok: true, data: { ...await res.json(), connected: true, settings } };
        if (holdAppRead) { holdAppRead = false; await new Promise(resolve => { releaseAppRead = resolve; }); }
        return value;
      }
      if (message.type === 'API') {
        if (message.path.startsWith('/v1/profiles/')) {
          profileReads++;
          if (failProfileHistory) return { ok: false, error: '잠시 후 다시 시도해 주세요.' };
        }
        const response = await fetch(base + message.path, { method: message.method || 'GET', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, ...(message.body !== undefined ? { body: JSON.stringify(message.body) } : {}) });
        const data = await response.json(); return { ok: response.ok, data, error: data.error };
      }
      if (message.type === 'UPDATE_SETTINGS') { settings = { ...settings, ...message.patch }; return { ok: true }; }
      return { ok: true };
    } catch (error) { return { ok: false, error: error.message }; }
  });
  await ui.addInitScript(() => {
    globalThis.testStateListeners = []; globalThis.appReadResponses = 0;
    globalThis.chrome = { runtime: { sendMessage: async message => {
      const value = await globalThis.testChromeRequest(message);
      if (message.type === 'GET_APP') globalThis.appReadResponses++;
      return value;
    }, onMessage: { addListener(listener) { globalThis.testStateListeners.push(listener); } } },
      permissions: { request: async () => true }, tabs: { create: async () => {} } };
  });
  await ui.route('**/extension/*', async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    if (['settings.html', 'i18n.js', 'settings.css', 'appearance.css', 'profile-autosave.js', 'settings.js', 'shared.js', 'music-protocol.js', 'popup.html'].includes(name)) return route.fulfill({ path: resolve('extension', name) });
    return route.abort();
  });
  await ui.goto(base + '/extension/settings.html');
  await ui.getByLabel('방 이름', { exact: true }).fill('오후의 작업실');
  await ui.getByRole('checkbox', { name: '비밀번호 사용' }).check();
  assert.equal(await ui.getByLabel('방 이름', { exact: true }).inputValue(), '오후의 작업실');
  await ui.getByLabel('방 비밀번호', { exact: true }).fill('our-password');
  await ui.getByRole('button', { name: '방 만들기', exact: true }).click();
  await ui.locator('.room-code').waitFor();
  assert.match(await ui.locator('.pill').textContent(), /비밀번호 있음/);
  await ui.screenshot({ path: 'artifacts/settings-room.png', fullPage: true });
  await ui.locator('.nav').getByRole('button', { name: '곡 추천' }).click();
  await ui.getByText('링크로 추천', { exact: true }).click();
  const kind = ui.locator('.link-recommendation select');
  const notify = async () => {
    const reads = await ui.evaluate(() => {
      testStateListeners.forEach(listener => listener({ type: 'APP_STATE_CHANGED' }));
      return appReadResponses;
    });
    await expect.poll(() => ui.evaluate(() => appReadResponses)).toBeGreaterThan(reads);
  };
  await kind.focus();
  await notify();
  await expect(kind).toBeFocused();
  await kind.selectOption('album');
  await kind.blur();
  await notify();
  await expect(kind).toHaveValue('album');
  await kind.selectOption('track');
  await ui.getByLabel('음악 링크').fill('https://music.youtube.com/watch?v=abcdefghijk');
  await ui.getByLabel('곡·앨범 이름').fill('모두에게 추천하는 곡');
  await ui.getByRole('button', { name: '방 전체에 추천하기', exact: true }).click();
  await ui.getByText('추천 중', { exact: true }).waitFor();
  assert.equal(await ui.getByText('친구 선택', { exact: true }).count(), 0);
  await ui.locator('.nav').getByRole('button', { name: '설정', exact: true }).click();
  await ui.getByRole('checkbox', { name: '오프라인 사용자 숨기기' }).check();
  assert.equal(settings.hideOfflineUsers, true);
  await ui.getByRole('checkbox', { name: '재생하지 않는 사용자 숨기기' }).check();
  assert.equal(settings.hideInactiveUsers, true); assert.equal(settings.hideOfflineUsers, true);
  const limit = ui.getByLabel('최대 표시 친구 수', { exact: true });
  await limit.fill('43'); await limit.press('Enter'); await expect.poll(() => settings.maxVisibleFriends).toBe(43);
  const range = ui.getByRole('slider', { name: '친구 수 조절' });
  await range.focus(); await range.press('ArrowLeft'); await expect.poll(() => settings.maxVisibleFriends).toBe(42);
  await expect(limit).toHaveValue('42');
  await ui.locator('.all-friends').click(); await expect.poll(() => settings.maxVisibleFriends).toBe(0);
  await ui.screenshot({ path: 'artifacts/settings-display.png', fullPage: true });
  await ui.locator('summary').filter({hasText:'Spotify Connect'}).click();
  const client = ui.getByLabel('Spotify Client ID', { exact: true });
  await client.fill('a'.repeat(32));
  await ui.evaluate(() => {
    const send = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = message => message.type === 'SPOTIFY_CONFIGURE'
      ? new Promise(resolve => { window.finishSave = () => resolve({ ok: true }); })
      : send(message);
  });
  const saveClient = ui.getByRole('button', { name: 'Client ID 저장', exact: true });
  await saveClient.click();
  await client.fill('new draft');
  await client.blur();
  await ui.evaluate(() => finishSave());
  await expect(saveClient).toBeEnabled();
  await notify();
  await expect(client).toHaveValue('new draft');
  await ui.locator('.nav').getByRole('button', { name: '곡 추천', exact: true }).click();
  await ui.getByRole('button', { name: '추천 이력 다시 불러오기', exact: true }).waitFor();
  failProfileHistory = false;
  await ui.getByRole('button', { name: '추천 이력 다시 불러오기', exact: true }).click();
  await ui.locator('.history-row').waitFor();
  await expect(ui.getByRole('heading', { name: '내 추천 이력', exact: true })).toBeVisible();
  const readsBeforeProfile = profileReads;
  await ui.locator('.nav').getByRole('button', { name: '프로필', exact: true }).click();
  await expect(ui.getByLabel('이름', { exact: true })).toHaveValue('지우');
  assert.equal(profileReads, readsBeforeProfile, 'own history is shown under recommending music');
  await expect(ui.getByRole('button', { name: '프로필 사진 변경', exact: true })).toBeVisible();
  await expect(ui.locator('.recommendation-history')).toHaveCount(0);
  await ui.clock.install();
  await ui.getByLabel('이름', { exact: true }).fill('입력 중인 이름');
  holdAppRead = true;
  await ui.evaluate(() => testStateListeners.forEach(listener => listener({ type: 'APP_STATE_CHANGED' })));
  await expect.poll(() => Boolean(releaseAppRead)).toBe(true);
  const changed = await fetch(base + '/v1/me', { method: 'PATCH', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: '새로운 서버 이름' }) });
  assert.ok(changed.ok);
  await ui.evaluate(() => testStateListeners.forEach(listener => listener({ type: 'APP_STATE_CHANGED' })));
  const responses = await ui.evaluate(() => appReadResponses);
  releaseAppRead();
  await expect.poll(() => ui.evaluate(() => appReadResponses)).toBeGreaterThan(responses);
  await expect(ui.getByLabel('이름', { exact: true })).toHaveValue('입력 중인 이름');
  await ui.clock.runFor(601);
  await expect.poll(async () => {
    const result = await fetch(base + '/v1/state', { headers: { Authorization: `Bearer ${user.token}` } });
    return (await result.json()).self.displayName;
  }).toBe('입력 중인 이름');
  await expect(ui.locator('.save-status')).toHaveText('저장됨');
});
