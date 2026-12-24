import { createApp } from '../server/app.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';

test('toolbar glass panel authorizes only the injected frame, supports dismissal and reopening', async t => {
  const executablePath = await findChrome();
  if (!executablePath) return t.skip('Chrome required');
  const context = await chromium.launchPersistentContext('', { executablePath, headless: true,
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  t.after(() => context.close());
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: resolve('extension') });
  const settings = await context.newPage();
  const base = 'chrome-extension://' + id;
  await settings.goto(base + '/settings.html');
  const server = createApp();
  await new Promise(resolve => server.server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const connected = await settings.evaluate(serverUrl => chrome.runtime.sendMessage({
    type: 'CONNECT', serverUrl, displayName: '테스트'
  }), 'http://127.0.0.1:' + server.server.address().port);
  assert.ok(connected.ok, connected.error);
  await settings.getByLabel('방 이름', {exact:true}).fill('테스트 방');
  await settings.getByRole('button', {name:'방 만들기',exact:true}).click();
  await settings.locator('.room-code').waitFor();
  const page = await context.newPage();
  const url = 'http://127.0.0.1:34567/';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body:
    '<style>body{background:linear-gradient(115deg,#fff,#a3bffa,#ffe1cc);height:100vh}</style>' }));
  await page.goto(url);
  const toggle = () => settings.evaluate(async url => {
    const [tab] = await chrome.tabs.query({url});
    return (await import('./toolbar-panel.js')).togglePanel(tab.id);
  }, url);
  const panel = () => page.frame({ url: base + '/panel.html' });
  await settings.evaluate(async url => {
    const [tab] = await chrome.tabs.query({url});
    await chrome.action.setPopup({tabId:tab.id, popup:'popup.html'});
    await chrome.action.openPopup();
  }, url);
  await expect.poll(() => !!panel()).toBe(true);
  await expect(panel().locator('.panel-close')).toBeVisible();
  const row = panel().locator('.member').first();
  await row.hover();
  const original = await row.elementHandle();
  const capture = async name => {
    if (process.env.PANEL_PREVIEW) await page.screenshot({path:'artifacts/polish-' + name + '.png',clip:{x:860,y:0,width:420,height:630}});
  };
  await settings.evaluate(() => chrome.runtime.sendMessage({type:'UPDATE_SETTINGS',patch:{theme:'dark'}}));
  await expect(panel().locator('html')).toHaveAttribute('data-theme','dark');
  assert.ok(await original.evaluate(node => node.isConnected && node.matches(':hover')));
  const spacing = await row.evaluate(node => {
    const outer = node.getBoundingClientRect();
    return [node.firstChild.getBoundingClientRect().left - outer.left, outer.right - node.lastChild.getBoundingClientRect().right];
  });
  assert.ok(spacing.every(v => v >= 10));
  await capture('members');
  await panel().locator('.add-room summary').click();
  const expanded = panel().locator('.add-room .card').first();
  await expect(expanded).toHaveCSS('backdrop-filter', 'none');
  await expect(expanded).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expanded.evaluate(e => e.scrollIntoView());
  await capture('expanded');
  const checkPickers = async count => {
    const pickers = panel().locator('select');
    await expect(pickers).toHaveCount(count);
    for (const picker of await pickers.all()) {
      await expect(picker).toHaveCSS('appearance','none');
      await expect(picker).toHaveCSS('padding-right','36px');
      await expect(picker).toHaveCSS('background-position', /14px/);
    }
  };
  await checkPickers(1); // New room owner
  await panel().locator('.nav [data-tab=recommend]').click();
  await checkPickers(1); // Track or album
  await panel().locator('.nav [data-tab=settings]').click();
  await checkPickers(3); // Display language, player and shared title language
  const select = panel().locator('.connections select').first();
  await expect(panel().locator('.brand span')).toHaveText('Sharflower');
  await select.evaluate(e => e.scrollIntoView({block:'center'}));
  await capture('select');
  await panel().evaluate(() => document.scrollingElement.scrollTop = document.body.scrollTop = 0);
  await expect(panel().locator('h1')).toHaveText('설정');
  await expect(panel().locator('.brand-mark')).toHaveJSProperty('naturalWidth', 128);
  if (process.env.PANEL_PREVIEW) {
    await page.waitForTimeout(400);
    await page.screenshot({path:'artifacts/panel-preview.png',clip:{x:810,y:0,width:470,height:650}});
  }
  await panel().locator('.panel-close').click();
  await expect.poll(() => !!panel()).toBe(false);
  for (const dismiss of [() => page.mouse.click(15, 25), () => page.keyboard.press('Escape'), toggle]) {
    assert.equal(await toggle(), true);
    await dismiss();
    await expect.poll(() => !!panel()).toBe(false);
  }
  await page.evaluate(base => {
    const f = document.createElement('iframe');
    f.src = base + '/panel.html';
    document.body.append(f);
  }, base);
  await expect.poll(() => !!panel()).toBe(true);
  await panel().waitForLoadState();
  assert.equal(await panel().locator('#app').innerHTML(), '');
  assert.equal(await panel().evaluate(async () => (await chrome.runtime.sendMessage({type:'GET_APP'})).ok), false);
});
