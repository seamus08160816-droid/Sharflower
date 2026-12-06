import { access } from 'node:fs/promises';
import { chromium } from '@playwright/test';

export async function findChrome() {
  const candidates = [
    process.env.SHARFLOWER_CHROME,
    chromium.executablePath(),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}/Google/Chrome/Application/chrome.exe`,
    process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`
  ].filter(Boolean);
  for (const file of candidates) {
    try { await access(file); return file; } catch { /* Try the next installed browser. */ }
  }
  return null;
}
