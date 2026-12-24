import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';

test('MV3 worker: Apple and Spotify clients can call native fetch with the worker receiver', async t => {
  const executablePath = await findChrome();
  if (!executablePath) return t.skip('Chrome required');
  const root = await mkdtemp(join(tmpdir(), 'sharflower-fetch-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp('extension', root, { recursive: true });
  // Exercise Chrome's actual Web IDL receiver check, without network access or accounts.
  await writeFile(join(root, 'background.js'), `
    import { AppPlayers } from './app-players.js';
    const apps = new AppPlayers({ chrome });
    self.probe = async () => Promise.all([apps.apple, apps.spotify].map(async client =>
      (await client.fetch('data:text/plain,ok')).text()));
  `);
  const context = await chromium.launchPersistentContext('', { executablePath, headless: true,
    ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  try {
    const cdp = await context.browser().newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: root });
    const ours = worker => worker.url() === `chrome-extension://${id}/background.js`;
    const worker = context.serviceWorkers().find(ours) || await context.waitForEvent('serviceworker', ours);
    assert.deepEqual(await worker.evaluate(() => self.probe()), ['ok', 'ok']);
  } finally { await context.close(); }
});
