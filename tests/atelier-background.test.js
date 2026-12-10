import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const playing=JSON.parse(readFileSync(new URL('./fixtures/atelier/playing.json',import.meta.url),'utf8')).data;
const status=JSON.parse(readFileSync(new URL('./fixtures/atelier/status.json',import.meta.url),'utf8')).data;
test('background selects atelier independently, routes native controls and shares complete paused metadata',async t=>{
 const originalChrome=globalThis.chrome,originalSocket=globalThis.WebSocket;
 const listeners=[],writes=[],nativeCalls=[];let snapshot=structuredClone(playing),tabGets=0,healthSupported=true;
 const stored={settings:{sharePlayback:true,preferredSource:'atelier-app'},appPlayers:{atelierEnabled:true,appleEnabled:false},credentials:{'https://sharflower-music-rooms.lucidchant5.chatgpt.site':'fixture-token'},snapshot:{self:{id:'self',displayName:'Fixture',sharePlayback:true},room:{id:'room'},members:[],rooms:[{id:'room'}]}};
 const events=()=>({addListener(){}});
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  const path=new URL(url).pathname;if(path==='/health')return Response.json(healthSupported?{atelierNativeProtocol:1}:{});
  if(path==='/v1/playback'){writes.push(JSON.parse(options.body));return Response.json({ok:true});}
  return Response.json(stored.snapshot);
 });
 function port(){let receive;return{onMessage:{addListener(fn){receive=fn;}},onDisconnect:{addListener(){}},disconnect(){},postMessage(request){nativeCalls.push(request);queueMicrotask(()=>{let data=request.command==='status'?status:request.command==='read'?{...snapshot,sampledAt:Date.now()}:request.command==='focus'?{focused:true}:{state:'paused',session:request.session,positionMs:0};receive({id:request.id,ok:true,data});});}};}
 globalThis.WebSocket=class{static OPEN=1;static CONNECTING=0;readyState=0;close(){}};
 globalThis.chrome={runtime:{id:'abcdefghijklmnopabcdefghijklmnop',getURL:path=>'chrome-extension://abcdefghijklmnopabcdefghijklmnop/'+path,connectNative(name){assert.equal(name,'com.atelier.sharflower');return port();},async sendMessage(){},onMessage:{addListener(fn){listeners.push(fn);}},onStartup:events(),onInstalled:events()},storage:{local:{async get(){return structuredClone(stored);},async setAccessLevel(){},async set(value){Object.assign(stored,structuredClone(value));}}},permissions:{async contains(){return true;},onAdded:events(),onRemoved:events()},alarms:{async create(){},onAlarm:events()},tabs:{async query(){return[];},async get(){tabGets++;throw Error('Native source must not use tab APIs');},async create(){throw Error('Local source cannot launch a tab');},onActivated:events(),onUpdated:events(),onRemoved:events()},windows:{onFocusChanged:events()}};
 await import('../extension/background.js?dedicated='+Date.now());
 const send=(value,sender={url:chrome.runtime.getURL('settings.html')})=>new Promise(resolve=>listeners[0](value,sender,resolve));
 const rpc=async value=>{const result=await send(value);assert.equal(result.ok,true,result.error);return result.data;};
 t.after(async()=>{await send({type:'ATELIER_APP_DISCONNECT'});await send({type:'API',path:'/v1/me',method:'DELETE'});globalThis.chrome=originalChrome;globalThis.WebSocket=originalSocket;});
 let state;for(let i=0;i<50;i++){state=await rpc({type:'GET_APP'});if(state.source)break;await new Promise(r=>setTimeout(r,2));}
 assert.equal(state.source.platform,'atelier');assert.equal(state.controls.kind,'app');assert.equal(state.appConnections.atelier.enabled,true);assert.equal(state.appConnections.apple.enabled,false);
 await rpc({type:'UPDATE_SETTINGS',patch:{preferredSource:'web'}});assert.equal((await rpc({type:'GET_APP'})).controls.connected,false);
 await rpc({type:'UPDATE_SETTINGS',patch:{preferredSource:'atelier-app'}});assert.equal((await rpc({type:'GET_APP'})).controls.platform,'atelier');
 snapshot={...snapshot,state:'paused',revision:30,track:{...snapshot.track,album:'수정한 앨범 이름',artist:'수정한 아티스트'}};
 await rpc({type:'ATELIER_APP_CONNECT'});await new Promise(r=>setTimeout(r,180));
 const update=writes.at(-1);assert.equal(update.state,'paused');assert.equal(update.updateMetadata,true);assert.equal(update.track.album,'수정한 앨범 이름');assert.equal(update.track.coverUrl,playing.track.coverUrl);
 await rpc({type:'CONTROL',action:'pause'});await rpc({type:'FOCUS_MUSIC_SOURCE'});assert.equal(tabGets,0);assert.ok(nativeCalls.some(x=>x.command==='control'));assert.ok(nativeCalls.some(x=>x.command==='focus'));
 assert.equal((await send({type:'OPEN_MUSIC',url:playing.track.sourceUrl})).ok,false);
 assert.equal((await send({type:'ATELIER_APP_CONNECT'},{url:'https://music.youtube.com/',tab:{id:1},frameId:0})).ok,false);
 healthSupported=false;const oldServer=await send({type:'ATELIER_APP_CONNECT'});assert.equal(oldServer.ok,false);assert.match(oldServer.error,/서버/);
 await rpc({type:'ATELIER_APP_DISCONNECT'});state=await rpc({type:'GET_APP'});assert.equal(state.controls.connected,false);assert.equal(state.appConnections.atelier.enabled,false);assert.equal(state.room.id,'room');assert.equal(stored.credentials[state.settings.serverUrl],'fixture-token');
});
