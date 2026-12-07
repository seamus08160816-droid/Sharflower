import { readFile } from 'node:fs/promises';
const version = JSON.parse(await readFile('package.json')).version;
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createApp } from '../server/app.js';
import { findChrome } from './chrome.js';

// Capture the actual preview UI with sample data in an isolated browser profile.
const app = createApp();
await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ executablePath: await findChrome(), headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${app.server.address().port}/preview`);
  const root = page.locator('#sharflower-root');
  await expect(root.locator('.own .bubble')).toHaveText('Blue Hour');
  await page.waitForTimeout(450);
  await mkdir('docs/images', { recursive: true });
  await page.screenshot({ path: `docs/images/sharflower-${version}-overlay-preview.png` });
  await root.locator('[data-user-id="minjun"] .avatar').click();
  await expect(root.getByRole('button', { name: '동기화', exact: true })).toBeVisible();
  await expect(root.getByRole('button', { name: '따봉 반응 보내기', exact: true })).toBeVisible();
  await page.waitForTimeout(350);
  const menu = await root.locator('.song-menu').boundingBox();
  const stack = await root.locator('.stack').boundingBox();
  const x = Math.max(0, Math.floor(Math.min(menu.x, stack.x) - 16));
  const y = Math.max(0, Math.floor(Math.min(menu.y, stack.y) - 16));
  const right = Math.min(1440, Math.ceil(Math.max(menu.x + menu.width, stack.x + stack.width) + 16));
  const bottom = Math.min(1000, Math.ceil(Math.max(menu.y + menu.height, stack.y + stack.height) + 16));
  await page.screenshot({ path: `docs/images/sharflower-${version}-overlay-menu.png`, clip: { x, y, width: right - x, height: bottom - y } });
  console.log('Captured overlay preview and reaction/follow menu screenshots in docs/images/.');
} finally {
  await browser?.close();
  await app.close();
}
