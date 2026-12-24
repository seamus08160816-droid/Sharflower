import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { findChrome } from './chrome.js';

const executablePath = await findChrome();
if (!executablePath) throw new Error('아이콘을 다시 만들려면 SHARFLOWER_CHROME에 Chrome 실행 파일 경로를 지정해 주세요.');
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const logo = (await readFile('extension/icons/sharflower-vinyl-black.png')).toString('base64');
  for (const size of [16, 32, 48, 128]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    // Frame the symbol above the wordmark in the original 1254px artwork.
    await page.setContent(`<style>html,body{margin:0;background:transparent}main{width:100vw;height:100vh;border-radius:50%;overflow:hidden;background:#fafbff;position:relative}img{position:absolute;width:125.4%;left:-12.7%;top:-5.1%;clip-path:inset(0 0 24%)}</style><main><img src="data:image/png;base64,${logo}"></main>`);
    await page.screenshot({ path: `extension/icons/icon-${size}.png`, omitBackground: true });
    await page.close();
  }
  console.log('Chrome extension icons: 16, 32, 48, 128px');
} finally { await browser.close(); }
