import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';

const overlayScript = await readFile(new URL('../extension/overlay.js', import.meta.url), 'utf8');
async function fixture(t, { apple = false } = {}) {
  const executablePath = await findChrome();
  if (!executablePath) { t.skip('Chromium is required.'); return; }
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1350, height: 900 }, reducedMotion: 'reduce' });
  const html = `<!doctype html><style>body{margin:0;background:#faf7ed}.native-player{position:fixed;bottom:0;left:0;width:100%;height:74px;background:#eee}@media(max-width:1350px){.native-player{height:112px}}</style><body>${apple ? '<div class="native-player"><amp-playback-controls-play><button>native play</button></amp-playback-controls-play></div>' : ''}</body>`;
  if (apple) {
    await page.route('https://music.apple.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.goto('https://music.apple.com/kr/browse');
  } else await page.setContent(html);
  await page.addScriptTag({ content: overlayScript });
  await page.evaluate(() => {
    const track = { title: '테스트 음악', artist: 'Artist', sourceUrl: 'https://music.apple.com/kr/song/123456789', type: 'track' };
    window.testControls = { actions: [], waiting: [], state: { active: true, connected: true, settings: { theme: 'auto' }, room: { id: 'room' },
      self: { id: 'self', displayName: '나', online: true, playback: { track, state: 'playing' } }, members: [],
      controls: { sourceId: 'source', connected: true, play: true, next: true, previous: true } } };
    testControls.overlay = new SharflowerOverlay({ onAction: (type, value) => new Promise((resolve, reject) => {
      testControls.actions.push(value.action); testControls.waiting.push({ resolve, reject });
    }) });
    testControls.overlay.setState(testControls.state);
  });
  return page;
}

test('rapid playback clicks stay enabled, toggle immediately, cap at 16, and recover after failure', async t => {
  const page = await fixture(t); if (!page) return;
  const buttons = page.locator('#sharflower-root .controls button');
  await buttons.nth(1).click({ clickCount: 6 });
  assert.deepEqual(await page.evaluate(() => testControls.actions), ['pause', 'play', 'pause', 'play', 'pause', 'play']);
  await expect(buttons.nth(1)).toHaveAttribute('aria-label', '일시정지');
  await page.evaluate(() => { Object.assign(testControls.state.controls, { play: false, previous: false, next: false }); testControls.overlay.setState(testControls.state); });
  for (const button of await buttons.all()) await expect(button).toBeEnabled();
  await page.evaluate(() => { for (let i = 0; i < 11; i++) testControls.overlay.root.querySelector('[data-action="next"]').click(); });
  assert.equal(await page.evaluate(() => testControls.actions.length), 16);
  await expect(page.locator('#sharflower-root .notice')).toContainText('입력이 많아요');
  await page.evaluate(() => testControls.waiting.forEach(command => command.reject(new Error('테스트 연결 실패'))));
  await expect.poll(() => page.evaluate(() => testControls.overlay.pendingControls.length)).toBe(0);
  await expect(buttons.nth(2)).toBeDisabled();
  await page.evaluate(() => { Object.assign(testControls.state.controls, { play: true, previous: true, next: true }); testControls.overlay.setState(testControls.state); });
  await buttons.nth(2).click();
  assert.equal(await page.evaluate(() => testControls.actions.length), 17);
  await expect(buttons.nth(2)).toBeEnabled();
  await page.evaluate(() => testControls.waiting.at(-1).resolve({ state: 'playing' }));
  await expect(buttons.nth(2)).toHaveAttribute('aria-busy', 'false');
});

test('delayed earlier acknowledgements do not reverse the latest play/pause feedback', async t => {
  const page = await fixture(t); if (!page) return;
  const play = page.locator('#sharflower-root .controls button').nth(1);
  await play.click({ clickCount: 2 });
  await page.evaluate(() => testControls.waiting[1].resolve({ state: 'playing' }));
  await page.evaluate(() => testControls.waiting[0].resolve({ state: 'paused' }));
  await expect.poll(() => page.evaluate(() => testControls.overlay.pendingControls.length)).toBe(0);
  await expect(play).toHaveAttribute('aria-label', '일시정지');
});

