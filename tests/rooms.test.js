import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { handleRequest } from '../hosting/sharflower-api/worker/index.js';
class RoomsD1 {
  constructor(db) { this.db = db; this.chain = Promise.resolve(); }
  withSession() { return this; }
  prepare(sql) { return { bind: (...params) => ({ first: async () => this.db.prepare(sql).get(...params) || null, all: async () => ({ results: this.db.prepare(sql).all(...params) }), run: async () => ({ meta: { changes: this.db.prepare(sql).run(...params).changes } }) }) }; }
  batch(statements) { const pending = this.chain.catch(() => {}).then(async () => { this.db.exec('BEGIN'); try { const results = []; for (const s of statements) results.push(await s.run()); this.db.exec('COMMIT'); return results; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }); this.chain = pending; return pending; }
}
const migrate = db => { db.exec('PRAGMA foreign_keys=ON'); for (const file of ['0000_sharflower','0001_reactions','0002_multiple_rooms','0003_playback_timing']) db.exec(readFileSync(new URL(`../hosting/sharflower-api/drizzle/${file}.sql`, import.meta.url),'utf8')); };
for (const hosted of [false, true]) test(`${hosted ? 'cloud' : 'local'}: five memberships, room isolation, concurrent limits, transfer permissions, and selected-room removal`, async t => {
  let app, sqlite, env, base='https://rooms.test';
  if (hosted) { sqlite=new DatabaseSync(':memory:'); migrate(sqlite); env={DB:new RoomsD1(sqlite)}; t.after(()=>sqlite.close()); }
  else { app=createApp(); await new Promise(r=>app.server.listen(0,'127.0.0.1',r)); base=`http://127.0.0.1:${app.server.address().port}`; t.after(()=>app.close()); }
  async function call(path, token, method='GET', body, status=200) {
    const init={method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})};
    const response=hosted?await handleRequest(new Request(base+path,init),env):await fetch(base+path,init);
    const data=await response.json(); if(status!==null) assert.equal(response.status,status,`${method} ${path}: ${JSON.stringify(data)}`); return {data,status:response.status};
  }
  const user=async name=>(await call('/v1/session',null,'POST',{displayName:name},201)).data;
  const a=await user('Owner'), b=await user('Next owner'), c=await user('Outsider'), rooms=[];
  const create=async(token,name)=>(await call('/v1/rooms',token,'POST',{name,requestId:crypto.randomUUID()},201)).data;
  const choose=async(token,roomId)=>(await call('/v1/rooms/switch',token,'POST',{roomId})).data;
  for(let i=0;i<4;i++) rooms.push((await create(a.token,`Room ${i+1}`)).room);
  const results=await Promise.all([5,6].map(i=>call('/v1/rooms',a.token,'POST',{name:`Room ${i}`,requestId:crypto.randomUUID()},null)));
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]); rooms.push(results.find(r=>r.status===201).data.room);
  let state=(await call('/v1/state',a.token)).data;
  assert.equal(state.rooms.length,5); assert.equal(new Set(state.rooms.map(r=>r.id)).size,5);
  const db=sqlite||app.db; assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rooms').get().n,5,'losing concurrent create leaves no orphan room');
  const outside=(await create(c.token,'Outside')).room;
  await call('/v1/rooms/join',a.token,'POST',{code:outside.code},409);
  assert.equal((await call('/v1/rooms/join',a.token,'POST',{code:rooms[0].code})).data.rooms.length,5,'rejoining an existing room is allowed at capacity');
  await call('/v1/rooms/switch',b.token,'POST',{roomId:rooms[0].id},403);
  for(const room of rooms.slice(0,2)) await call('/v1/rooms/join',b.token,'POST',{code:room.code});
  const tracks=[{title:'Only first room',sourceUrl:'https://music.youtube.com/watch?v=abcdefghijk'},{title:'Only second room',sourceUrl:'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh'}];
  for(let i=0;i<2;i++) { await choose(a.token,rooms[i].id); await call('/v1/recommendations',a.token,'POST',{roomId:rooms[i].id,item:tracks[i],requestId:crypto.randomUUID()},201); }
  let profile=(await call(`/v1/profiles/${a.state.self.id}`,b.token)).data;
  assert.equal(profile.user.recommendation.item.title,tracks[1].title); assert.equal(profile.history.length,1);
  await choose(b.token,rooms[0].id); profile=(await call(`/v1/profiles/${a.state.self.id}`,b.token)).data;
  assert.equal(profile.user.recommendation.item.title,tracks[0].title); assert.equal(profile.history.length,1);
  await choose(a.token,rooms[1].id);
  const before=(await call('/v1/state',a.token)).data;
  await call('/v1/rooms/leave',a.token,'POST',{roomId:rooms[0].id},409);
  await call('/v1/recommendations',a.token,'POST',{roomId:rooms[0].id,item:tracks[0],requestId:crypto.randomUUID()},409);
  await call('/v1/playback',b.token,'POST',{state:'playing',track:tracks[0]});
  await call('/v1/reactions',a.token,'POST',{roomId:rooms[0].id,recipientId:b.state.self.id,sourceUrl:tracks[0].sourceUrl,emoji:'heart',requestId:crypto.randomUUID()},409);
  assert.equal((await call('/v1/state',a.token)).data.rooms.length,5);
  await choose(a.token,rooms[0].id); await choose(b.token,rooms[1].id);
  const kick = (token, roomId, userId, joinedAt, status) => call('/v1/rooms/kick', token, 'POST', {roomId,userId,joinedAt}, status);
  const firstJoin = (await call('/v1/state',a.token)).data.members.find(m => m.id === b.state.self.id).joinedAt;
  await kick(b.token,rooms[1].id,a.state.self.id,firstJoin,403);
  await kick(a.token,rooms[0].id,a.state.self.id,firstJoin,400);
  await kick(a.token,rooms[1].id,b.state.self.id,firstJoin,409);
  await kick(a.token,rooms[0].id,c.state.self.id,firstJoin,409);
  await kick(a.token,rooms[0].id,b.state.self.id,firstJoin+1,409);
  await kick(a.token,rooms[0].id,b.state.self.id,firstJoin,200);
  assert.equal((await call('/v1/state',b.token)).data.room.id,rooms[1].id);
  await call('/v1/rooms/switch',b.token,'POST',{roomId:rooms[0].id},403);
  const rejoined = (await call('/v1/rooms/join',b.token,'POST',{code:rooms[0].code})).data;
  await kick(a.token,rooms[0].id,b.state.self.id,rejoined.self.joinedAt,200);
  assert.equal((await call('/v1/state',b.token)).data.room.id,rooms[1].id);
  await call('/v1/rooms/join',b.token,'POST',{code:rooms[0].code});
  await choose(b.token,rooms[1].id);
  await call('/v1/rooms/transfer',b.token,'POST',{roomId:rooms[1].id,userId:a.state.self.id},403);
  await call('/v1/rooms/transfer',a.token,'POST',{roomId:rooms[0].id,userId:c.state.self.id},409);
  await call('/v1/rooms/transfer',a.token,'POST',{roomId:rooms[0].id,userId:a.state.self.id},400);
  state=(await call('/v1/rooms/transfer',a.token,'POST',{roomId:rooms[0].id,userId:b.state.self.id})).data;
  assert.equal(state.room.ownerId,b.state.self.id); assert.equal(state.rooms.length,5); assert.ok(state.roomRevision>before.roomRevision);
  await call('/v1/rooms/current',a.token,'PATCH',{roomId:rooms[0].id,password:''},403);
  await call('/v1/rooms/leave',a.token,'POST',{roomId:rooms[0].id});
  assert.equal((await call('/v1/state',a.token)).data.rooms.length,4);
  await call('/v1/rooms/join',a.token,'POST',{code:outside.code});
  await choose(b.token,rooms[0].id); await call('/v1/rooms/current',b.token,'PATCH',{roomId:rooms[0].id,password:'new-owner-password'});
  await call('/v1/rooms/leave',b.token,'POST',{roomId:rooms[0].id});
  const remaining=(await call('/v1/state',b.token)).data;
  assert.equal(remaining.rooms.length,1); assert.equal(remaining.room.id,rooms[1].id,'closing the active room selects a remaining membership');
  assert.equal((await call('/v1/state',a.token)).data.room.id,outside.id,'another room closing never changes this active room');
  for(let index=0;index<48;index++) { const id=`filler-${index}`; db.prepare('INSERT INTO users (id,name) VALUES (?, ?)').run(id,id); db.prepare('INSERT INTO members VALUES (?, ?, ?)').run(outside.id,id,Date.now()); }
  await call('/v1/rooms/join',b.token,'POST',{code:outside.code},409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members WHERE room_id = ?').get(outside.id).n,50,'the room itself still has a 50-person cap');
  await call('/v1/me',a.token,'DELETE');
  assert.equal((await call('/v1/state',c.token)).data.room.id,outside.id);
  assert.equal((await call('/v1/state',b.token)).data.room,null,'deleting an owner cascades only their remaining owned rooms');
});

