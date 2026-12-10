import test from 'node:test';
import assert from 'node:assert/strict';
import { ListenAlong } from '../extension/listen-along.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
function harness(apply = async () => ({ ok: true })) {
  const context = { server: 'https://example.com', accountId: 'self', roomId: 'room', connected: true,
    members: [{ id: 'friend', displayName: '친구', online: true, sharePlayback: true,
      playback: { state: 'playing', track: { platform: 'youtube-music', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' } } }],
    source: { tabId: 1, documentId: 'doc', platform: 'youtube-music', sync: true } };
  const calls = [], saved = [], canceled = []; let count = 0;
  const follow = new ListenAlong({ getContext: () => context,
    apply: async job => { calls.push(job); return apply(job); }, cancel: job => canceled.push(job),
    persist: value => saved.push(value), id: () => `operation-${++count}` });
  const friend = context.members[0];
  return { context, friend, follow, calls, saved, canceled };
}

test('follow deduplicates reports and continuously follows track and play/pause changes', async () => {
  const { follow, friend, calls, saved } = harness();
  follow.start('friend'); await tick();
  assert.equal(follow.view().status, 'following'); assert.equal(calls.length, 1);
  follow.update(); follow.start('friend'); await tick(); assert.equal(calls.length, 1);
  friend.playback.state = 'paused'; follow.update(); await tick();
  friend.playback.track.sourceUrl = 'https://music.youtube.com/watch?v=fixture0002'; follow.update(); await tick();
  friend.playback.state = 'playing'; follow.update(); await tick();
  assert.deepEqual(calls.map(job => [job.track.sourceUrl.slice(-1), job.state]), [['1', 'playing'], ['1', 'paused'], ['2', 'paused'], ['2', 'playing']]);
  assert.equal(saved.at(-1).userId, 'friend');
  follow.stop(); assert.equal(saved.at(-1), null); assert.equal(follow.view().active, false);
});

test('rapid track changes cancel the active command and retain only the newest intent', async () => {
  const releases = [];
  const { follow, friend, calls, canceled } = harness(() => new Promise(resolve => releases.push(resolve)));
  follow.start('friend');
  for (const suffix of ['2', '3', '4']) {
    friend.playback.track.sourceUrl = `https://music.youtube.com/watch?v=fixture000${suffix}`; follow.update();
  }
  assert.equal(canceled.length, 1); assert.equal(calls[0].controller.signal.aborted, true);
  releases[0]({ ok: true }); await tick();
  assert.equal(calls.length, 2); assert.match(calls[1].track.sourceUrl, /4$/);
  releases[1]({ ok: true }); await tick();
  assert.equal(follow.view().status, 'following');
});

test('stop prevents late responses from reviving a session, and quick restart remains independent', async () => {
  const releases = [];
  const { follow, calls } = harness(() => new Promise(resolve => releases.push(resolve)));
  follow.start('friend'); follow.stop();
  releases[0]({ ok: true }); await tick();
  assert.equal(follow.view().active, false); assert.equal(follow.view().status, 'off');
  follow.start('friend'); const session = follow.session.id; follow.stop(); follow.start('friend');
  assert.notEqual(follow.session.id, session);
  releases[1]({ ok: true }); await tick();
  assert.equal(calls.length, 3); releases[2]({ ok: true }); await tick();
  assert.equal(follow.view().status, 'following');
});

test('unavailable, private, self, or different-platform friends cannot start following', () => {
  for (const change of [h => { h.context.connected = false; }, h => { h.context.roomId = null; },
    h => { h.friend.online = false; }, h => { h.friend.playback.track = null; },
    h => { h.friend.sharePlayback = false; },
    h => { h.context.source.sync = false; }, h => { h.context.source.platform = 'spotify'; }]) {
    const h = harness(); change(h); assert.throws(() => h.follow.start('friend'));
  }
  const h = harness(); assert.throws(() => h.follow.start('self')); assert.throws(() => h.follow.start('outsider'));
});

test('leaving the room, changing account, player tab, or platform stops following', async () => {
  for (const change of [h => { h.context.roomId = 'other'; }, h => { h.context.accountId = 'other'; },
    h => { h.context.server = 'https://other.com'; }, h => { h.context.source.tabId = 2; },
    h => { h.friend.playback.track.platform = 'spotify'; }]) {
    const h = harness(); h.follow.start('friend'); await tick(); change(h); h.follow.update();
    assert.equal(h.follow.view().active, false);
  }
});

test('offline or private target stops; transport loss waits without replaying stale commands', async () => {
  for (const change of [h => { h.friend.online = false; }, h => { h.friend.sharePlayback = false; }, h => { h.context.members = []; }]) {
    const h = harness(); h.follow.start('friend'); await tick(); change(h); h.follow.update();
    assert.equal(h.follow.view().active, false); assert.ok(h.follow.view().errorId);
  }
  const h = harness(); h.follow.start('friend'); await tick();
  h.context.connected = false; h.follow.update(); assert.equal(h.follow.view().status, 'waiting');
  h.friend.playback.state = 'paused'; h.follow.update(); assert.equal(h.calls.length, 1);
  h.context.connected = true; h.follow.update(); await tick();
  assert.equal(h.calls.length, 2); assert.equal(h.calls[1].state, 'paused');
  h.context.source.sync = false; h.follow.update(); assert.equal(h.follow.view().status, 'waiting');
  h.context.source.sync = true; h.follow.update(); await tick();
  assert.equal(h.follow.view().status, 'following'); assert.equal(h.calls.length, 3);
});

test('temporary unknown track waits, restores after reconnect, and native failure requires explicit restart', async () => {
  const h = harness(); h.follow.start('friend'); await tick();
  h.friend.playback.state = 'unknown'; h.follow.update(); assert.equal(h.follow.view().status, 'waiting');
  h.friend.playback.state = 'playing'; h.follow.update(); await tick(); assert.equal(h.follow.view().status, 'following');
  const saved = h.saved.at(-1); h.follow.stop(); h.follow.restore(saved); await tick();
  assert.equal(h.follow.view().active, true); assert.equal(h.follow.view().status, 'following');
  const failed = harness(async () => { throw new Error('native failed'); });
  failed.follow.start('friend'); await tick(); failed.follow.update(); await tick();
  assert.equal(failed.calls.length, 1); assert.equal(failed.follow.view().active, false); assert.equal(failed.follow.view().error, 'native failed');
});

test('initial paused different-track result remains waiting until the friend resumes', async () => {
  const h = harness(async job => ({ waiting: job.state === 'paused' }));
  h.friend.playback.state = 'paused'; h.follow.start('friend'); await tick();
  assert.equal(h.follow.view().status, 'waiting'); h.follow.update(); assert.equal(h.calls.length, 1);
  h.friend.playback.state = 'playing'; h.follow.update(); await tick(); assert.equal(h.follow.view().status, 'following');
});
test('an aborted unresponsive player cannot block the newest track or a restarted follow session', async () => {
  const h = harness(job => job.track.sourceUrl.endsWith('1') ? new Promise(() => {}) : Promise.resolve({ positionSynced: true }));
  h.follow.start('friend');
  h.friend.playback.track.sourceUrl = 'https://music.youtube.com/watch?v=fixture0002'; h.follow.update(); await tick();
  assert.equal(h.calls.length, 2); assert.equal(h.follow.view().status, 'following');
  assert.equal(h.follow.view().positionSynced, true); h.follow.stop();
});
