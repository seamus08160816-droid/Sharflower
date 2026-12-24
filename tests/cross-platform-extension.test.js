import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { findChrome } from '../scripts/chrome.js';

const platforms = ['youtube-music', 'spotify', 'apple-music'];
const ids = platform => platform === 'youtube-music' ? ['fixture0001','fixture0002','fixture0003','fixture0004','fixture0005'] : platform === 'spotify' ? [10,11,12,13,14].map(n => String(n).padStart(22,'0')) : ['1000','1001','1002','1003','1004'];
const link = (platform, id) => platform === 'youtube-music' ? `https://music.youtube.com/watch?v=${id}` : platform === 'spotify' ? `https://open.spotify.com/track/${id}` : `https://music.apple.com/kr/song/${id}`;
function configureYoutube(tracks) {
  fixture.tracks.splice(0, fixture.tracks.length, ...tracks); fixture.searches = 0; update();
  const manager = document.querySelector('ytmusic-app').networkManager, original = manager.fetch.bind(manager);
  manager.fetch = async (path, body) => {
    if (path !== '/search') return original(path, body);
    fixture.searches++;
    const contents = fixture.tracks.filter((track, index) => index && body.query.includes(track.title)).map(track => ({ musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: track.id },
      navigationEndpoint: { watchEndpoint: { videoId: track.id } },
      overlay: { musicItemThumbnailOverlayRenderer: { content: { musicPlayButtonRenderer: { playNavigationEndpoint: {
        watchEndpoint: { videoId: track.id, watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' } } }
      } } } } },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: track.title }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Artist', navigationEndpoint: { browseEndpoint: { browseId: 'UCfixture' } } }] } } }
      ], fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: '0:30' }] } } }]
    } }));
    return { contents: { musicShelfRenderer: { contents } } };
  };
}
function fixture(platform) {
  const tracks = ids(platform).map((id, index) => ({ id, title: ['Local current','Cross song 1','Cross song 2','Choice song','Choice song'][index], artist: 'Artist' }));
  const common = `window.fixture={tracks:${JSON.stringify(tracks)},index:0,paused:false,position:0,searches:0};
    const matches=query=>fixture.tracks.filter((track,index)=>index&&query.includes(track.title));`;
  if (platform === 'apple-music') return `<!doctype html><div class=lcd><a href="/kr/song/1000">Local current</a></div><amp-playback-controls-play><button class=playback-play__pause>Pause</button></amp-playback-controls-play><button data-testid=previous-track>Previous</button><button data-testid=next-track>Next</button><script>${common}
    const player={isAuthorized:true,get isPlaying(){return !fixture.paused},get nowPlayingItem(){const t=fixture.tracks[fixture.index];return {id:t.id,attributes:{name:t.title,artistName:t.artist,playParams:{id:t.id}}}},get currentPlaybackTime(){return fixture.position},currentPlaybackDuration:30,
    async setQueue({song}){fixture.index=fixture.tracks.findIndex(track=>track.id===song);fixture.position=0},async play(){fixture.paused=false},async pause(){fixture.paused=true},async seekToTime(value){fixture.position=value},
    api:{async music(path,{term}){fixture.searches++;return {data:{results:{songs:{data:matches(term).map(track=>({id:track.id,attributes:{name:track.title,artistName:track.artist,albumName:'Album',durationInMillis:30000}}))}}}}}}};window.MusicKit={getInstance:()=>player};
    document.querySelector('amp-playback-controls-play button').onclick=()=>{fixture.paused=!fixture.paused};</script>`;
  return `<!doctype html><input data-testid=search-input role=searchbox value="original query"><div data-testid=now-playing-widget><a id=current href="/track/${tracks[0].id}">Local current</a><a href=/artist/artist>Artist</a></div>
    <button data-testid=control-button-playpause aria-label=Pause>Pause</button><button data-testid=control-button-skip-back>Previous</button><button data-testid=control-button-skip-forward>Next</button><span data-testid=playback-position>0:00</span><span data-testid=playback-duration>0:30</span><input data-testid=playback-progressbar type=range min=0 max=30 step=.01><main></main><script>${common}
    const position=document.querySelector('[data-testid=playback-position]'),toggle=document.querySelector('[data-testid=control-button-playpause]');
    const render=()=>{const t=fixture.tracks[fixture.index],a=document.querySelector('#current');a.href='/track/'+t.id;a.textContent=t.title;toggle.setAttribute('aria-label',fixture.paused?'Play':'Pause');position.textContent='0:'+String(Math.floor(fixture.position)).padStart(2,'0')};
    toggle.onclick=()=>{fixture.paused=!fixture.paused;render()};document.querySelector('[data-testid=playback-progressbar]').onchange=e=>{fixture.position=Number(e.target.value);render()};
    document.querySelector('[data-testid=search-input]').oninput=e=>{const query=e.target.value;setTimeout(()=>{const main=document.querySelector('main');main.replaceChildren();for(const t of matches(query)){const row=document.createElement('div');row.dataset.testid='tracklist-row';const a=document.createElement('a');a.href='/track/'+t.id;a.textContent=t.title;const artist=document.createElement('a');artist.href='/artist/artist';artist.textContent='Artist';const album=document.createElement('a');album.href='/album/album';album.textContent='Album';const duration=document.createElement('span');duration.textContent='0:30';duration.dataset.testid='track-duration';const play=document.createElement('button');play.dataset.testid='play-button';play.onclick=()=>{fixture.index=fixture.tracks.indexOf(t);fixture.paused=false;fixture.position=0;render()};row.append(a,artist,album,duration,play);main.append(row)}},40)};</script>`;
}

