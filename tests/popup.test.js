import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';

import { attachPopup } from './helpers/popup.js';

test('real toolbar popup edits the avatar directly and auto-saves photo and name across realtime updates', { timeout: 45_000 }, async t => {
  const executablePath = await findChrome();
  if (!executablePath) { t.skip('Chrome is required for toolbar popup verification.'); return; }
  const app = createApp(); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  let context, popup;
  t.after(async () => { await popup?.detach(); await context?.close(); await app.close(); });
  context = await chromium.launchPersistentContext('', { executablePath, headless: true,
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${id}/settings.html`);
  const rpc = async message => {
    const response = await settings.evaluate(message => chrome.runtime.sendMessage(message), message);
    assert.equal(response.ok, true, response.error); return response.data;
  };
  const initial = await rpc({ type: 'CONNECT', serverUrl: `http://127.0.0.1:${app.server.address().port}`, displayName: '팝업 프로필' });
  await settings.evaluate(() => chrome.action.openPopup());
  const target = (await cdp.send('Target.getTargets')).targetInfos.find(target => target.url === `chrome-extension://${id}/popup.html`);
  assert.ok(target, 'Use the actual toolbar popup, not popup.html inside a normal tab');
  popup = await attachPopup(cdp, target.targetId);
  await expect.poll(() => popup.evaluate('Boolean(document.querySelector("[data-tab=profile]"))')).toBe(true);
  await popup.evaluate('document.querySelector("[data-tab=profile]").click()');
  await expect.poll(() => popup.evaluate('Boolean(document.querySelector("input[type=file]"))')).toBe(true);
  await popup.evaluate(`window.popupStateReads = 0;
    const nativeSendMessage = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = async (...args) => {
      const response = await nativeSendMessage(...args);
      if (args[0]?.type === 'GET_APP') window.popupStateReads++;
      return response;
    };
    window.pendingPhotoInput = document.querySelector('input[type=file]');`);
  const beforeRead = await popup.evaluate('window.popupStateReads');
  await rpc({ type: 'UPDATE_SETTINGS', patch: { theme: 'dark' } });
  await expect.poll(() => popup.evaluate('window.popupStateReads')).toBeGreaterThan(beforeRead);
  assert.equal(await popup.evaluate('document.contains(window.pendingPhotoInput)'), true, 'Keep the profile form stable even before the picker is clicked');
  await popup.send('Page.enable');
  await popup.send('Page.setInterceptFileChooserDialog', { enabled: true });
  const chooserOpened = popup.event('Page.fileChooserOpened');
  await popup.evaluate('document.querySelector(".avatar-editor").click()');
  const chooser = await chooserOpened;
  // Reproduce updates while the user is still choosing a photo, before any input event.
  for (const hidden of [true, false]) {
    const reads = await popup.evaluate('window.popupStateReads');
    await rpc({ type: 'UPDATE_SETTINGS', patch: { hideOfflineUsers: hidden } });
    await expect.poll(() => popup.evaluate('window.popupStateReads')).toBeGreaterThan(reads);
    assert.equal(await popup.evaluate('document.contains(window.pendingPhotoInput)'), true, 'A realtime update must not detach the active file picker');
  }
  await popup.send('DOM.setFileInputFiles', { files: [resolve('extension/icons/icon-128.png')], backendNodeId: chooser.backendNodeId });
  assert.equal(await popup.evaluate('document.querySelector("input[type=file]").files.length'), 1);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.avatarUrl).toMatch(/^data:image\/webp;base64,/);
  assert.equal((await rpc({ type: 'GET_APP' })).self.displayName, initial.self.displayName, 'Photo-only edits save without needing to edit the name');
  await expect.poll(() => popup.evaluate('document.querySelector(".profile-head .face img")?.src || ""')).toMatch(/^data:image\/webp;base64,/);
  await expect.poll(() => popup.evaluate('document.querySelector("form").dataset.dirty || "false"')).toBe('false');
  await popup.evaluate(`const name = document.querySelector('form input:not([type=file])');
    name.value = '팝업에서 저장한 이름'; name.dispatchEvent(new Event('input', { bubbles: true }));`);
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.displayName).toBe('팝업에서 저장한 이름');
  await expect.poll(() => popup.evaluate('document.querySelector(".profile-head h2").textContent')).toBe('팝업에서 저장한 이름');
  await mkdir('artifacts', { recursive: true });
  const screenshot = await popup.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile('artifacts/profile-toolbar-popup.png', Buffer.from(screenshot.data, 'base64'));
});

