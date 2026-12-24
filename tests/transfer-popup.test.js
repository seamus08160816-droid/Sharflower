import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';
import { attachPopup } from './helpers/popup.js';

test('real toolbar popup confirms ownership transfer in the page without native dialogs', { timeout: 45_000 }, async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome unavailable');
  const external = process.env.SHARFLOWER_TEST_SERVER_URL;
  const app = external ? null : createApp(); if (app) await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = external || `http://127.0.0.1:${app.server.address().port}`;
  let context, popup, ownToken, friend, nativeDialogs = 0;
  t.after(async () => {
    if (external) for (const token of [ownToken, friend?.token].filter(Boolean)) {
      const response = await fetch(base + '/v1/me', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      assert.ok(response.ok, 'Remove the disposable test account'); await response.text();
    }
    await popup?.detach(); await context?.close(); await app?.close();
  });
  context = await chromium.launchPersistentContext('', { executablePath, headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  const cdp = await context.browser().newBrowserCDPSession(), { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage(); await settings.goto(`chrome-extension://${id}/settings.html`);
  const rpc = async message => { const result = await settings.evaluate(m => chrome.runtime.sendMessage(m), message); assert.equal(result.ok, true, result.error); return result.data; };
  const owner = await rpc({ type: 'CONNECT', serverUrl: base, displayName: '기존 방장' });
  const state = await rpc({ type: 'API', path: '/v1/rooms', method: 'POST', body: { name: '팝업 양도 확인', requestId: crypto.randomUUID() } });
  const api = async (path, token, method = 'GET', body) => { const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); const data = await response.json(); assert.ok(response.ok, data.error); return data; };
  ownToken = await settings.evaluate(async base => (await chrome.storage.local.get('credentials')).credentials[base], base);
  friend = await api('/v1/session', null, 'POST', { displayName: '새 방장 후보' });
  await api('/v1/rooms/join', friend.token, 'POST', { code: state.room.code });
  await settings.evaluate(() => chrome.action.openPopup());
  const target = (await cdp.send('Target.getTargets')).targetInfos.find(t => t.url === `chrome-extension://${id}/popup.html`); assert.ok(target);
  popup = await attachPopup(cdp, target.targetId, method => {
    if (method === 'Page.javascriptDialogOpening') { nativeDialogs++; popup.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); }
  });
  await popup.send('Page.enable');
  await expect.poll(() => popup.evaluate('Boolean(document.querySelector(".room-management"))')).toBe(true);
  await popup.evaluate('document.querySelector(".room-management").open = true');
  await expect.poll(() => popup.evaluate(`Boolean(document.querySelector('select[aria-label="새 방장"]'))`)).toBe(true);
  await expect.poll(() => popup.evaluate(`Boolean(document.querySelector('select[aria-label="새 방장"] option[value="${friend.state.self.id}"]'))`), { timeout: 15_000 }).toBe(true);
  await popup.evaluate(`window.ownerPicker = document.querySelector('select[aria-label="새 방장"]'); ownerPicker.focus()`);
  await rpc({ type: 'UPDATE_SETTINGS', patch: { theme: 'dark' } });
  await expect.poll(() => popup.evaluate('document.documentElement.dataset.theme')).toBe('dark');
  assert.ok(await popup.evaluate('ownerPicker.isConnected && document.activeElement === ownerPicker'));
  await popup.evaluate(`window.transferRequests = 0; const nativeMessage = chrome.runtime.sendMessage.bind(chrome.runtime); chrome.runtime.sendMessage = (message, ...args) => { if (message.type === 'API' && message.path === '/v1/rooms/transfer') transferRequests++; return nativeMessage(message, ...args); }; window.confirmCalls = 0; window.confirmResult = null; const nativeConfirm = window.confirm.bind(window); window.confirm = (...args) => { confirmCalls++; confirmResult = nativeConfirm(...args); return confirmResult; };`);
  const choose = () => popup.evaluate(`(() => { const select = document.querySelector('select[aria-label="새 방장"]'); select.value = ${JSON.stringify(friend.state.self.id)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const click = async text => {
    const point = await popup.evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(button => button.textContent === ${JSON.stringify(text)} && !button.hidden && button.getClientRects().length); if (!button || button.disabled) return null; button.scrollIntoView({ block: 'center' }); const r = button.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    assert.ok(point, `Enabled popup button: ${text}`);
    await popup.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await popup.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };
  await click('강퇴');
  assert.ok(await popup.evaluate('document.querySelector(".member-entry .inline-confirmation:not([hidden])").textContent.includes("새 방장 후보")'));
  await click('취소');
  assert.equal((await api('/v1/state', friend.token)).room.id, state.room.id);
  await click('강퇴'); await click('강퇴 확인');
  await expect.poll(async () => (await api('/v1/state', friend.token)).room).toBeNull();
  await expect.poll(() => popup.evaluate('document.querySelectorAll(".kick-member").length')).toBe(0);
  await api('/v1/rooms/join', friend.token, 'POST', { code: state.room.code });
  await expect.poll(() => popup.evaluate('document.querySelectorAll(".kick-member").length'), { timeout: 15000 }).toBe(1);
  await popup.evaluate('document.querySelector(".room-management").open = true');
  await choose(); await click('방장 권한 넘기기');
  const diagnostics = await popup.evaluate('({ confirmCalls, confirmResult, inline: Boolean(document.querySelector("[data-transfer-confirmation]:not([hidden])")) })');
  assert.equal(diagnostics.confirmCalls, 0, `Toolbar diagnostics: ${JSON.stringify(diagnostics)}, nativeDialogs=${nativeDialogs}, transferRequests=${await popup.evaluate('transferRequests')}`);
  await expect.poll(() => popup.evaluate('Boolean(document.querySelector("[data-transfer-confirmation]:not([hidden])"))')).toBe(true);
  assert.equal(await popup.evaluate('transferRequests'), 0, 'opening the inline confirmation does not send a transfer');
  await click('취소'); assert.equal((await api('/v1/state', friend.token)).room.ownerId, owner.self.id);
  await choose(); await click('방장 권한 넘기기');
  await expect.poll(() => popup.evaluate('document.querySelector("[data-transfer-confirmation]")?.textContent || ""')).toContain('새 방장 후보');
  await click('권한 넘기기 확인');
  await expect.poll(async () => (await api('/v1/state', friend.token)).room.ownerId).toBe(friend.state.self.id);
  assert.equal(await popup.evaluate('transferRequests'), 1); assert.equal(nativeDialogs, 0);
  await expect.poll(() => popup.evaluate(`Boolean(document.querySelector('select[aria-label="새 방장"]'))`)).toBe(false);
  assert.equal(await popup.evaluate('document.querySelectorAll(".kick-member").length'), 0);
  const final = await rpc({ type: 'GET_APP' }); assert.equal(final.room.ownerId, friend.state.self.id); assert.equal(final.members.length, 2);
  await api('/v1/rooms/current', friend.token, 'PATCH', { roomId: state.room.id, password: 'new-owner-secret' });
  const denied = await fetch(base + '/v1/rooms/current', { method: 'PATCH', headers: { Authorization: `Bearer ${ownToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ roomId: state.room.id, password: '' }) });
  assert.equal(denied.status, 403); await denied.text();
  await popup.evaluate('navigator.clipboard.writeText = () => new Promise(resolve => { window.finishCopy = resolve; })');
  await click('방 코드 복사');
  await click('방 나가기');
  await expect.poll(() => popup.evaluate('Boolean(document.querySelector(".room-leave .inline-confirmation:not([hidden])"))')).toBe(true);
  await popup.evaluate('finishCopy()');
  await expect.poll(() => popup.evaluate('[...document.querySelectorAll("button")].find(button => button.textContent === "방 코드 복사")?.disabled')).toBe(false);
  await expect.poll(() => popup.evaluate('Boolean(document.querySelector(".room-leave .inline-confirmation:not([hidden])"))')).toBe(true);
  await click('취소'); assert.equal((await api('/v1/state', ownToken)).room.id, state.room.id);
  await click('방 나가기'); await click('방 나가기 확인');
  await expect.poll(async () => (await api('/v1/state', ownToken)).rooms.length).toBe(0);
  assert.equal((await api('/v1/state', friend.token)).room.ownerId, friend.state.self.id);
  assert.equal(nativeDialogs, 0);

});
