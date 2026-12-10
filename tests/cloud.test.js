import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleRequest } from '../hosting/sharflower-api/worker/index.js';

class D1 {
  constructor(db) { this.db = db; }
  withSession() { return this; }
  prepare(sql) {
    const db = this.db;
    return { bind(...args) { const s = db.prepare(sql); return {
      async first() { return s.get(...args) || null; },
      async all() { return { results: s.all(...args) }; },
      async run() { const r = s.run(...args); return { meta: { changes: r.changes } }; }
    }; } };
  }
  async batch(statements) {
    this.db.exec('BEGIN');
    try { const results = []; for (const s of statements) results.push(await s.run()); this.db.exec('COMMIT'); return results; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
test('cloud D1 persists room-wide recommendations, profiles, playback and expiring presence', async t => {
  const sqlite = new DatabaseSync(':memory:'); sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0000_sharflower.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0001_reactions.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0002_multiple_rooms.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0003_playback_timing.sql', import.meta.url), 'utf8'));
  t.after(() => sqlite.close()); const env = { DB: new D1(sqlite) }; let now = 1800000000000;
  async function call(path, method = 'GET', body, token, status = 200, headers = {}) {
    const response = await handleRequest(new Request(`https://sharflower.test${path}`, { method, headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), env, { now });
    const data = await response.json(); assert.equal(response.status, status, JSON.stringify(data)); return data;
  }
  assert.equal((await call('/health')).transport, 'polling');
  await call('/v1/state', 'GET', undefined, undefined, 401);
  await call('/v1/session', 'POST', {}, undefined, 403, { Origin: 'https://evil.example' });
  const a = await call('/v1/session', 'POST', { displayName: '가' }, undefined, 201);
  assert.equal(a.state.self.sharePlayback, true, 'new accounts share playback even on the original database schema');
  const b = await call('/v1/session', 'POST', { displayName: '나' }, undefined, 201);
  const c = await call('/v1/session', 'POST', { displayName: '다' }, undefined, 201);
  const requestId = crypto.randomUUID();
  const room = await call('/v1/rooms', 'POST', { name: '공용 방', password: 'yellowflower', requestId }, a.token, 201);
  assert.equal((await call('/v1/rooms', 'POST', { name: '공용 방', requestId }, a.token)).room.id, room.room.id);
  const item = { type: 'track', title: '함께 듣기', sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' };
  const recommendationId = crypto.randomUUID();
  const recommendation = await call('/v1/recommendations', 'POST', { item, requestId: recommendationId }, a.token, 201);
  assert.equal((await call('/v1/recommendations', 'POST', { item, requestId: recommendationId }, a.token)).id, recommendation.id);
  await call('/v1/rooms/join', 'POST', { code: room.room.code, password: 'bad' }, b.token, 403);
  const joined = await call('/v1/rooms/join', 'POST', { code: room.room.code, password: 'yellowflower' }, b.token);
  assert.equal(joined.members.find(u => u.id === a.state.self.id).recommendation.id, recommendation.id);
  await call(`/v1/profiles/${a.state.self.id}`, 'GET', undefined, c.token, 403);
  await call('/v1/rooms/current', 'PATCH', { password: '' }, b.token, 403);
  await call('/v1/me', 'PATCH', { displayName: '수정', avatarUrl: 'data:image/webp;base64,YQ==', sharePlayback: true }, a.token);
  await call('/v1/playback', 'POST', { state: 'playing', track: item }, a.token);
  await call('/v1/playback', 'POST', { state: 'paused', track: { ...item, title: '아직 재생하지 않은 곡' } }, a.token);
  let state = await call('/v1/state', 'GET', undefined, b.token);
  assert.equal(state.members.find(u => u.id === a.state.self.id).playback.track.title, item.title); assert.equal(state.members.find(u => u.id === a.state.self.id).playback.state, 'paused');
  await call('/v1/playback', 'POST', { state: 'paused', updateTitle: true, track: { ...item, title: '共有する日本語の曲名' } }, a.token);
  state = await call('/v1/state', 'GET', undefined, b.token);
  assert.equal(state.members.find(u => u.id === a.state.self.id).playback.track.title, '共有する日本語の曲名');
  assert.equal(state.members.find(u => u.id === a.state.self.id).playback.state, 'paused');
  await call('/v1/playback', 'POST', { state: 'paused', updateTitle: true, track: { ...item, title: 'Unplayed song', sourceUrl: 'https://music.youtube.com/watch?v=lmnopqrstuv' } }, a.token);
  state = await call('/v1/state', 'GET', undefined, b.token);
  assert.equal(state.members.find(u => u.id === a.state.self.id).playback.track.title, '共有する日本語の曲名');
  const profile = await call(`/v1/profiles/${a.state.self.id}`, 'GET', undefined, b.token);
  assert.equal(profile.user.displayName, '수정'); assert.equal(profile.history.length, 1); assert.ok(profile.user.avatarUrl.startsWith('data:'));
  now += 66_000;
  state = await call('/v1/state', 'GET', undefined, b.token);
  assert.equal(state.members.find(u => u.id === a.state.self.id).online, false);
  await call('/v1/presence', 'POST', { online: true }, a.token);
  assert.equal((await call('/v1/state', 'GET', undefined, b.token)).members.find(u => u.id === a.state.self.id).online, true);
  await call('/v1/me', 'PATCH', { sharePlayback: false }, a.token);
  assert.equal((await call('/v1/state', 'GET', undefined, b.token)).members.find(u => u.id === a.state.self.id).playback, null);
  await call(`/v1/recommendations/${recommendation.id}`, 'DELETE', undefined, b.token);
  assert.ok((await call('/v1/state', 'GET', undefined, b.token)).members.find(u => u.id === a.state.self.id).recommendation);
  await call(`/v1/recommendations/${recommendation.id}`, 'DELETE', undefined, a.token);
  assert.equal((await call('/v1/state', 'GET', undefined, b.token)).members.find(u => u.id === a.state.self.id).recommendation, null);
  assert.equal((await call(`/v1/profiles/${a.state.self.id}`, 'GET', undefined, a.token)).history.length, 1);
  await call('/v1/me', 'DELETE', undefined, a.token);
  assert.equal((await call('/v1/state', 'GET', undefined, b.token)).room, null);
  await call('/v1/state', 'GET', undefined, a.token, 401);
});

test('cloud accepts mixed-platform room playback and album recommendations without a schema change', async t => {
  const sqlite = new DatabaseSync(':memory:'); sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0000_sharflower.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0001_reactions.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0002_multiple_rooms.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/0003_playback_timing.sql', import.meta.url), 'utf8'));
  t.after(() => sqlite.close()); const env = { DB: new D1(sqlite) };
  async function call(path, method = 'GET', body, token, status = 200) {
    const response = await handleRequest(new Request(`https://sharflower.test${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
    const value = await response.json(); assert.equal(response.status, status, JSON.stringify(value)); return value;
  }
  const a = await call('/v1/session', 'POST', { displayName: 'Spotify' }, null, 201);
  const b = await call('/v1/session', 'POST', { displayName: 'Apple' }, null, 201);
  const state = await call('/v1/rooms', 'POST', { name: 'Mixed', requestId: crypto.randomUUID() }, a.token, 201);
  await call('/v1/rooms/join', 'POST', { code: state.room.code }, b.token);
  await call('/v1/playback', 'POST', { state: 'playing', track: { title: 'Spotify song', sourceUrl: 'https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh', coverUrl: 'https://i.scdn.co/image/cover' } }, a.token);
  await call('/v1/playback', 'POST', { state: 'playing', track: { title: 'Apple song', sourceUrl: 'https://music.apple.com/us/album/name/123456789?i=987654321', coverUrl: 'https://is1-ssl.mzstatic.com/image/cover.jpg' } }, b.token);
  await call('/v1/recommendations', 'POST', { item: { title: 'Apple album', type: 'album', sourceUrl: 'https://music.apple.com/us/album/name/123456789' }, requestId: crypto.randomUUID() }, b.token, 201);
  const shared = await call('/v1/state', 'GET', null, a.token);
  assert.deepEqual(shared.members.map(member => member.playback.track.platform).sort(), ['apple-music', 'spotify']);
  const friend = shared.members.find(member => member.id === b.state.self.id);
  assert.equal(friend.recommendation.item.platform, 'apple-music'); assert.equal(friend.recommendation.item.type, 'album');
  await call('/v1/playback', 'POST', { state: 'playing', track: { title: 'Spoof', platform: 'spotify', sourceUrl: 'https://music.apple.com/us/song/987654321' } }, a.token, 400);
});

test('cloud state retries if membership changes between selecting the room and reading its members', async t => {
  const sqlite = new DatabaseSync(':memory:'); sqlite.exec('PRAGMA foreign_keys = ON');
  for (const migration of ['0000_sharflower', '0001_reactions', '0002_multiple_rooms', '0003_playback_timing']) sqlite.exec(readFileSync(new URL(`../hosting/sharflower-api/drizzle/${migration}.sql`, import.meta.url), 'utf8'));
  t.after(() => sqlite.close()); const db = new D1(sqlite), env = { DB: db };
  let leaveDuringRead = false, guestId;
  const prepare = db.prepare.bind(db);
  db.prepare = sql => ({ bind(...args) {
    const statement = prepare(sql).bind(...args);
    if (sql.includes('WHERE m.room_id = ?')) {
      const read = statement.all;
      statement.all = async () => {
        if (leaveDuringRead) { leaveDuringRead = false; sqlite.prepare('DELETE FROM members WHERE user_id = ?').run(guestId); }
        return read();
      };
    }
    return statement;
  } });
  async function call(path, token, method = 'GET', body, status = 200) {
    const response = await handleRequest(new Request(`https://sharflower.test${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }), env);
    const data = await response.json(); assert.equal(response.status, status, JSON.stringify(data)); return data;
  }
  const owner = await call('/v1/session', null, 'POST', { displayName: 'Owner' }, 201);
  const guest = await call('/v1/session', null, 'POST', { displayName: 'Guest' }, 201); guestId = guest.state.self.id;
  const room = await call('/v1/rooms', owner.token, 'POST', { name: 'Keep this room', requestId: crypto.randomUUID() }, 201);
  await call('/v1/rooms/join', guest.token, 'POST', { code: room.room.code });
  leaveDuringRead = true;
  const state = await call('/v1/state', guest.token);
  assert.equal(state.self.id, guestId); assert.equal(state.room, null); assert.deepEqual(state.rooms, []);
  assert.equal((await call('/v1/state', owner.token)).room.id, room.room.id);
  assert.ok(sqlite.prepare('SELECT 1 FROM sessions WHERE user_id = ?').get(guestId), 'Leaving does not revoke the user session');
});


test('dedicated atelier snapshots retain actual cover, album and edited paused metadata for another room member',async t=>{
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys = ON');
 for(const migration of ['0000_sharflower.sql','0001_reactions.sql','0002_multiple_rooms.sql','0003_playback_timing.sql'])sqlite.exec(readFileSync(new URL('../hosting/sharflower-api/drizzle/'+migration,import.meta.url),'utf8'));
 t.after(()=>sqlite.close());const env={DB:new D1(sqlite)};
 async function call(path,method='GET',body,token,status=200){const response=await handleRequest(new Request('https://sharflower.test'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);const result=await response.json();assert.equal(response.status,status,JSON.stringify(result));return result;}
 assert.equal((await call('/health')).atelierNativeProtocol,1);
 const a=await call('/v1/session','POST',{displayName:'Atelier fixture'},undefined,201),b=await call('/v1/session','POST',{displayName:'Receiver fixture'},undefined,201);
 const room=await call('/v1/rooms','POST',{name:'Fixture room',requestId:crypto.randomUUID()},a.token,201);await call('/v1/rooms/join','POST',{code:room.room.code},b.token);
 const raw=JSON.parse(readFileSync(new URL('./fixtures/atelier/playing.json',import.meta.url),'utf8')).data;
 await call('/v1/playback','POST',{state:'paused',track:raw.track,updateMetadata:true,timing:{positionMs:4000,durationMs:raw.durationMs,rate:1}},a.token);
 let state=await call('/v1/state','GET',undefined,b.token),shared=state.members.find(x=>x.id===a.state.self.id).playback;
 assert.deepEqual(shared.track,raw.track);assert.equal(shared.state,'paused');assert.equal(shared.timing.positionMs,4000);
 const edited={...raw.track,title:'내 편집 제목',artist:'편집 아티스트',album:'편집 앨범',albumArtist:'편집 앨범 아티스트'};
 await call('/v1/playback','POST',{state:'paused',track:edited,updateMetadata:true},a.token);state=await call('/v1/state','GET',undefined,b.token);assert.deepEqual(state.members.find(x=>x.id===a.state.self.id).playback.track,edited);
 await call('/v1/playback','POST',{state:'paused',track:{...raw.track,artworkHash:'0'.repeat(64)},updateMetadata:true},a.token,400);
 await call('/v1/recommendations','POST',{item:raw.track,requestId:crypto.randomUUID()},a.token,400);
 await call('/v1/playback','POST',{state:'stopped',track:null},a.token);state=await call('/v1/state','GET',undefined,b.token);assert.equal(state.members.find(x=>x.id===a.state.self.id).playback.track,null);
 await call('/v1/playback','POST',{state:'paused',track:raw.track,updateMetadata:true},a.token);
 await call('/v1/me','PATCH',{sharePlayback:false},a.token);state=await call('/v1/state','GET',undefined,b.token);assert.equal(state.members.find(x=>x.id===a.state.self.id).playback,null);
});
