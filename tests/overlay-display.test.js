import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';

test('all friends remain accessible, display limits and both filters compose, and the glass orb restores live state', async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome required');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1350, height: 700 }, reducedMotion: 'reduce' });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<style>body{background:#f6f2e3}</style>');
  await page.addScriptTag({ path: resolve('extension/i18n.js') });
  await page.addScriptTag({ path: resolve('extension/overlay.js') });
  await page.evaluate(() => {
    const track = { title: '현재 곡', type: 'track', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' };
    window.displayState = { active: true, connected: true, room: { id: 'room' }, settings: {},
      self: { id: 'self', displayName: '나', online: true, playback: { state: 'playing', track } },
      controls: { connected: true, play: true, next: true, previous: true },
      members: Array.from({ length: 12 }, (_, index) => ({ id: `friend-${index}`, displayName: `친구 ${index}`, joinedAt: index, online: index !== 3,
        playback: { state: index === 2 ? 'paused' : 'playing', track: { ...track, title: `친구 곡 ${index}` } },
        recommendation: { id: `rec-${index}`, item: { ...track, title: `추천 ${index}`, sourceUrl: 'https://music.youtube.com/watch?v=fixture0002' } } })) };
    window.displayActions = [];
    window.displayOverlay = new SharflowerOverlay({ onAction: async (type, payload) => { displayActions.push({ type, payload }); } });
    displayOverlay.setState(displayState);
  });
  const root = page.locator('#sharflower-root'), friends = root.locator('.friend-list .row'), orb = root.locator('.minimized-orb');
  await expect(friends).toHaveCount(12); await expect(root.locator('.more')).toHaveCount(0);
  assert.equal(await root.locator('.friend-list').evaluate(node => node.scrollHeight > node.clientHeight), true);
  const own = root.locator('[data-user-id=self]'), friend = root.locator('[data-user-id=friend-0]');
  await friend.locator('.recommended').scrollIntoViewIfNeeded();
  const cover = await friend.locator('.main-cover').boundingBox(), rec = await friend.locator('.recommended').boundingBox();
  assert.ok(rec.x < cover.x && rec.y < cover.y);
  await friend.locator('.recommended').click({ position: { x: 8, y: 15 } });
  await expect(root.locator('.song-menu-head strong')).toHaveText('추천 0'); await page.keyboard.press('Escape');
  await page.evaluate(() => { displayState.members[0].playback = null; displayOverlay.setState(displayState); });
  await expect(friend.locator('.recommended')).toBeVisible();
  await friend.locator('.recommended').click({ position: { x: 8, y: 15 } });
  await expect(root.locator('.song-menu-head strong')).toHaveText('추천 0'); await page.keyboard.press('Escape');
  await root.getByRole('button', { name: '오버레이 최소화', exact: true }).click();
  await expect(root.locator('.stack')).toBeHidden(); await expect(orb).toBeVisible(); await expect(orb).toHaveText('별');
  assert.equal(await orb.evaluate(node => getComputedStyle(node).borderRadius), '50%');
  assert.match(await orb.evaluate(node => getComputedStyle(node).backdropFilter), /blur/);
  await mkdir('artifacts', { recursive: true }); await page.screenshot({ path: 'artifacts/minimized-orb.png' });
  await page.evaluate(() => {
    displayState = { ...displayState, settings: { ...displayOverlay.state.settings, maxVisibleFriends: 3, hideOfflineUsers: true, hideInactiveUsers: true } };
    displayState.members[1].playback.track.title = '최소화 중에 바뀐 곡'; displayOverlay.setState(displayState);
  });
  await orb.click();
  await expect(orb).toBeHidden(); await expect(friends).toHaveCount(3); await expect(root.locator('.more')).toHaveText('+6');
  await expect(root.locator('[data-user-id=friend-1] .bubble')).toHaveText('최소화 중에 바뀐 곡');
  await expect(root.locator('[data-user-id=friend-2]')).toHaveCount(0); await expect(root.locator('[data-user-id=friend-3]')).toHaveCount(0);
  await expect(own.getByRole('button', { name: '다음 곡', exact: true })).toBeVisible();
  await page.evaluate(() => { displayState.settings = { hideOfflineUsers: true, maxVisibleFriends: 0 }; displayOverlay.setState(displayState); });
  await expect(friends).toHaveCount(11); await expect(root.locator('[data-user-id=friend-2]')).toHaveCount(1); await expect(root.locator('.more')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 700 });
  const bounds = await root.boundingBox(); assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y >= 0);
  await page.screenshot({ path: 'artifacts/all-friends.png' });
  assert.deepEqual(await page.evaluate(() => displayActions.filter(action => action.type === 'minimize').map(action => action.payload.minimized)), [true, false]);
  assert.deepEqual(errors, []);
});

