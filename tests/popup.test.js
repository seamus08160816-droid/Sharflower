import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';

// Toolbar popups are real Chrome targets, but are not exposed in Playwright's pages().
async function attachPopup(cdp, targetId) {
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false });
  let sequence = 0;
  const pending = new Map(), events = new Map();
  const receive = event => {
    if (event.sessionId !== sessionId) return;
    const message = JSON.parse(event.message), request = pending.get(message.id);
    if (request) {
      pending.delete(message.id); clearTimeout(request.timer);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
    const listener = events.get(message.method);
    if (listener) { events.delete(message.method); clearTimeout(listener.timer); listener.resolve(message.params); }
  };
  cdp.on('Target.receivedMessageFromTarget', receive);
  const send = async (method, params = {}) => {
    const id = ++sequence;
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Popup command timed out: ${method}`)); }, 10_000);
      pending.set(id, { resolve, reject, timer });
    });
    await cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) });
    return response;
  };
  return {
    send,
    async evaluate(expression) {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result?.value;
    },
    event(method) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { events.delete(method); reject(new Error(`Popup event timed out: ${method}`)); }, 10_000);
        events.set(method, { resolve, timer });
      });
    },
    async detach() {
      cdp.off('Target.receivedMessageFromTarget', receive);
      for (const request of [...pending.values(), ...events.values()]) clearTimeout(request.timer);
      await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
    }
  };
}

test('real toolbar popup retains a pending photo picker across updates and saves photo and name', { timeout: 45_000 }, async t => {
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
  const clickSave = async () => {
    await expect.poll(() => popup.evaluate('Boolean(document.querySelector("form button[type=submit]") && !document.querySelector("form button[type=submit]").disabled)')).toBe(true);
    const button = await popup.evaluate(`(() => {
      const button = document.querySelector('form button[type=submit]');
      button.scrollIntoView({ block: 'center' });
      const rect = button.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2,
        visible: rect.top >= 0 && rect.bottom <= innerHeight && !button.disabled };
    })()`);
    assert.equal(button.visible, true, 'The save button must be reachable inside the popup');
    await popup.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: button.x, y: button.y, button: 'left', clickCount: 1 });
    await popup.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: button.x, y: button.y, button: 'left', clickCount: 1 });
  };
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
  await popup.evaluate('window.pendingPhotoInput.click()');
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
  await clickSave();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.avatarUrl).toMatch(/^data:image\/webp;base64,/);
  assert.equal((await rpc({ type: 'GET_APP' })).self.displayName, initial.self.displayName, 'Photo-only edits save without needing to edit the name');
  await expect.poll(() => popup.evaluate('document.querySelector(".profile-head .face img")?.src || ""')).toMatch(/^data:image\/webp;base64,/);
  await expect.poll(() => popup.evaluate('document.querySelector("form").dataset.dirty || "false"')).toBe('false');
  await popup.evaluate(`const name = document.querySelector('form input:not([type=file])');
    name.value = '팝업에서 저장한 이름'; name.dispatchEvent(new Event('input', { bubbles: true }));`);
  await clickSave();
  await expect.poll(async () => (await rpc({ type: 'GET_APP' })).self.displayName).toBe('팝업에서 저장한 이름');
  await expect.poll(() => popup.evaluate('document.querySelector(".profile-head h2").textContent')).toBe('팝업에서 저장한 이름');
  await mkdir('artifacts', { recursive: true });
  const screenshot = await popup.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile('artifacts/profile-toolbar-popup.png', Buffer.from(screenshot.data, 'base64'));
});
