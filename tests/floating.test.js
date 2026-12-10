import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';

test('native always-on-top window renders live room state while another tab is active and controls the music source', { timeout: 60_000 }, async t => {
  const executablePath = await findChrome();
  if (!executablePath) { t.skip('Chrome is required for native Document Picture-in-Picture checks.'); return; }
  const app = createApp(); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  let context;
  t.after(async () => { await context?.close(); await app.close(); });
  context = await chromium.launchPersistentContext('', { executablePath, headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--autoplay-policy=no-user-gesture-required'] });
  context.setDefaultTimeout(10_000);
  await context.route('https://music.youtube.com/**', route => route.fulfill({ path: resolve('tests/fixtures/music.html'), contentType: 'text/html' }));
  await context.route('https://lh3.googleusercontent.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#ffe447"/></svg>' }));
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage(); await settings.goto(`chrome-extension://${id}/settings.html`);
  const rpc = async message => {
    const result = await settings.evaluate(message => chrome.runtime.sendMessage(message), message);
    assert.equal(result.ok, true, result.error); return result.data;
  };
  await rpc({ type: 'CONNECT', serverUrl: base, displayName: '나' });
  const room = await rpc({ type: 'API', path: '/v1/rooms', method: 'POST', body: { name: '항상 위 테스트', requestId: crypto.randomUUID() } });
  const api = async (path, token, method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json(); assert.ok(response.ok, result.error); return result;
  };
  const friend = await api('/v1/session', null, 'POST', { displayName: '친구' });
  await api('/v1/rooms/join', friend.token, 'POST', { code: room.room.code });
  const track = { title: '친구의 현재 곡', artist: 'Artist', type: 'track', sourceUrl: 'https://music.youtube.com/watch?v=fixture0003' };
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track });
  const music = await context.newPage(); await music.goto('https://music.youtube.com/watch?v=fixture0001');
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.playback?.track?.title).toBe('첫 번째 곡');
  const second = await rpc({ type: 'API', path: '/v1/rooms', method: 'POST', body: { name: '두 번째 방', requestId: crypto.randomUUID() } });
  await rpc({ type: 'SWITCH_ROOM', roomId: room.room.id });
  await settings.bringToFront();
  await settings.locator('.nav').getByRole('button', { name: '설정', exact: true }).click();
  const ownerOpened = context.waitForEvent('page');
  await settings.getByRole('button', { name: '항상 위 창 설정', exact: true }).click();
  const owner = await ownerOpened; await owner.waitForLoadState('domcontentloaded');
  assert.equal(owner.url(), `chrome-extension://${id}/floating.html`);
  const errors = []; owner.on('pageerror', error => errors.push(error.message));
  await expect(owner.getByRole('button', { name: '항상 위 창 열기', exact: true })).toBeEnabled();
  await owner.getByRole('button', { name: '항상 위 창 열기', exact: true }).click();
  const rows = () => owner.evaluate(() => [...(documentPictureInPicture.window?.document.querySelector('#sharflower-root')?.shadowRoot?.querySelectorAll('.row .bubble') || [])].map(node => node.textContent));
  await expect.poll(rows).toEqual(['친구의 현재 곡', '첫 번째 곡']).catch(async error => {
    const details = await owner.evaluate(() => ({ error: document.querySelector('#error').textContent,
      status: document.querySelector('#window-status').textContent,
      child: documentPictureInPicture.window && { overlay: typeof documentPictureInPicture.window.SharflowerOverlay,
        body: documentPictureInPicture.window.document.body.textContent, scripts: [...documentPictureInPicture.window.document.scripts].map(script => script.src) } }));
    throw new Error(`${error.message}\nFloating diagnostics: ${JSON.stringify(details)}`);
  });
  assert.equal(await owner.evaluate(() => documentPictureInPicture.window.document.querySelectorAll('#sharflower-root').length), 1);
  assert.equal(await owner.evaluate(() => {
    const view = documentPictureInPicture.window, rect = view.document.querySelector('#sharflower-root').getBoundingClientRect();
    return rect.top >= 52 && rect.left >= 0 && rect.right <= view.innerWidth && rect.bottom <= view.innerHeight;
  }), true, 'the compact window keeps both rows below its header and within the viewport');
  const pageCount = context.pages().length;
  await rpc({ type: 'OPEN_FLOATING' });
  assert.equal(context.pages().length, pageCount, 'reuse the existing controller rather than creating another owner');
  assert.equal(await owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelectorAll('.room-dot').length), 2);
  await owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelectorAll('.room-dot')[1].click());
  await expect.poll(rows).toEqual(['첫 번째 곡']);
  assert.equal((await rpc({ type: 'GET_APP' })).room.id, second.room.id);
  await owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelectorAll('.room-dot')[0].click());
  await expect.poll(rows).toEqual(['친구의 현재 곡', '첫 번째 곡']);

  await music.bringToFront();
  const activeUrls = await settings.evaluate(async () => (await chrome.tabs.query({ active: true })).map(tab => tab.url));
  assert.equal(activeUrls.includes(owner.url()), false, 'the owner tab is inactive while the floating window stays open');
  await api('/v1/playback', friend.token, 'POST', { state: 'playing', track: { ...track, title: '백그라운드에서 바뀐 곡' } });
  await expect.poll(rows).toEqual(['백그라운드에서 바뀐 곡', '첫 번째 곡']);
  await rpc({ type: 'UPDATE_SETTINGS', patch: { overlayEnabled: false } });
  await expect.poll(() => owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelector('.stack').hidden)).toBe(false);
  await owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelector('button[data-action="pause"]').click());
  await expect.poll(() => music.evaluate(() => fixture.paused)).toBe(true);
  await expect.poll(() => owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelector('button[data-action="play"]')?.disabled)).toBe(false);
  await owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelector('.minimize').click());
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).settings.overlayMinimized).toBe(true);
  await owner.bringToFront();
  await owner.getByRole('button', { name: '항상 위 창 닫기', exact: true }).click();
  await expect(owner.locator('#window-status')).toHaveText('창이 닫혀 있어요.');
  assert.equal(await owner.evaluate(() => Boolean(documentPictureInPicture.window)), false);
  await owner.getByRole('button', { name: '항상 위 창 열기', exact: true }).click();
  await expect.poll(() => owner.evaluate(() => {
    const doc = documentPictureInPicture.window?.document;
    return doc && !doc.querySelector('#sharflower-root').shadowRoot.querySelector('.minimized-orb').hidden && doc.querySelector('.pip-empty').hidden;
  })).toBe(true);
  await owner.evaluate(() => documentPictureInPicture.window.document.querySelector('#sharflower-root').shadowRoot.querySelector('.minimized-orb').click());
  await expect.poll(rows).toEqual(['백그라운드에서 바뀐 곡', '첫 번째 곡']);
  await owner.goto(`chrome-extension://${id}/settings.html`);
  assert.equal(await owner.evaluate(() => Boolean(documentPictureInPicture.window)), false, 'closing the owning document also closes the floating window');
  assert.deepEqual(errors, []);
});
