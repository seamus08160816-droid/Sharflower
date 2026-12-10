import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AtelierApp, ATELIER_NATIVE_HOST } from '../extension/atelier-app.js';
import { AppPlayers } from '../extension/app-players.js';
import { musicItem } from '../extension/music-protocol.js';
import { musicItem as serverItem } from '../hosting/sharflower-api/worker/music.js';
const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/atelier/'+name+'.json',import.meta.url),'utf8'));
function native() {
  let message, disconnected, calls=[], closed=0; let state=fixture('playing').data;
  const port={onMessage:{addListener(fn){message=fn;}},onDisconnect:{addListener(fn){disconnected=fn;}},
    postMessage(request){calls.push(request);queueMicrotask(()=>{const data=request.command==='status'?fixture('status').data:request.command==='control'?{state:request.action==='pause'?'paused':'playing',session:request.session,positionMs:0}:request.command==='focus'?{focused:true}:{...state,sampledAt:Date.now()};message({id:request.id,ok:true,data});});},disconnect(){closed++;}};
  const runtime={connectNative(host){assert.equal(host,'com.atelier.sharflower');return port;}};
  return {runtime,calls,port,setState(value){state={...value,revision:Math.max(value.revision,state.revision+1)};},disconnect(){disconnected();},closed:()=>closed};
}
test('edited native metadata and actual artwork use an independent atelier host without catalog access',async t=>{
  const f=native();const client=new AtelierApp({runtime:f.runtime});t.after(()=>client.close());
  const result=await client.read(), expected=fixture('playing').data.track;
  assert.equal(ATELIER_NATIVE_HOST,'com.atelier.sharflower');assert.deepEqual(f.calls.map(x=>x.command),['status','read']);
  assert.deepEqual(result.source.track,expected);assert.equal(result.source.provider,'atelier');assert.equal(result.source.label,'atelier');
  assert.equal(result.source.capabilities.queue,false);assert.equal(result.source.capabilities.sync,false);assert.equal(result.source.timing.durationMs,20_000);
  assert.doesNotMatch(readFileSync(new URL('../extension/atelier-app.js',import.meta.url),'utf8'),/itunes|apple-music|fetch\(/i);
});
test('protocol canonicalization preserves edited whitespace, album artist and artwork in both client and server',()=>{
  const track=fixture('playing').data.track;assert.deepEqual(musicItem(track),track);assert.deepEqual(serverItem(track),track);
  const custom={...track,title:'  Edited title  ',artist:'Edited artist',album:' Local album ',albumArtist:'Local credit'};
  assert.deepEqual(musicItem(custom),custom);assert.deepEqual(serverItem(custom),custom);
  assert.throws(()=>musicItem({...track,id:'b'.repeat(64)}));
});
test('local image and identity validation reject file paths, SVG, arbitrary hosts and oversized pixels',()=>{
  const track=fixture('playing').data.track;
  for(const sourceUrl of ['file:///C:/music/private.flac','http://127.0.0.1/track/x','atelier://track/short',track.sourceUrl+'?path=C:/secret'])assert.throws(()=>musicItem({...track,sourceUrl}));
  for(const coverUrl of ['file:///C:/cover.png','http://localhost/cover.jpg','https://example.com/cover.jpg','data:image/svg+xml;base64,PHN2Zz4=','data:image/jpeg;base64,/9j/'+'A'.repeat(90_000)])assert.equal(musicItem({...track,coverUrl}).coverUrl,'');
  assert.throws(()=>musicItem({...track,artworkHash:'wrong'}));
  const jpeg=Buffer.from(track.coverUrl.slice(23),'base64');
  for(let offset=2;offset+8<jpeg.length;){
    if(jpeg[offset++]!==255)break;const marker=jpeg[offset++],length=jpeg.readUInt16BE(offset);
    if(marker===192){jpeg.writeUInt16BE(4096,offset+5);break;}offset+=length;
  }
  assert.equal(musicItem({...track,coverUrl:'data:image/jpeg;base64,'+jpeg.toString('base64')}).coverUrl,'');
  assert.equal(musicItem({...track,coverUrl:'https://i.scdn.co/image/fake'}).coverUrl,'');
  assert.equal(musicItem({...track,coverUrl:'data:image/jpeg;base64,/9j/AA=='}).coverUrl,'');
  assert.equal(musicItem({title:'Web',sourceUrl:'https://music.youtube.com/watch?v=abcdefghijk',coverUrl:track.coverUrl}).coverUrl,'');
});
test('stopped and not-running snapshots clear the source; pause preserves current local tags',async t=>{
  const f=native(),client=new AtelierApp({runtime:f.runtime});t.after(()=>client.close());
  f.setState(fixture('paused').data);let result=await client.read();assert.equal(result.source.state,'paused');assert.equal(result.source.track.album,fixture('paused').data.track.album);
  f.setState(fixture('stopped').data);assert.equal((await client.read()).source,null);
  client.request=async()=>({...fixture('status').data,running:false,session:null});assert.equal((await client.read()).source,null);
});
test('stale sessions and malformed identity are never accepted as current atelier playback',async()=>{
  const client=new AtelierApp({runtime:{}});const valid=fixture('playing').data;
  for(const change of [{session:'bad'},{provider:'apple-music'},{sampledAt:0},{revision:-1},{state:'unknown'},{track:{...valid.track,sourceUrl:'https://music.apple.com/kr/song/1'}}]){
    client.request=async command=>command==='status'?fixture('status').data:{...valid,...change,sampledAt:change.sampledAt??Date.now()};
    await assert.rejects(client.read());
  }
});
test('control and focus use the atelier session and never use tab APIs',async t=>{
  const f=native(),client=new AtelierApp({runtime:f.runtime});t.after(()=>client.close());const {source}=await client.read();
  await client.control('pause',source);await client.focus(source);assert.equal(f.calls.at(-2).session,source.documentId);assert.equal(f.calls.at(-1).command,'focus');
  await assert.rejects(client.control('open-file',source),error=>error.code==='unsupported_action');
});
test('first optional permission and aborted native requests produce recoverable status without accepting late replies',async()=>{
  const unavailable=new AtelierApp({runtime:{}});await assert.rejects(unavailable.request('status'),error=>error.code==='reload_required');assert.equal(unavailable.reloadRequired,true);
  let listener,closed=0,request;const port={onMessage:{addListener(fn){listener=fn;}},onDisconnect:{addListener(){}},postMessage(value){request=value;},disconnect(){closed++;}};
  const client=new AtelierApp({runtime:{connectNative(){return port;}}}),abort=new AbortController();const pending=client.request('read',{session:'a'.repeat(32)},abort.signal);abort.abort();await assert.rejects(pending,error=>error.code==='cancelled');
  listener({id:request.id,ok:true,data:fixture('playing').data});assert.equal(client.pending.size,0);assert.equal(client.port,null);assert.equal(closed,1);
});
test('polling publishes changes and seeks promptly while ordinary progress is limited to five-second updates',()=>{
  let now=100_000;const client=new AtelierApp({runtime:{},now:()=>now});
  const first={documentId:'s',nativeRevision:1,state:'playing',timing:{positionMs:1000,durationMs:20000,rate:1,sampledAt:now}};
  assert.equal(client.shouldPublish(first),true);now+=1000;
  assert.equal(client.shouldPublish({...first,timing:{...first.timing,positionMs:2000,sampledAt:now}}),false);
  assert.equal(client.shouldPublish({...first,timing:{...first.timing,positionMs:7000,sampledAt:now}}),true);
  assert.equal(client.shouldPublish({...first,state:'paused',nativeRevision:2}),true);now+=5001;assert.equal(client.shouldPublish({...first,state:'paused',nativeRevision:2}),true);
});
function manager(){const data={appPlayers:{appleEnabled:true,appleCountry:'us',atelierEnabled:false}},sources=[],permissions=[];const chrome={runtime:{id:'abcdefghijklmnopabcdefghijklmnop'},permissions:{async contains(value){permissions.push(value);return true;}},storage:{local:{async get(){return data;},async set(value){Object.assign(data,structuredClone(value));}}}};const apps=new AppPlayers({chrome,onSource:async(provider,source)=>sources.push({provider,source})});return{data,sources,permissions,apps};}
function close(apps){for(const timer of Object.values(apps.timers))clearTimeout(timer);apps.atelier.close();apps.apple.close();}
test('atelier option, permissions and lifecycle are independent of Mac Apple Music',async t=>{
  const f=manager();t.after(()=>close(f.apps));f.apps.options={...f.data.appPlayers};f.apps.atelier.read=async()=>({source:null,detail:'Ready'});
  await f.apps.handle('ATELIER_APP_CONNECT',{});assert.equal(f.data.appPlayers.atelierEnabled,true);assert.equal(f.data.appPlayers.appleEnabled,true);assert.deepEqual(f.permissions[0],{permissions:['nativeMessaging']});
  assert.equal(f.apps.view().atelier.extensionId,'abcdefghijklmnopabcdefghijklmnop');await f.apps.handle('ATELIER_APP_DISCONNECT',{});assert.equal(f.data.appPlayers.atelierEnabled,false);assert.equal(f.data.appPlayers.appleCountry,'us');
  assert.ok(f.sources.some(x=>x.provider==='atelier'&&x.source===null));
});
test('disconnect during a pending atelier read cannot restore an old source',async t=>{
  const f=manager();t.after(()=>close(f.apps));f.apps.options.atelierEnabled=true;let complete;
  f.apps.atelier.read=()=>new Promise(resolve=>{complete=resolve;});const pending=f.apps.poll('atelier');while(!complete)await new Promise(resolve=>setImmediate(resolve));
  await f.apps.handle('ATELIER_APP_DISCONNECT',{});complete({source:{documentId:'stale',state:'playing'},detail:'stale'});await pending;assert.ok(f.sources.every(x=>x.source===null));
});

test('native snapshots reject decreasing revisions, mismatched artwork and invalid control replies', async t => {
  const f = native(), client = new AtelierApp({ runtime: f.runtime }); t.after(() => client.close());
  const { source } = await client.read(), valid = fixture('playing').data;
  client.request = async command => command === 'status' ? fixture('status').data : { ...valid, revision: valid.revision - 1, sampledAt: Date.now() };
  await assert.rejects(client.read(), error => error.code === 'stale_snapshot');
  client.request = async command => command === 'status' ? fixture('status').data : { ...valid, revision: valid.revision + 1, sampledAt: Date.now(), track: { ...valid.track, artworkHash: '0'.repeat(64) } };
  await assert.rejects(client.read(), /해시/);
  client.request = async () => ({ state: 'paused', session: 'b'.repeat(32), positionMs: 0 });
  await assert.rejects(client.control('pause', source), /응답/);
  client.request = async () => ({ focused: false }); await assert.rejects(client.focus(source), /창/);
});