test('Apple app cover focuses Music and title opens recommendation even before link resolution', async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome required');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ path: resolve('extension/i18n.js') });
  await page.addScriptTag({ path: resolve('extension/overlay.js') });
  await page.evaluate(() => {
    const coverUrl = document.createElement('canvas').toDataURL('image/jpeg');
    window.calls = [];
    window.overlay = new SharflowerOverlay({ onAction: async (type, payload) => calls.push({ type, payload }) });
    window.state = { active: true, connected: true, room: { id: 'room' }, members: [], settings: {}, controls: { connected: true },
      self: { id: 'self', displayName: '나', online: true, playback: { state: 'paused', localTitle: 'Song', track: null,
        appleDisplay: { title: 'Song', id: 'local', coverUrl, choices: [] } } } };
    overlay.setState(state);
  });
  const root = page.locator('#sharflower-root');
  await expect(root.locator('.main-cover img')).toBeVisible();
  await root.locator('.main-cover').click();
  assert.equal(await page.evaluate(() => calls[0].type), 'focus-source');
  await root.locator('.bubble').click();
  const input = root.getByLabel('Apple Music 곡 링크');
  await input.fill('https://music.apple.com/kr/song/123');
  await page.evaluate(() => overlay.setState(structuredClone(state)));
  await expect(input).toHaveValue('https://music.apple.com/kr/song/123');
  await root.locator('.recommend-current').click();
  assert.deepEqual(await page.evaluate(() => calls[1]), { type: 'recommend-current', payload: { appleId: 'local', roomId: 'room', sourceUrl: 'https://music.apple.com/kr/song/123' } });
  await page.evaluate(() => { state.self.playback.track = { title: 'Song', sourceUrl: 'https://music.apple.com/kr/song/124' }; overlay.setState(state); });
  await root.locator('.bubble').click(); await expect(input).toHaveCount(0);
  await root.locator('.recommend-current').click();
  assert.equal(await page.evaluate(() => calls[2].payload.sourceUrl), 'https://music.apple.com/kr/song/124');
});

test('overlay keeps the last visible state across failed and late worker reads', async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome required');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion:'reduce' });
  await page.evaluate(() => {
    window.reads = 0;
    window.snapshot = { active:true, connected:true, settings:{}, members:[],
      self:{ id:'self',displayName:'나',online:true,playback:{ state:'playing',track:{
        title:'첫 곡', sourceUrl:'https://music.youtube.com/watch?v=fixture0001' } } } };
    window.chrome = { runtime:{ id:'test', onMessage:{addListener(fn) { window.pushStateToOverlay = fn; }},
      async sendMessage() {
        if (++window.reads === 2) throw Error('worker restarting');
        if (window.reads === 3) return new Promise(resolve => { window.finish = resolve; });
        return {ok:true,data:snapshot};
      } } };
  });
  await page.addScriptTag({path:resolve('extension/i18n.js')});
  await page.addScriptTag({path:resolve('extension/overlay.js')});
  const title = page.locator('#sharflower-root .bubble');
  await expect(title).toBeVisible();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => !!window.finish);
  await expect(title).toBeVisible();
  await page.evaluate(() => {
    snapshot.self.playback.track.title = '새 곡';
    pushStateToOverlay({type:'OVERLAY_STATE',data:snapshot});
    finish({ok:true,data:{...snapshot,active:false}});
  });
  await expect(title).toBeVisible();
  await expect(title).toHaveText('새 곡');
});

