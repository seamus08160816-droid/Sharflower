import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { findChrome } from './chrome.js';

// Real unpacked extension, disposable room and local player fixture. No streaming accounts.
const {version} = JSON.parse(await readFile('package.json'));
const app = createApp(), sockets = [];
await new Promise(done => app.server.listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + app.server.address().port;
const output = 'docs/images/sharflower-' + version + '-';
await mkdir('docs/images', { recursive: true });
let context;
try {
  context = await chromium.launchPersistentContext('', {
    executablePath: await findChrome(), headless:true, locale:'ko-KR', deviceScaleFactor: 1,
    viewport:{width:1000,height:760}, ignoreDefaultArgs:['--disable-extensions'],
    args:['--enable-unsafe-extension-debugging','--lang=ko']
  });
  context.setDefaultTimeout(7000);
  const cdp = await context.browser().newBrowserCDPSession();
  const {id} = await cdp.send('Extensions.loadUnpacked',{path:resolve('extension')});
  const ext = 'chrome-extension://' + id;
  await expect.poll(()=>context.pages().some(p=>p.url()===ext+'/welcome.html')).toBe(true);
  const settings=context.pages().find(p=>p.url()===ext+'/welcome.html');
  await settings.locator('#allow').waitFor();
  await settings.screenshot({path:output+'welcome.png',clip:{x:230,y:120,width:540,height:520}});
  await settings.locator('#skip').click();
  await settings.waitForURL(ext+'/settings.html');
  await settings.getByLabel('내 이름',{exact:true}).fill('하늘');
  await settings.locator('main').screenshot({path:output+'connect.png'});
  const rpc=async message=>{
    const result=await settings.evaluate(m=>chrome.runtime.sendMessage(m),message);
    if(!result.ok) throw Error(result.error);
    return result.data;
  };
  const post=async (path,token,body)=>{
    const r=await fetch(base+'/v1/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
    if(!r.ok) throw Error(await r.text());
    return r.json();
  };
  await rpc({type:'CONNECT',serverUrl:base,displayName:'하늘'});
  await rpc({type:'UPDATE_SETTINGS',patch:{songTitleLanguage:'auto',sharePlayback:true}});
  await settings.getByLabel('방 이름',{exact:true}).fill('오후의 작업실');
  await settings.locator('main').screenshot({path:output+'create.png'});
  await settings.getByRole('button',{name:'방 만들기',exact:true}).click();
  const code=await settings.locator('.room-code').innerText();
  const {room}=await rpc({type:'GET_APP'});
  const songs=[['Blue Hour','Waves'],['Late Summer','해온'],['Moon Garden','Mira'],['산책','서우']];
  const cover=i=>'https://i.ytimg.com/vi/fixture000'+i+'/hqdefault.jpg';
  const track=i=>({title:songs[i][0],artist:songs[i][1],sourceUrl:'https://music.youtube.com/watch?v=fixture000'+i,coverUrl:cover(i)});
  for(const [i,name] of [[1,'민준'],[2,'서연']]){
    const {token}=await post('session',null,{displayName:name});
    const ws=new WebSocket(base.replace('http:','ws:')+'/realtime');sockets.push(ws);
    await new Promise(done=>ws.once('open',done));ws.send(JSON.stringify({type:'auth',token}));
    await post('rooms/join',token,{code});
    await post('playback',token,{state:'playing',track:track(i)});
    if(i===1) await post('recommendations',token,{roomId:room.id,requestId:crypto.randomUUID(),item:track(3)});
  }
  const page=await context.newPage();
  await page.route('https://i.ytimg.com/**',route=>{
    const n=Number(route.request().url().match(/fixture000(\d)/)[1]);
    const [sky,land,sun]=[['#536ebe','#162453','#f0efff'],['#ffae71','#724552','#fff1aa'],['#5b4674','#24203d','#e9ceff'],['#9ce0cc','#236666','#ffdabe']][n];
    return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${sky}"/><circle cx="${32+n*10}" cy="42" r="24" fill="${sun}"/><path fill="${land}" d="M0 50Q32 85 68 55T110 55V100H0Z"/><path fill="none" stroke="${sun}" d="M24 75h47M33 80h28M41 85h12"/></svg>`});
  });
  const url='https://music.youtube.com/watch?v=fixture0000';
  await page.route(url,r=>r.fulfill({contentType:'text/html',body:`<!doctype html><style>body{background:radial-gradient(ellipse at 75% 60%,#637eb6,transparent 60%),linear-gradient(130deg,#20283f,#9e819d);height:100vh;margin:0;overflow:hidden}ytmusic-player-bar{position:fixed;bottom:0;height:70px;width:100%;background:#222}video{display:none}</style><div id="movie_player"><video></video></div><ytmusic-player-bar><img class="image" src="${cover(0)}"><span class="title">Blue Hour</span><span class="byline">Waves</span><button id="play-pause-button"></button><button class="previous-button"></button><button class="next-button"></button></ytmusic-player-bar><script>Object.assign(document.querySelector('#movie_player'),{getVideoData:()=>({video_id:'fixture0000',title:'Blue Hour',author:'Waves'}),loadVideoById(){},playVideo(){},pauseVideo(){}});const v=document.querySelector('video'),c=document.createElement('canvas');v.muted=true;v.srcObject=c.captureStream(1);v.play();c.getContext('2d').fillRect(0,0,1,1);</script>`}));
  await page.goto(url);
  const root=page.locator('#sharflower-root');
  await expect(root.locator('.own .bubble')).toHaveText('Blue Hour');
  await expect(root.locator('.friend-list .row')).toHaveCount(2);
  const capture=async(name,clip)=>{await page.waitForTimeout(600);await page.screenshot({path:output+name+'.png',clip});};
  const friend=root.locator('.friend-list .row').filter({hasText:'Late Summer'});
  await friend.locator('.recommended').hover({position:{x:6,y:20}});
  await capture('overlay',{x:576,y:310,width:424,height:380});
  await friend.locator('.avatar').click();
  await page.mouse.move(30,30);
  await capture('reactions',{x:576,y:90,width:424,height:600});
  await page.keyboard.press('Escape');
  await friend.locator('.bubble').click();
  await page.mouse.move(30,30);
  await capture('queue',{x:500,y:185,width:500,height:505});
  await page.keyboard.press('Escape');
  await root.locator('.own .bubble').click();
  await page.mouse.move(30,30);
  await capture('recommend',{x:500,y:295,width:500,height:395});
  await page.keyboard.press('Escape');
  await root.locator('.minimize').click();
  await page.setViewportSize({width:1000,height:900});
  await settings.evaluate(async url=>{
    const [tab]=await chrome.tabs.query({url});
    await (await import('./toolbar-panel.js')).togglePanel(tab.id);
  },url);
  await expect.poll(()=>!!page.frame({url:ext+'/panel.html'})).toBe(true);
  const frame=page.frame({url:ext+'/panel.html'});
  const shot=name=>capture(name,{x:565,y:0,width:435,height:628});
  await frame.locator('.kick-member').first().waitFor();
  await shot('room');
  await frame.locator('[data-tab=settings]').click();
  await shot('settings');
  const center=locator=>locator.evaluate(node=>node.scrollIntoView({block:'center'}));
  await center(frame.locator('.connections'));
  await page.waitForTimeout(450);
  const box=await frame.locator('.connections').boundingBox();
  await capture('players',{x:570,y:Math.floor(box.y)-9,width:430,height:Math.ceil(box.height)+18});
  for(const key of ['spotify','apple-music','atelier']){
    const provider=frame.locator('[data-provider="'+key+'"]');
    const summary=provider.locator('..').locator('summary');
    await summary.click();
    await center(provider.locator('..'));
    await page.waitForTimeout(450);
    const area=await provider.locator('..').boundingBox();
    await capture(key,{x:586,y:Math.max(12,Math.floor(area.y)-4),width:404,height:Math.ceil(area.height)+8});
    await summary.click();
  }
  console.log('Captured Chrome extension '+version);
} finally {
  sockets.forEach(ws=>ws.terminate());
  await context?.close(); await app.close();
}