test('existing local database upgrades once without losing the room, profile, playback, or recommendation', async t=>{
  const folder=mkdtempSync(join(tmpdir(),'sharflower-room-migration-')),file=join(folder,'old.sqlite'); t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const db=new DatabaseSync(file); db.exec('PRAGMA foreign_keys=ON');
  for(const name of ['0000_sharflower','0001_reactions']) db.exec(readFileSync(new URL(`../hosting/sharflower-api/drizzle/${name}.sql`,import.meta.url),'utf8'));
  const item=JSON.stringify({title:'Preserved song',type:'track',platform:'youtube-music',sourceUrl:'https://music.youtube.com/watch?v=abcdefghijk'});
  db.prepare('INSERT INTO users (id,name,share_playback) VALUES (?, ?, 1)').run('legacy','Legacy name');
  db.prepare('INSERT INTO rooms VALUES (?, ?, ?, ?, NULL, ?)').run('old-room','OLDCODE','Existing room','legacy',1);
  db.prepare('INSERT INTO members VALUES (?, ?, ?)').run('old-room','legacy',1);
  db.prepare('INSERT INTO playback VALUES (?, ?, ?, ?)').run('legacy',item,'paused',Date.now());
  db.prepare('INSERT INTO recommendations VALUES (?, ?, ?, ?, 1, ?)').run('old-rec','old-room','legacy',item,1);
  db.close();
  for(let i=0;i<2;i++) { const app=createApp({database:file}); const state=app.snapshot('legacy'); assert.equal(state.room.id,'old-room'); assert.equal(state.rooms.length,1); assert.equal(state.self.displayName,'Legacy name'); assert.equal(state.self.playback.track.title,'Preserved song'); assert.equal(state.self.recommendation.id,'old-rec'); await app.close(); }
});
