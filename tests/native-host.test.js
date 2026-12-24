import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { access, cp, mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, expect } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';
import { attachPopup } from './helpers/popup.js';
const version = JSON.parse(await readFile(new URL('../package.json', import.meta.url))).version;
let root, binary, extraction;
after(async () => { if (extraction) await rm(extraction, { recursive: true, force: true }); });
async function built(t) {
  if (process.platform !== 'darwin') { t.skip('Native Apple Music host requires macOS.'); return false; }
  if (root) return true;
  const archive = resolve(`dist/sharflower-apple-music-${version}-macos.zip`);
  try { await access(archive); } catch { t.skip('Run npm run package:native before native host checks.'); return false; }
  extraction = await mkdtemp(join(tmpdir(), 'sharflower-native-artifact-'));
  const unpack = spawnSync('ditto', ['-x', '-k', archive, extraction], { encoding: 'utf8' }); assert.equal(unpack.status, 0, unpack.stderr);
  root = join(extraction, `sharflower-apple-music-${version}-macos`); binary = join(root, 'Sharflower Music Bridge.app/Contents/MacOS/sharflower-music-host');
  return true;
}
function frame(value) { const data = Buffer.from(JSON.stringify(value)), header = Buffer.alloc(4); header.writeUInt32LE(data.length); return Buffer.concat([header, data]); }
async function runHost(input) {
  const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] }), chunks = [];
  child.stdout.on('data', chunk => chunks.push(chunk)); child.stdin.on('error', () => {});
  const done = new Promise((resolve, reject) => { child.once('exit', code => resolve({ code, data: Buffer.concat(chunks) })); child.once('error', reject); });
  child.stdin.end(input); return done;
}
test('Mac native binary frames status and errors without launching or reading Music; oversized messages are rejected', { timeout: 15_000 }, async t => {
  if (!await built(t)) return;
  const request = Buffer.concat([frame({ id: '1', command: 'status' }), frame({ id: '2', command: 'control', action: 'next', session: -1 }), frame({ id: '3', command: 'eval', script: 'do shell script "touch /tmp/forbidden"' })]);
  const { code, data } = await runHost(request); assert.equal(code, 0);
  const replies = []; let offset = 0;
  while (offset < data.length) { const size = data.readUInt32LE(offset); replies.push(JSON.parse(data.subarray(offset + 4, offset + 4 + size))); offset += 4 + size; }
  assert.equal(replies.length, 3); assert.equal(replies[0].data.protocol, 1); assert.equal(typeof replies[0].data.running, 'boolean');
  assert.equal(replies[1].ok, false); assert.equal(replies[2].ok, false);
  const invalid = Buffer.alloc(4); invalid.writeUInt32LE(65537); assert.equal((await runHost(invalid)).code, 1);
  assert.equal(spawnSync('codesign', ['--verify', '--deep', '--strict', join(root, 'Sharflower Music Bridge.app')]).status, 0);
});
test('Mac installer validates extension IDs and preserves previously registered origins in a disposable directory', { timeout: 15_000 }, async t => {
  if (!await built(t)) return;
  const temporary = await mkdtemp(join(tmpdir(), 'sharflower-native-installer-')); t.after(() => rm(temporary, { recursive: true, force: true }));
  const env = { ...process.env, SHARFLOWER_INSTALL_ROOT: join(temporary, 'My App Support'), SHARFLOWER_CHROME_ROOT: join(temporary, 'Chrome') };
  const script = join(root, 'install.command');
  assert.notEqual(spawnSync('/bin/zsh', [script, 'invalid'], { env }).status, 0);
  for (const id of ['a'.repeat(32), 'b'.repeat(32)]) {
    const result = spawnSync('/bin/zsh', [script, id], { env, encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr);
  }
  const manifest = JSON.parse(await readFile(join(env.SHARFLOWER_CHROME_ROOT, 'NativeMessagingHosts/com.sharflower.apple_music.json')));
  assert.deepEqual(manifest.allowed_origins, [`chrome-extension://${'a'.repeat(32)}/`, `chrome-extension://${'b'.repeat(32)}/`]);
  await access(manifest.path);
  const uninstall = spawnSync('/bin/zsh', [join(root, 'uninstall.command')], { env, encoding: 'utf8' }); assert.equal(uninstall.status, 0, uninstall.stderr);
  await assert.rejects(access(manifest.path));
});
test('Chrome connects to the installed native host; app settings work in options and the actual toolbar popup', { timeout: 45_000 }, async t => {
  if (!await built(t)) return;
  const executablePath = await findChrome(); if (!executablePath) { t.skip('Chrome is required.'); return; }
  const temporary = await mkdtemp(join(tmpdir(), 'sharflower-native-chrome-')), extension = join(temporary, 'extension'), profile = join(temporary, 'profile');
  await cp(resolve('extension'), extension, { recursive: true });
  // Tests grant the optional native permission at install time, avoiding an unattended permission prompt.
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'))); manifest.permissions.push('nativeMessaging'); manifest.optional_permissions = manifest.optional_permissions.filter(p => p !== 'nativeMessaging');
  await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest));
  let context, popup;
  t.after(async () => { await popup?.detach(); await context?.close(); await rm(temporary, { recursive: true, force: true }); });
  context = await chromium.launchPersistentContext(profile, { executablePath, headless: true, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: extension });
  const env = { ...process.env, SHARFLOWER_INSTALL_ROOT: join(temporary, 'installed'), SHARFLOWER_CHROME_ROOT: profile };
  const installed = spawnSync('/bin/zsh', [join(root, 'install.command'), id], { env, encoding: 'utf8' }); assert.equal(installed.status, 0, installed.stderr);
  let page = await context.newPage(); const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`chrome-extension://${id}/settings.html#settings`);
  const response = await page.evaluate(() => chrome.runtime.sendNativeMessage('com.sharflower.apple_music', { id: 'chrome-status', command: 'status' }));
  assert.equal(response.ok, true); assert.equal(response.data.protocol, 1);
  await page.locator('summary').filter({hasText:'Spotify Connect'}).click();
  const clientId = 'c'.repeat(32); await page.getByLabel('Spotify Client ID', { exact: true }).fill(clientId);
  await page.getByRole('button', { name: 'Client ID 저장', exact: true }).click();
  await expect(page.getByLabel('Spotify Client ID', { exact: true })).toHaveValue(clientId);
  await expect(page.getByLabel('Spotify 앱에 등록할 Redirect URI', { exact: true })).toHaveValue(`https://${id}.chromiumapp.org/spotify`);
  await page.getByLabel('내 음악을 가져올 곳').selectOption('apple-music-app');
  await expect.poll(() => page.evaluate(async () => (await chrome.storage.local.get('settings')).settings.preferredSource)).toBe('apple-music-app');
  await cdp.send('Extensions.loadUnpacked', { path: extension });
  if (page.isClosed()) page = await context.newPage();
  await page.goto(`chrome-extension://${id}/settings.html#settings`); await expect(page.getByLabel('Spotify Client ID', { exact: true })).toHaveValue(clientId);
  await mkdir('artifacts', { recursive: true }); await page.screenshot({ path: 'artifacts/app-connections-settings.png', fullPage: true });
  await page.evaluate(() => chrome.action.openPopup());
  const target = (await cdp.send('Target.getTargets')).targetInfos.find(target => target.url === `chrome-extension://${id}/popup.html`);
  popup = await attachPopup(cdp, target.targetId);
  await expect.poll(() => popup.evaluate('Boolean(document.querySelector("[data-tab=settings]"))')).toBe(true);
  await popup.evaluate('document.querySelector("[data-tab=settings]").click()');
  await expect.poll(() => popup.evaluate('document.querySelector(".app-connection[data-provider=spotify] input")?.value')).toBe(clientId);
  assert.equal(await popup.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'new app settings fit the toolbar popup');
  await popup.evaluate('document.querySelector(".app-connection[data-provider=spotify]").closest("details").open=true;document.querySelector(".app-connection[data-provider=spotify]").scrollIntoView({block:"start"})');
  const screenshot = await popup.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile('artifacts/app-connections-popup.png', Buffer.from(screenshot.data, 'base64')); assert.deepEqual(errors, []);
});