test('lost worker replies expire locally without leaving any controls locked', async t => {
  const page = await fixture(t); if (!page) return;
  await page.clock.install();
  const next = page.locator('#sharflower-root [data-action="next"]');
  await next.click();
  await page.clock.runFor(15_001);
  assert.equal(await page.evaluate(() => testControls.overlay.pendingControls.length), 0);
  await expect(next).toBeEnabled(); await expect(next).toHaveAttribute('aria-busy', 'false');
  await next.click(); assert.equal(await page.evaluate(() => testControls.actions.length), 2);
});

test('Apple Music player never overlaps the overlay at 1350px or after responsive and native-bar height changes', async t => {
  const page = await fixture(t, { apple: true }); if (!page) return;
  const root = page.locator('#sharflower-root');
  for (const width of [1600, 1351, 1350, 1349, 1000, 700, 390, 340, 320, 280, 200, 180, 150]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const overlay = await root.boundingBox(), native = await page.locator('.native-player').boundingBox();
      return Math.floor(native.y - overlay.y - overlay.height);
    }).toBeGreaterThanOrEqual(12);
    const rect = await root.boundingBox(); assert.ok(rect.x >= 0 && rect.x + rect.width <= width);
    for (const button of await root.locator('.controls button').all()) {
      const control = await button.boundingBox();
      assert.ok(control.width >= 44 && control.x >= 0 && control.x + control.width <= width, `usable click target at ${width}px`);
    }
  }
  await page.locator('.native-player').evaluate(node => { node.style.height = '180px'; });
  await expect.poll(async () => {
    const overlay = await root.boundingBox(), native = await page.locator('.native-player').boundingBox();
    return Math.floor(native.y - overlay.y - overlay.height);
  }).toBeGreaterThanOrEqual(12);
  await page.locator('.native-player').evaluate(node => { node.hidden = true; });
  await expect.poll(() => root.evaluate(node => node.style.getPropertyValue('--sf-player-clearance'))).toBe('0px');
});

test('title hover and unchanged state reports keep text, icons and row layers stable across frames', async t => {
  const page = await fixture(t); if (!page) return;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const title = page.locator('#sharflower-root .bubble');
  const before = await title.boundingBox(); await title.hover();
  const after = await title.boundingBox(); assert.deepEqual(after, before, 'hover does not move or remount the glass title');
  const frames = await page.evaluate(async () => {
    const root = testControls.overlay.root, title = root.querySelector('.bubble'), text = title.firstChild;
    const svg = root.querySelector('.control svg'), frames = [];
    for (let n = 0; n < 16; n++) {
      testControls.overlay.setState(testControls.state);
      await new Promise(resolve => requestAnimationFrame(resolve));
      frames.push({ textStable: title.firstChild === text, iconStable: root.querySelector('.control svg') === svg,
        opacity: getComputedStyle(title).opacity, animations: root.querySelector('.own').getAnimations().length });
    }
    return frames;
  });
  assert.ok(frames.every(frame => frame.textStable && frame.iconStable && frame.opacity === '1' && frame.animations === 0));
});

test('automatic glass follows dynamic page color while title and controls share the same surface', async t => {
  const page = await fixture(t); if (!page) return;
  const root = page.locator('#sharflower-root');
  for (const [background, theme] of [['#181818', 'dark'], ['#faf7ed', 'light']]) {
    await page.evaluate(color => { document.body.style.background = color; }, background);
    await expect(root).toHaveAttribute('data-theme', theme);
    assert.equal(await root.evaluate(host => {
      const a = getComputedStyle(host.shadowRoot.querySelector('.bubble')), b = getComputedStyle(host.shadowRoot.querySelector('.controls'));
      return a.background === b.background && a.backdropFilter === b.backdropFilter;
    }), true);
  }
});
