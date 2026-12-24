import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { findChrome } from '../scripts/chrome.js';
import { createApp } from '../server/app.js';
import '../extension/i18n.js';
import { relativeTime } from '../extension/shared.js';

test('translations preserve all parameters and use the Chrome locale with English fallback', () => {
  const {resolve, messages, create} = SharflowerI18n;
  assert.equal(resolve('auto','ja-JP'),'ja');
  assert.equal(resolve('auto','ko-KR'),'ko');
  assert.equal(resolve('auto','fr-CA'),'en');
  assert.equal(resolve('ja','en-US'),'ja');
  assert.equal(resolve('test','en'),'en');
  const slots = s => s.match(/\{\d+\}/g)?.sort() || [];
  for (const [key, pair] of Object.entries(messages)) {
    assert.equal(pair.length,2);
    for (const text of pair) {
      assert.ok(text.trim() && !/[가-힣]/.test(text), key);
      assert.deepEqual(slots(text),slots(key),key);
    }
  }
  const ui = create();
  ui.use('en');
  assert.equal(ui.t`${'설정 {2}'}의 추천 ${'Track'} · ${'방장'}`,'설정 {2} recommends · Track · 방장');
  assert.equal(ui.status('방 코드 또는 비밀번호를 확인해 주세요.'),'Check the room code or password.');
  assert.match(relativeTime(1,60001,'en'),/1 min/);
  assert.equal(relativeTime(1,60001,'ja'),'1 分前');
});

for (const lang of ['en','ja']) test('Chrome language, override, saved settings and overlay: ' + lang, {timeout:40000},async t => {
  const executablePath = await findChrome();
  if (!executablePath) return t.skip('Chrome required');
  const server = createApp();
  await new Promise(resolve => server.server.listen(0,'127.0.0.1',resolve));
  const serverUrl = 'http://127.0.0.1:' + server.server.address().port;
  const context = await chromium.launchPersistentContext('',{executablePath,headless:true,locale:lang,
    ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging','--lang='+lang]});
  t.after(async()=>{await context.close();await server.close()});
  const cdp = await context.browser().newBrowserCDPSession();
  const {id}=await cdp.send('Extensions.loadUnpacked',{path:resolve('extension')});
  const base = 'chrome-extension://' + id;
  const page=await context.newPage();
  await page.goto(base+'/settings.html');
  await expect(page.locator('html')).toHaveAttribute('lang',lang);
  await expect(page.locator('h1')).toHaveText(lang==='en'?'Rooms':'ルーム');
  const rpc = async message => {
    const result = await page.evaluate(message => chrome.runtime.sendMessage(message),message);
    assert.ok(result.ok,result.error); return result.data;
  };
  await rpc({type:'CONNECT',serverUrl,displayName:'Alex'});
  await page.locator('input[placeholder]').first().fill('Test Room');
  await page.getByRole('button',{name:lang==='en'?'Create room':'ルームを作成',exact:true}).click();
  await page.locator('.room-code').waitFor({timeout:5000});
  const floating = await context.newPage();
  await floating.goto(base+'/floating.html');
  await expect(floating.locator('html')).toHaveAttribute('lang',lang);
  await expect(floating.locator('h1')).not.toHaveText(/[가-힣]/);
  const web = await context.newPage();
  await web.route('https://music.youtube.com/',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
  await web.goto('https://music.youtube.com/');
  const root = web.locator('#sharflower-root');
  await expect(root).toHaveAttribute('lang',lang);
  await expect(root.locator('.minimize')).toHaveAttribute('title', lang==='en'?'Minimize overlay':'最小化');
  await page.bringToFront();
  await page.setViewportSize({width:400,height:600});
  await page.evaluate(()=>document.body.dataset.popup='');
  for (const tab of ['room','recommend','profile','settings']) {
    await page.locator('[data-tab='+tab+']').click();
    await expect(page.locator('#pane')).toHaveAttribute('data-pane',tab);
    const copy = await page.evaluate(()=>[document.body.innerText,...[...document.querySelectorAll('[title],[placeholder],[aria-label]')].flatMap(el=>[el.title,el.placeholder,el.getAttribute('aria-label')])].join(' '));
    assert.doesNotMatch(copy.replace('한국어',''),/[가-힣]/);
    assert.ok(await page.evaluate(()=>document.body.scrollWidth<=400),tab);
    if(process.env.LANG_PREVIEW) {
      await page.locator('#status').evaluate(node=>node.hidden=true);
      await mkdir('artifacts',{recursive:true});
      await page.screenshot({path:'artifacts/'+lang+'-'+tab+'.png'});
    }
  }
  const picker = page.locator('#ui-language');
  await expect(picker).toHaveValue('auto');
  const other = lang === 'ja'?'en':'ja';
  const clientId = page.locator('[data-provider=spotify] input').first();
  await page.locator('[data-provider=spotify]').evaluate(el=>el.closest('details').open=true);
  await clientId.fill('unfinished');
  await picker.selectOption(other);
  await expect(page.locator('html')).toHaveAttribute('lang',other);
  await expect(clientId).toHaveValue('unfinished');
  await expect(clientId).toBeVisible();
  await expect(root).toHaveAttribute('lang',other);
  await expect(floating.locator('html')).toHaveAttribute('lang',other);
  await page.goto(base+'/settings.html#settings');
  await page.reload();
  await expect(picker).toHaveValue(other);
  await expect(page.locator('select[aria-describedby=song-title-language-help]')).toHaveValue('auto');
  await picker.selectOption('ko');
  await expect(page.locator('h1')).toHaveText('설정');
  await picker.selectOption('auto');
  await expect(page.locator('html')).toHaveAttribute('lang',lang);
  assert.equal((await rpc({type:'GET_APP'})).room.name,'Test Room');
});
