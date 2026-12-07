import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { handleRequest } from '../hosting/sharflower-api/worker/index.js';

class ReactionD1 {
  constructor(db) { this.db = db; }
  withSession() { return this; }
  prepare(sql) { return { bind: (...args) => ({
    first: async () => this.db.prepare(sql).get(...args) || null,
    all: async () => ({ results: this.db.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: this.db.prepare(sql).run(...args).changes } })
  }) }; }
  async batch(statements) { this.db.exec('BEGIN'); try { const result = []; for (const s of statements) result.push(await s.run()); this.db.exec('COMMIT'); return result; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
}
for (const hosted of [false, true]) test(`${hosted ? 'cloud D1' : 'local WebSocket'}: reactions authenticate song/room, keep every click, paginate private history, and expire only effects`, { timeout: 30_000 }, async t => {
  let now = Date.now(), app, sqlite, env, base = 'https://example.test';
  if (hosted) {
    sqlite = new DatabaseSync(':memory:'); sqlite.exec('PRAGMA foreign_keys=ON');
    for (const file of ['0000_sharflower', '0001_reactions', '0002_multiple_rooms', '0003_playback_timing']) sqlite.exec(readFileSync(new URL(`../hosting/sharflower-api/drizzle/${file}.sql`, import.meta.url), 'utf8'));
    env = { DB: new ReactionD1(sqlite) }; t.after(() => sqlite.close());
  } else {
    app = createApp({ clock: () => now }); await new Promise(r => app.server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${app.server.address().port}`; t.after(() => app.close());
  }
  async function call(path, token, method = 'GET', body, status = 200) {
    const init = { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const response = hosted ? await handleRequest(new Request(base + path, init), env, { now }) : await fetch(base + path, init);
    const data = await response.json(); assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(data)}`); return data;
  }
  const users = [];
  for (const displayName of ['보내는 친구', '받는 친구', '구경하는 친구', '다른 방']) users.push(await call('/v1/session', null, 'POST', { displayName }, 201));
  const [a, b, c, outsider] = users, recipientId = b.state.self.id;
  const state = await call('/v1/rooms', a.token, 'POST', { name: '반응 방', requestId: randomUUID() }, 201), roomId = state.room.id;
  for (const user of [b, c]) await call('/v1/rooms/join', user.token, 'POST', { code: state.room.code });
  const track = { title: '이 곡에 받은 반응', sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' };
  await call('/v1/playback', b.token, 'POST', { state: 'playing', track });
  const message = emoji => ({ roomId, recipientId, sourceUrl: track.sourceUrl, emoji, requestId: randomUUID(), senderId: 'spoof', item: { title: 'spoof' } });
  const live = [[], [], []], sockets = [];
  if (!hosted) {
    for (let i = 0; i < 3; i++) {
      const ws = new WebSocket(base.replace('http:', 'ws:') + '/realtime'); sockets.push(ws);
      await new Promise((resolve, reject) => { ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token: users[i].token }))); ws.on('error', reject); ws.on('message', raw => { const event = JSON.parse(raw); if (event.type === 'reaction') live[i].push(event.data); if (event.type === 'snapshot') resolve(); }); });
    }
    t.after(() => sockets.forEach(ws => ws.terminate()));
  }
  const burst = Array.from({ length: 12 }, (_, i) => message(['heart', 'exclamation', 'firework', 'thumbsup', 'laugh'][i % 5]));
  const sent = await Promise.all(burst.map(body => call('/v1/reactions', a.token, 'POST', body, 201)));
  assert.equal(new Set(sent.map(r => r.event.id)).size, 12);
  assert.equal(sent[0].event.sender.id, a.state.self.id); assert.equal(sent[0].event.item.title, track.title);
  assert.equal((await call('/v1/reactions', a.token, 'POST', burst[0])).event.id, sent[0].event.id);
  await call('/v1/reactions', a.token, 'POST', { ...burst[0], emoji: 'laugh' }, 409);
  await call('/v1/reactions', outsider.token, 'POST', message('heart'), 409);
  await call('/v1/reactions', b.token, 'POST', message('heart'), 400);
  await call('/v1/reactions', a.token, 'POST', message('evil'), 400);
  await call('/v1/reactions', a.token, 'POST', { ...message('heart'), sourceUrl: 'https://music.youtube.com/watch?v=lmnopqrstuv' }, 409);
  await call('/v1/me', b.token, 'PATCH', { sharePlayback: false });
  await call('/v1/reactions', a.token, 'POST', message('heart'), 409);
  await call('/v1/me', b.token, 'PATCH', { sharePlayback: true });
  await call('/v1/playback', b.token, 'POST', { state: 'playing', track });
  const history = await call('/v1/reactions/received', b.token);
  assert.equal(history.items.length, 12); assert.ok(history.items.every(e => e.item.title === track.title));
  assert.equal((await call('/v1/reactions/received?recipientId=' + recipientId, c.token)).items.length, 0, 'received history is always the authenticated user’s');
  const feed = await call(`/v1/reactions?roomId=${roomId}&after=0`, c.token);
  assert.equal(feed.events.length, 12); assert.equal(feed.cursor, Math.max(...sent.map(r => r.event.sequence)));
  assert.equal((await call(`/v1/reactions?roomId=${roomId}&after=${feed.cursor}`, c.token)).events.length, 0);
  await call(`/v1/reactions?roomId=${roomId}&after=0`, outsider.token, 'GET', undefined, 409);
  await call(`/v1/reactions?roomId=${roomId}&after=-1`, c.token, 'GET', undefined, 400);
  const current = await call('/v1/state', b.token);
  assert.equal(current.self.receivedReactionVersion, feed.cursor);
  assert.equal(current.members.find(m => m.id === recipientId).receivedReactionVersion, undefined);
  if (!hosted) {
    await new Promise(r => setTimeout(r, 50));
    for (const events of live) assert.equal(events.length, 12, 'sender, recipient and observer each receive every event exactly once');
  }
  now += 16_000;
  assert.equal((await call(`/v1/reactions?roomId=${roomId}&after=0`, c.token)).events.length, 0, 'reconnect cannot replay old effects');
  for (let i = 0; i < 45; i++) { if (i % 15 === 0) now += 1001; await call('/v1/reactions', a.token, 'POST', message('heart'), 201); }
  const firstPage = await call('/v1/reactions/received', b.token), secondPage = await call(`/v1/reactions/received?before=${firstPage.nextCursor}`, b.token);
  assert.equal(firstPage.items.length, 50); assert.equal(secondPage.items.length, 7); assert.equal(secondPage.nextCursor, null);
  assert.equal(new Set([...firstPage.items, ...secondPage.items].map(e => e.id)).size, 57);
  now += 1001;
  for (let i = 0; i < 20; i++) await call('/v1/reactions', a.token, 'POST', message('heart'), 201);
  await call('/v1/reactions', a.token, 'POST', message('heart'), 429);
  await call('/v1/state', a.token);
  await call('/v1/rooms/leave', b.token, 'POST', {});
  assert.equal((await call('/v1/reactions/received', b.token)).items.length, 50, 'history survives leaving a room');
  await call('/v1/me', a.token, 'DELETE');
  const retained = await call('/v1/reactions/received', b.token);
  assert.ok(retained.items.every(e => e.sender.id === null && e.sender.displayName === '탈퇴한 사용자'));
  await call('/v1/me', b.token, 'DELETE');
  assert.equal(hosted ? sqlite.prepare('SELECT COUNT(*) AS n FROM reactions').get().n : 0, 0);
});
