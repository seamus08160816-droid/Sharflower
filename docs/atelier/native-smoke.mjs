// Read-only Native Messaging probe. Node.js 20+, no dependencies.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
const args=process.argv.slice(2), option=name=>args[args.indexOf(name)+1];
const extension=args.includes('--extension-id')?option('--extension-id'):'';
if(!/^[a-p]{32}$/.test(extension)){console.error('Usage: node native-smoke.mjs --extension-id <32-letter Chrome ID> [--exe <atelier.exe>]');process.exit(2);}
const exe=args.includes('--exe')?option('--exe'):path.join(process.env.LOCALAPPDATA||'', 'Programs','atelier','atelier.exe');
const child=spawn(exe,[`chrome-extension://${extension}/`],{windowsHide:true,stdio:['pipe','pipe','pipe']});
let buffer=Buffer.alloc(0), sequence=0;const pending=new Map();
function rejectAll(error){for(const item of pending.values()){clearTimeout(item.timer);item.reject(error);}pending.clear();}
child.on('error',rejectAll);child.on('exit',code=>rejectAll(Error(`Native host exited (${code}). Check app registration and extension ID.`)));
child.stdout.on('data',chunk=>{try{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=4){const length=buffer.readUInt32LE();if(!length||length>262144)throw Error('Invalid response frame size');if(buffer.length<length+4)break;const value=JSON.parse(buffer.subarray(4,length+4).toString('utf8'));buffer=buffer.subarray(length+4);const item=pending.get(value.id);if(item){clearTimeout(item.timer);pending.delete(value.id);item.resolve(value);}}}catch(error){rejectAll(error);child.kill();}});
function request(command,values={}){const id=`smoke-${++sequence}`;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('Native response timeout'));},7000);pending.set(id,{resolve,reject,timer});const body=Buffer.from(JSON.stringify({id,command,...values})),header=Buffer.alloc(4);header.writeUInt32LE(body.length);child.stdin.write(Buffer.concat([header,body]));});}
const checks=[];function check(condition,label){assert.ok(condition,label);checks.push(label);}
try{
 const status=await request('status');check(status.ok&&status.data.provider==='atelier'&&status.data.protocol===1,'Dedicated atelier protocol 1');
 const value=status.data;check(value.capabilities.queue===false&&value.capabilities.sync===false,'Local queue and sync disabled');
 if(value.running){
  check(/^[a-f0-9]{32}$/.test(value.session),'Opaque session');
  const read=await request('read',{session:value.session});check(read.ok&&read.data.session===value.session,'Atomic read');
  const data=read.data;check(['playing','paused','stopped'].includes(data.state),'Playback state');
  check(Number.isSafeInteger(data.positionMs)&&data.positionMs>=0&&data.positionMs<=data.durationMs,'Timing range');
  if(data.track){const track=data.track;check(track.platform==='atelier'&&track.sourceUrl===`atelier://track/${track.id}`,'Local identity');
   if(track.coverUrl){const art=Buffer.from(track.coverUrl.slice('data:image/jpeg;base64,'.length),'base64');check(track.coverUrl.startsWith('data:image/jpeg;base64,')&&art.length<=65536&&art[0]===255&&art[1]===216,'JPEG cover bounds');check(createHash('sha256').update(art).digest('hex')===track.artworkHash,'Actual JPEG SHA-256');}}
  const stale=await request('read',{session:'0'.repeat(32)});check(!stale.ok&&stale.error.code==='stale_session','Stale session rejected');
  const unknown=await request('readLocal',{session:value.session});check(!unknown.ok&&unknown.error.code==='unsupported_command','Retired compatibility command rejected');
  console.log(JSON.stringify({protocol:1,running:true,state:data.state,hasTrack:!!data.track,hasCover:!!data.track?.coverUrl,checks,count:checks.length},null,2));
 }else{const read=await request('read',{session:'0'.repeat(32)});check(!read.ok&&read.error.code==='not_running','Offline read rejected');console.log(JSON.stringify({protocol:1,running:false,checks,count:checks.length},null,2));}
}catch(error){console.error(error.message);process.exitCode=1;}finally{child.stdin.end();child.kill();}
