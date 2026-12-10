import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';

const song = (title = 'First song', id = 'abcdefghijk') => ({ type: 'track', title, artist: 'Artist', sourceUrl: `https://music.youtube.com/watch?v=${id}`, coverUrl: '' });
async function fixture(t, options = {}) {
  const app = createApp(options); await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(() => app.close());
  async function api(path, token, method = 'GET', body) {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  }
  async function user(name) {
    const result = await api('/v1/session', null, 'POST', { displayName: name }); assert.equal(result.status, 201); return result.data;
  }
  async function socket(user) {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/realtime');
    ws.snapshots = []; ws.on('message', data => { const message = JSON.parse(data); if (message.type === 'snapshot') ws.snapshots.push(message.data); });
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    ws.send(JSON.stringify({ type: 'auth', token: user.token }));
    ws.waitFor = async predicate => {
      const until = Date.now() + 3000;
      while (Date.now() < until) {
        const found = ws.snapshots.find(predicate); if (found) return found;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.fail('Expected a matching real-time snapshot');
    };
    await ws.waitFor(s => s.self?.id === user.state.self.id); return ws;
  }
  return { app, base, api, user, socket };
}

test('a recommendation is persistent and broadcasts to every room member, including later arrivals', async t => {
  const f = await fixture(t); const alice = await f.user('Alice'); const bob = await f.user('Bob'); const carol = await f.user('Carol');
  const room = await f.api('/v1/rooms', alice.token, 'POST', { name: 'Music room', password: 'secret-room', requestId: 'room-create-1' });
  assert.equal(room.status, 201);
  assert.equal((await f.api('/v1/rooms/join', bob.token, 'POST', { code: room.data.room.code, password: 'secret-room' })).status, 200);
  const a = await f.socket(alice); const b = await f.socket(bob);
  await f.api('/v1/me', alice.token, 'PATCH', { sharePlayback: true });
  await f.api('/v1/playback', alice.token, 'POST', { state: 'playing', track: song() });
  const rec = await f.api('/v1/recommendations', alice.token, 'POST', { item: song('Recommendation', 'lmnopqrstuv'), requestId: 'recommend-1' });
  assert.equal(rec.status, 201);
  for (const ws of [a, b]) {
    const state = await ws.waitFor(s => s.members.some(m => m.id === alice.state.self.id && m.recommendation?.id === rec.data.id));
    const member = state.members.find(m => m.id === alice.state.self.id);
    assert.equal(member.playback.track.title, 'First song');
    assert.equal(member.recommendation.item.title, 'Recommendation');
  }
  await f.api('/v1/rooms/join', carol.token, 'POST', { code: room.data.room.code, password: 'secret-room' });
  const late = await f.api('/v1/state', carol.token);
  assert.equal(late.data.members.find(m => m.id === alice.state.self.id).recommendation.id, rec.data.id);
  const history = await f.api(`/v1/profiles/${alice.state.self.id}`, carol.token);
  assert.equal(history.data.history.length, 1);
  const selected = await f.api('/v1/recommendations', alice.token, 'POST', { item: song(), recipientIds: [bob.state.self.id], requestId: 'recommend-2' });
  assert.equal(selected.status, 400);
});

test('room passwords, owner permissions, and membership revocation are enforced by the server', async t => {
  const f = await fixture(t); const owner = await f.user('Owner'); const guest = await f.user('Guest'); const outsider = await f.user('Outsider');
  const created = await f.api('/v1/rooms', owner.token, 'POST', { name: 'Private', password: 'my-password', requestId: 'room-private' });
  assert.equal(created.status, 201);
  const stored = f.app.db.prepare('SELECT password_hash FROM rooms').get().password_hash;
  assert.notEqual(stored, 'my-password'); assert.match(stored, /^[a-f0-9]+:[a-f0-9]+$/);
  assert.equal(JSON.stringify(created.data).includes('password_hash'), false);
  assert.equal(JSON.stringify(created.data).includes('my-password'), false);
  assert.equal((await f.api('/v1/rooms/join', guest.token, 'POST', { code: created.data.room.code, password: 'wrong' })).status, 403);
  assert.equal((await f.api(`/v1/profiles/${owner.state.self.id}`, guest.token)).status, 403);
  await f.api('/v1/rooms/join', guest.token, 'POST', { code: created.data.room.code, password: 'my-password' });
  assert.equal((await f.api('/v1/rooms/current', guest.token, 'PATCH', { password: '' })).status, 403);
  await f.api('/v1/rooms/current', owner.token, 'PATCH', { password: 'new-password' });
  assert.equal((await f.api('/v1/state', guest.token)).data.room.id, created.data.room.id);
  assert.equal((await f.api('/v1/rooms/join', outsider.token, 'POST', { code: created.data.room.code, password: 'my-password' })).status, 403);
  assert.equal((await f.api('/v1/rooms/join', outsider.token, 'POST', { code: created.data.room.code, password: 'new-password' })).status, 200);
  await f.api('/v1/rooms/leave', guest.token, 'POST', {});
  assert.equal((await f.api(`/v1/profiles/${owner.state.self.id}`, guest.token)).status, 403);
  await f.api('/v1/rooms/leave', owner.token, 'POST', {});
  assert.equal((await f.api('/v1/state', outsider.token)).data.room, null);
});

test('playing and paused states preserve the last actually played song, sharing off removes it', async t => {
  let now = Date.now(); const f = await fixture(t, { clock: () => now }); const user = await f.user('Music');
  assert.equal(user.state.self.sharePlayback, true, 'new accounts share playback by default');
  await f.api('/v1/playback', user.token, 'POST', { state: 'playing', track: song('Actually played') });
  await f.api('/v1/playback', user.token, 'POST', { state: 'paused', updateTitle: true, track: song('Selected but never played', 'lmnopqrstuv') });
  let state = (await f.api('/v1/state', user.token)).data;
  assert.equal(state.self.playback.track.title, 'Actually played'); assert.equal(state.self.playback.state, 'paused');
  await f.api('/v1/playback', user.token, 'POST', { state: 'paused', updateTitle: true, track: { ...song('言語を変更した曲名'), artist: 'Unrelated artist' } });
  state = (await f.api('/v1/state', user.token)).data;
  assert.equal(state.self.playback.track.title, '言語を変更した曲名', 'language changes update the same last played song while paused');
  assert.equal(state.self.playback.track.artist, 'Artist', 'a paused metadata update only changes the title');
  assert.equal(state.self.playback.state, 'paused');
  now += 66_000; state = (await f.api('/v1/state', user.token)).data;
  assert.equal(state.self.playback.state, 'unknown');
  await f.api('/v1/me', user.token, 'PATCH', { sharePlayback: false });
  await f.api('/v1/playback', user.token, 'POST', { state: 'playing', track: song() });
  assert.equal((await f.api('/v1/state', user.token)).data.self.playback, null);
});

test('recommendation updates keep history, clear does not resurrect an old recommendation, retries are deduplicated', async t => {
  const f = await fixture(t); const owner = await f.user('Owner');
  await f.api('/v1/rooms', owner.token, 'POST', { name: 'Room', requestId: 'room-open-1' });
  const first = await f.api('/v1/recommendations', owner.token, 'POST', { item: song('Old recommendation'), requestId: 'recommend-old' });
  const second = await f.api('/v1/recommendations', owner.token, 'POST', { item: song('New recommendation'), requestId: 'recommend-new' });
  const retry = await f.api('/v1/recommendations', owner.token, 'POST', { item: song('New recommendation'), requestId: 'recommend-new' });
  assert.equal(retry.data.id, second.data.id);
  const history = (await f.api(`/v1/profiles/${owner.state.self.id}`, owner.token)).data.history;
  assert.equal(history.length, 2);
  await f.api(`/v1/recommendations/${second.data.id}`, owner.token, 'DELETE');
  assert.equal((await f.api('/v1/state', owner.token)).data.self.recommendation, null);
  const after = (await f.api(`/v1/profiles/${owner.state.self.id}`, owner.token)).data.history;
  assert.equal(after.length, 2);
  assert.ok(after.some(entry => entry.id === first.data.id));
});

test('tokens and untrusted URLs/origins cannot bypass sharing boundaries', async t => {
  const f = await fixture(t); const owner = await f.user('Owner');
  assert.equal((await f.api('/v1/state')).status, 401);
  const origin = await fetch(f.base + '/v1/state', { headers: { Origin: 'https://untrusted.example', Authorization: `Bearer ${owner.token}` } });
  assert.equal(origin.status, 403);
  await f.api('/v1/rooms', owner.token, 'POST', { name: 'Room', requestId: 'room-security' });
  const rejected = await f.api('/v1/recommendations', owner.token, 'POST', { item: { ...song(), sourceUrl: 'javascript:alert(1)' }, requestId: 'recommend-invalid' });
  assert.equal(rejected.status, 400);
  assert.equal(f.app.db.prepare('SELECT count(*) AS n FROM recommendations').get().n, 0);
  assert.equal((await f.api('/v1/rooms', owner.token, 'POST', { name: 'Other', requestId: 'room-second' })).status, 201);
});

test('atelier shares paused edits and authentic cover bytes, clears stop/offline and refuses recommendation links', async t => {
  let now = Date.now(); const f = await fixture(t, { clock: () => now });
  const a = await f.user('Atelier sender'), b = await f.user('Atelier receiver');
  const socket = await f.socket(a); t.after(() => socket.terminate());
  const room = (await f.api('/v1/rooms', a.token, 'POST', { name: 'Atelier room', requestId: crypto.randomUUID() })).data;
  await f.api('/v1/rooms/join', b.token, 'POST', { code: room.room.code });
  const track = JSON.parse(readFileSync(new URL('./fixtures/atelier/playing.json', import.meta.url))).data.track;
  const post = value => f.api('/v1/playback', a.token, 'POST', { updateMetadata: true, ...value });
  const shared = async () => (await f.api('/v1/state', b.token)).data.members.find(member => member.id === a.state.self.id).playback;
  assert.equal((await post({ state: 'paused', track })).status, 200); assert.deepEqual((await shared()).track, track);
  const edited = { ...track, title: '  Edited title  ', artist: '', album: 'Edited album', albumArtist: '', coverUrl: '', artworkHash: '' };
  await post({ state: 'paused', track: edited }); assert.deepEqual((await shared()).track, edited);
  assert.equal((await post({ state: 'playing', track: { ...track, artworkHash: '0'.repeat(64) } })).status, 400);
  assert.equal((await f.api('/v1/recommendations', a.token, 'POST', { item: track, requestId: crypto.randomUUID() })).status, 400);
  await post({ state: 'stopped', track: null }); assert.equal((await shared()).track, null);
  await post({ state: 'paused', track }); now += 66_000; assert.equal((await shared()).track, null, 'offline local artwork never becomes a last-played public track');
});