test('Apple Music recommendation picker reserves space for the arrow beside long titles', async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome required');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 460 }, reducedMotion: 'reduce' });
  await page.addScriptTag({ path: resolve('extension/i18n.js') });
  await page.addScriptTag({ path: resolve('extension/overlay.js') });
  await page.evaluate(() => {
    const appleDisplay = { id: 'local', title: '走れSAKAMOTO', artist: 'VAUNDY', choices: [
      { title: 'RUN SAKAMOTO RUN', artist: 'VAUNDY', album: 'SAKAMOTO DAYS', sourceUrl: 'https://music.apple.com/jp/song/123' }
    ] };
    new SharflowerOverlay({ onAction: async () => {} }).setState({
      active: true, connected: true, settings: {}, room: { id: 'room' }, members: [],
      self: { id: 'self', displayName: '나', online: true, playback: { state: 'playing', appleDisplay } }
    });
  });
  await page.locator('.own .bubble').click({ timeout: 3000 });
  const picker = page.locator('select.apple-link');
  await picker.focus({ timeout: 3000 });
  await expect(picker).toHaveCSS('appearance', 'none');
  await expect(picker).toHaveCSS('background-position', /14px/);
  await expect(picker).toHaveCSS('padding-right', '36px');
  await expect(picker).toHaveCSS('text-overflow', 'ellipsis');
  await expect(page.locator('input.apple-link')).toHaveCSS('background-image', 'none');
  if (process.env.PANEL_PREVIEW) await page.locator('.song-menu').screenshot({ path: 'artifacts/recommend-picker.png' });
});

test('unrelated page mutations stay idle and invalidated extension contexts release the overlay and music reader', async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome required');
  const browser = await chromium.launch({ executablePath, headless: true }); t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setContent('<ytmusic-player-bar></ytmusic-player-bar><main></main>');
  await page.evaluate(() => {
    window.ticks = new Map();
    window.setInterval = (fn, ms) => { ticks.set(ms, fn); return ms; };
    window.clearInterval = id => ticks.delete(id);
    window.localeReads = 0;
    window.chrome = { i18n: { getUILanguage() {
      if (++localeReads > 1) throw Error('Extension context invalidated.');
      return 'ko';
    } }, runtime: { id:'test', onMessage:{addListener(){}}, async sendMessage() {
      return {ok:true,data:{active:true,settings:{},members:[],self:{ id:'self',displayName:'Me',
        playback:{state:'playing',track:{title:'Test',sourceUrl:'https://music.youtube.com/watch?v=fixture0001'}} }}};
    } } };
  });
  for (const file of ['source-controls', 'music-source', 'i18n', 'overlay']) await page.addScriptTag({path:resolve('extension/'+file+'.js')});
  const root = page.locator('#sharflower-root');
  await expect(root.locator('.bubble')).toBeVisible();
  assert.equal(await root.locator('.bubble').evaluate(node => getComputedStyle(node, '::before').animationName), 'none');
  await page.evaluate(() => {
    window.layouts = 0;
    SharflowerOverlay.prototype.scheduleLayout = () => layouts++;
    document.querySelector('main').style.color = 'blue';
    document.querySelector('main').textContent = 'updated';
  });
  assert.equal(await page.evaluate(() => layouts), 0);
  await page.evaluate(() => {
    chrome.runtime.id = undefined;
    ticks.get(5000)();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(root).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => [localeReads,ticks.size]), [1,0]);
  assert.deepEqual(errors, []);
});
