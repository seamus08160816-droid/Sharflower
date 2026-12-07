import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { handleRequest } from '../hosting/sharflower-api/worker/index.js';
import { localTiming } from '../extension/playback-timing.js';
class D1 {
  constructor(db) { this.db = db; }
  withSession() { return this; }
  prepare(sql) { return { bind: (...params) => ({ first: async () => this.db.prepare(sql).get(...params) || null, all: async () => ({ results: this.db.prepare(sql).all(...params) }), run: async () => this.db.prepare(sql).run(...params) }) }; }
  async batch(statements) { this.db.exec('BEGIN'); try { const result = []; for (const statement of statements) result.push(await statement.run()); this.db.exec('COMMIT'); return result; } catch (error) { this.db.exec('ROLLBACK'); throw error; } }
}
for (const cloud of [false, true]) test(`${cloud ? 'cloud' : 'local'} playback positions bind to the actually played track, anchor to server time and respect sharing`, async t => {
  let now = 1_800_000_000_000; const app = createApp({ clock: () => now }); t.after(() => app.close());
  let base = 'https://timing.test'; let sqlite;
  if (cloud) { sqlite = new DatabaseSync(':memory:'); sqlite.exec('PRAGMA foreign_keys=ON'); for (const file of ['0000_sharflower', '0001_reactions', '0002_multiple_rooms', '0003_playback_timing']) sqlite.exec(readFileSync(new URL(`../hosting/sharflower-api/drizzle/${file}.sql`, import.meta.url), 'utf8')); t.after(() => sqlite.close()); }
  const env = { DB: new D1(sqlite || app.db) };
  if (!cloud) { await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve)); base = `http://127.0.0.1:${app.server.address().port}`; }
  let token;
  async function call(path, method = 'GET', body, status = 200) {
    const init = { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) };
    const response = cloud ? await handleRequest(new Request(base + path, init), env, { now }) : await fetch(base + path, init);
    const data = await response.json(); assert.equal(response.status, status, JSON.stringify(data)); return data;
  }
  token = (await call('/v1/session', 'POST', { displayName: 'Position test' }, 201)).token;
  const track = { title: 'Song', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' }, timing = { positionMs: 120_000, durationMs: 300_000, rate: 1, sampledAt: -9e15 };
  await call('/v1/playback', 'POST', { state: 'playing', track, timing }); now += 5000;
  let state = await call('/v1/state');
  assert.equal(state.self.playback.receivedAt, now - 5000); assert.equal(state.self.playback.timing.sampledAt, undefined, 'client timestamps cannot replace the server anchor');
  assert.equal(localTiming(state.self.playback, state.serverTime, 1).positionMs, 125_000);
  await call('/v1/playback', 'POST', { state: 'paused', track, timing: { ...timing, positionMs: 140_000 } }); now += 5000;
  state = await call('/v1/state'); assert.equal(localTiming(state.self.playback, state.serverTime, 1).positionMs, 140_000);
  await call('/v1/playback', 'POST', { state: 'paused', updateTitle: true, track: { ...track, sourceUrl: 'https://music.youtube.com/watch?v=fixture0002' }, timing });
  state = await call('/v1/state'); assert.equal(state.self.playback.track.sourceUrl, track.sourceUrl); assert.equal(state.self.playback.timing, null, 'never attach a selected but unplayed song position to the last played track');
  await call('/v1/playback', 'POST', { state: 'playing', track, timing: { ...timing, positionMs: -1 } }, 400);
  await call('/v1/playback', 'POST', { state: 'playing', track }); assert.equal((await call('/v1/state')).self.playback.timing, null, 'older clients continue to work');
  await call('/v1/me', 'PATCH', { sharePlayback: false }); assert.equal((await call('/v1/state')).self.playback, null);
});