test('settings preserve pickers, focus before typing, and other drafts across background and save notifications', { timeout: 45_000 }, async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome required');
  const context = await chromium.launchPersistentContext('', { executablePath, headless: true,
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  let popup;
  t.after(async () => { await popup?.detach(); await context.close(); });
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${id}/settings.html#settings`);
  const source = settings.getByLabel('내 음악을 가져올 곳', { exact: true });
  await source.focus();
  const original = await source.elementHandle();
  // Headless macOS dismisses OS popups immediately even on an empty page.
  // Use Chrome's own select picker to exercise a sustained open state.
  const supportsPicker = await source.evaluate(node => {
    if (!node.showPicker || !CSS.supports('appearance: base-select')) return false;
    document.styleSheets[0].insertRule('select, select::picker(select) { appearance: base-select }', document.styleSheets[0].cssRules.length);
    node.showPicker();
    return true;
  });
  if (supportsPicker) assert.ok(await original.evaluate(node => node.matches(':open')));
  const change = async patch => {
    const result = await settings.evaluate(patch => chrome.runtime.sendMessage({ type: 'UPDATE_SETTINGS', patch }), patch);
    assert.ok(result.ok, result.error);
  };
  await change({ theme: 'dark', maxVisibleFriends: 4 });
  await expect(settings.locator('html')).toHaveAttribute('data-theme', 'dark');
  assert.ok(await original.evaluate(node => node.isConnected && node.contains(document.activeElement)), 'open player picker must stay attached');
  if (supportsPicker) {
    assert.ok(await original.evaluate(node => node.matches(':open')), 'Chrome dropdown stays open during refresh');
    await settings.keyboard.press('Escape');
  }
  await expect(settings.getByLabel('최대 표시 친구 수')).toHaveValue('4');
  await settings.evaluate(() => chrome.action.openPopup());
  const target = (await cdp.send('Target.getTargets')).targetInfos.find(info => info.url === `chrome-extension://${id}/popup.html`);
  popup = await attachPopup(cdp, target.targetId);
  await expect.poll(() => popup.evaluate('!!document.querySelector("[data-tab=settings]")')).toBe(true);
  await popup.evaluate('document.querySelector("[data-tab=settings]").click()');
  await expect.poll(() => popup.evaluate('document.querySelectorAll("select").length')).toBe(3);
  await popup.evaluate(`document.querySelector('[data-provider=spotify]').closest('details').open=true;
    window.inputs = [document.querySelector('.count-number'), ...document.querySelectorAll('select'), document.querySelector('[data-provider=spotify] input')]`);
  for (let i = 0; i < 5; i++) {
    await popup.evaluate(`inputs[${i}].focus()`);
    const theme = i % 2 ? 'dark' : 'light';
    await change({ theme });
    await expect.poll(() => popup.evaluate('document.documentElement.dataset.theme')).toBe(theme);
    assert.ok(await popup.evaluate(`inputs[${i}].isConnected && document.activeElement === inputs[${i}]`));
  }
  await popup.evaluate(`inputs[4].value = 'abc'; inputs[4].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[0].value = '7'; inputs[0].dispatchEvent(new Event('change', { bubbles: true }))`);
  await expect.poll(() => popup.evaluate('inputs[0].disabled')).toBe(false);
  assert.ok(await popup.evaluate("inputs[4].isConnected && inputs[4].value === 'abc'"));
  await expect(settings.getByLabel('최대 표시 친구 수')).toHaveValue('7');
});
