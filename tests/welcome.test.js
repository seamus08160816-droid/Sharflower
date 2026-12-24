import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';

test('fresh install opens site access once, with an explicit choice and a route to settings', async t => {
  const executablePath = await findChrome();
  if (!executablePath) return t.skip('Chrome required');
  const context = await chromium.launchPersistentContext('', { executablePath, headless:true, locale:'en',
    ignoreDefaultArgs:['--disable-extensions'], args:['--enable-unsafe-extension-debugging','--lang=en'] });
  t.after(() => context.close());
  const cdp = await context.browser().newBrowserCDPSession();
  const {id} = await cdp.send('Extensions.loadUnpacked',{path:resolve('extension')});
  const base = 'chrome-extension://' + id;
  const welcome = () => context.pages().filter(p => p.url() === base + '/welcome.html');
  await expect.poll(() => welcome().length).toBe(1);
  const page = welcome()[0];
  await expect(page.locator('h1')).toHaveText('Show music on other websites?');
  assert.equal(await page.evaluate(() => chrome.permissions.contains({origins:['https://*/*','http://*/*']})),false);
  await page.evaluate(() => {
    chrome.permissions.request = async ({origins}) => {
      window.requested = { origins, active: navigator.userActivation.isActive };
      return false;
    };
  });
  await page.locator('#allow').click();
  await expect(page.locator('#skip')).toHaveText('Continue');
  assert.deepEqual(await page.evaluate(() => window.requested),{origins:['http://*/*','https://*/*'],active:true});
  await page.locator('#skip').click();
  await expect(page).toHaveURL(base+'/settings.html');
  await page.goto(base+'/welcome.html');
  await page.evaluate(() => { chrome.permissions.request = async () => true; });
  await page.locator('#allow').click();
  await expect(page).toHaveURL(base+'/settings.html');
  assert.equal(welcome().length,0);
});
