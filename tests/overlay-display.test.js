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