test('native Chrome resolves all six platform directions, aligns time, follows pauses, guards choices and keeps the selected mapping after restart', { timeout: 180_000 }, async t => {
  const executablePath = await findChrome(); if (!executablePath) return t.skip('Chrome required');
  const external = process.env.SHARFLOWER_CROSS_SERVER_URL, app = external ? null : createApp(); if(app) await new Promise(resolve => app.server.listen(0,'127.0.0.1',resolve));
  const base = external || `http://127.0.0.1:${app.server.address().port}`; let context, socket, ownToken, friend;
  t.after(async () => {
    socket?.terminate();
    if(external) for(const token of [ownToken,friend?.token].filter(Boolean)){const response=await fetch(base+'/v1/me',{method:'DELETE',headers:{Authorization:`Bearer ${token}`}});assert.ok(response.ok,'Remove disposable test account');await response.text()}
    await context?.close(); await app?.close();
  });
  context = await chromium.launchPersistentContext('', { executablePath, headless:true, ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging','--autoplay-policy=no-user-gesture-required'],viewport:{width:1350,height:900} });
  context.setDefaultTimeout(10_000); const errors=[];
  const youtube = await readFile(resolve('tests/fixtures/music.html'),'utf8');
  for(const platform of platforms) await context.route(link(platform,ids(platform)[0]).split('/').slice(0,3).join('/')+'/**', async route => {
    if(platform!=='youtube-music') return route.fulfill({contentType:'text/html',body:fixture(platform)});
    const config=JSON.stringify(ids(platform).map((id,index)=>({id,title:['Local current','Cross song 1','Cross song 2','Choice song','Choice song'][index],artist:'Artist'})));
    const append=`<script>(${configureYoutube.toString()})(${config});</script>`;
    return route.fulfill({contentType:'text/html',body:youtube+append});
  });
  await context.route('https://lh3.googleusercontent.com/**',route=>route.abort());
  const cdp=await context.browser().newBrowserCDPSession(),{id}=await cdp.send('Extensions.loadUnpacked',{path:resolve('extension')});
  const settings=await context.newPage(); await settings.goto(`chrome-extension://${id}/settings.html`);
  const raw=message=>settings.evaluate(message=>chrome.runtime.sendMessage(message),message);
  const rpc=async message=>{const result=await raw(message);assert.equal(result.ok,true,result.error);return result.data};
  await rpc({type:'CONNECT',serverUrl:base,displayName:'Cross listener'});
  ownToken=await settings.evaluate(async base=>(await chrome.storage.local.get('credentials')).credentials[base],base);
  const room=await rpc({type:'API',path:'/v1/rooms',method:'POST',body:{name:'Cross-platform test',requestId:crypto.randomUUID()}});
  const api=async(path,token,body)=>{const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});const value=await response.json();assert.ok(response.ok,value.error);return value};
  friend=await api('/v1/session',null,{displayName:'Cross friend'});await api('/v1/rooms/join',friend.token,{code:room.room.code});
  if(external) await api('/v1/presence',friend.token,{online:true});
  else {socket=new WebSocket(base.replace('http:','ws:')+'/realtime');await new Promise((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject)});socket.send(JSON.stringify({type:'auth',token:friend.token}));}
  for(const target of platforms){
    const music=await context.newPage();music.on('pageerror',error=>errors.push(error.message));await music.goto(link(target,ids(target)[0]));
    await expect.poll(async()=>(await rpc({type:'GET_APP'})).controls.platform).toBe(target);
    await expect.poll(async()=>(await rpc({type:'GET_APP'})).controls.sync).toBe(true);
    const root=music.locator('#sharflower-root'),other=root.locator(`[data-user-id="${friend.state.self.id}"]`);
    for(const [index,from] of platforms.filter(platform=>platform!==target).entries()){
      if(external) await api('/v1/presence',friend.token,{online:true});
      const title=`Cross song ${index+1}`,sourceUrl=link(from,ids(from)[index+1]);
      const publish=state=>api('/v1/playback',friend.token,{state,track:{title,artist:'Artist',sourceUrl},timing:{positionMs:5000,durationMs:30000,rate:1}});
      const lateTiming = !external && target==='apple-music' && index===0;
      if(lateTiming) await api('/v1/playback',friend.token,{state:'playing',track:{title,artist:'Artist',sourceUrl}});
      else await publish('playing');
      await expect(other.locator('.bubble')).toHaveText(title);await other.locator('.avatar').click();
      await root.getByRole('button',{name:'동기화',exact:true}).click();
      if(lateTiming){
        await expect.poll(async()=>(await rpc({type:'GET_APP'})).following.status).toBe('needs-match');
        await publish('playing');
      }
      await expect.poll(async()=>(await rpc({type:'GET_APP'})).following.status).toBe('following').catch(async error=>{throw new Error(`${target} from ${from}: ${JSON.stringify((await rpc({type:'GET_APP'})).following)}; page errors: ${JSON.stringify(errors)}; ${error.message}`)});
      const following=(await rpc({type:'GET_APP'})).following;
      assert.equal(following.matchedTrack.sourceUrl,link(target,ids(target)[index+1]));assert.equal(following.positionSynced,true);
      await expect.poll(()=>music.evaluate(()=>fixture.index)).toBe(index+1);
      assert.ok(await music.evaluate(limit=>fixture.position>=5&&fixture.position<limit,external?30:12));
      const searches=await music.evaluate(()=>fixture.searches);
      if(lateTiming) assert.equal(searches,1,'late timing confirms the original candidate without a second search');
      await publish('paused');await expect.poll(()=>music.evaluate(()=>fixture.paused)).toBe(true);
      assert.equal(await music.evaluate(()=>fixture.searches),searches,'pause reuses the resolved target recording');
      if(target==='spotify') await expect(music.locator('[data-testid=search-input]')).toHaveValue('original query');
      await rpc({type:'STOP_FOLLOW'});await music.keyboard.press('Escape');
    }
    const from=platforms.find(platform=>platform!==target),sourceUrl=link(from,ids(from)[3]);
    await api('/v1/playback',friend.token,{state:'playing',track:{title:'Choice song',artist:'Artist',sourceUrl},timing:{positionMs:7000,durationMs:30000,rate:1}});
    await rpc({type:'START_FOLLOW',userId:friend.state.self.id,roomId:room.room.id});
    await expect.poll(async()=>(await rpc({type:'GET_APP'})).following.status).toBe('needs-match');
    assert.equal(await music.evaluate(()=>fixture.index),2,'ambiguous candidates never start playback');
    await root.getByRole('button',{name:'동기화 곡 선택',exact:true}).click();
    await expect(root.locator('.match-choice')).toHaveCount(2);
    const request=(await rpc({type:'GET_APP'})).following.match.requestId;
    assert.equal((await raw({type:'SELECT_FOLLOW_MATCH',requestId:request,sourceUrl:'https://evil.test'})).ok,false);
    if(target==='apple-music'){
      await settings.goto(`chrome-extension://${id}/settings.html?profile=${friend.state.self.id}`);
      await expect(settings.locator('.follow-match-panel .match-choice')).toHaveCount(2);
      await settings.locator('.follow-match-panel .match-choice').first().click();await music.bringToFront();
    } else await root.locator('.match-choice').first().click();
    await expect.poll(async()=>(await rpc({type:'GET_APP'})).following.status).toBe('following');
    await expect.poll(()=>music.evaluate(()=>fixture.index)).toBe(3);
    const searches=await music.evaluate(()=>fixture.searches),worker=await context.newCDPSession(settings);await worker.send('ServiceWorker.enable');await worker.send('ServiceWorker.stopAllWorkers');
    await expect.poll(async()=>(await rpc({type:'GET_APP'})).following.status).toBe('following');
    assert.equal(await music.evaluate(()=>fixture.searches),searches,'worker restart reuses the selected target mapping');
    await rpc({type:'STOP_FOLLOW'});await music.close();
  }
  assert.deepEqual(errors,[]);
});
