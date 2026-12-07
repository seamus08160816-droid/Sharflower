import test from 'node:test';
import assert from 'node:assert/strict';
import { playbackTiming, outgoingTiming, localTiming, positionAt } from '../extension/playback-timing.js';
import { ListenAlong } from '../extension/listen-along.js';
const sample = (positionMs = 10_000, sampledAt = 100_000) => ({ positionMs, durationMs: 300_000, rate: 1, sampledAt });
const tick = () => new Promise(resolve => setImmediate(resolve));
test('timeline compensates report age and network transit without comparing peer wall clocks', () => {
  const outgoing = outgoingTiming({ state: 'playing', timing: sample() }, 105_000, 100);
  assert.equal(outgoing.positionMs, 15_100);
  const timing = localTiming({ state: 'playing', timing: outgoing, receivedAt: 9_000_000 }, 9_003_000, 800_000, 100);
  assert.equal(timing.positionMs, 18_200); assert.equal(positionAt(timing, 'playing', 802_000), 20_200);
  assert.equal(positionAt(timing, 'paused', 802_000), 18_200);
  assert.equal(localTiming({ state: 'paused', timing: outgoing, receivedAt: 9_000_000 }, 9_003_000, 800_000, 100).positionMs, 15_100);
  assert.equal(outgoingTiming({ state: 'playing', timing: sample() }, 166_000), null, 'expired source positions are not advertised as fresh');
  assert.equal(localTiming({ state: 'playing', timing: outgoing, receivedAt: 1000 }, 70_000, 800_000), null);
});
test('invalid timing, live durations and track-end projection cannot seek outside the song', () => {
  for (const bad of [NaN, -1, Infinity, '12']) assert.throws(() => playbackTiming({ ...sample(), positionMs: bad }));
  assert.throws(() => playbackTiming({ ...sample(), durationMs: 0 })); assert.throws(() => playbackTiming({ ...sample(), rate: 100 }));
  assert.equal(positionAt({ ...sample(299_000), rate: 2 }, 'playing', 102_000), 300_000);
  assert.equal(outgoingTiming({ state: 'unknown', timing: sample() }, 102_000).positionMs, 10_000);
});
test('follow aligns initially and after seeks, deduplicates normal progress and repairs only large fresh drift', async () => {
  let now = 100_000; const calls = [];
  const friend = { id: 'friend', online: true, playback: { state: 'playing', timing: sample(), track: { platform: 'youtube-music', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' } } };
  const context = { accountId: 'self', roomId: 'room', server: 'https://room.test', connected: true, members: [friend],
    source: { tabId: 1, platform: 'youtube-music', sync: true, state: 'playing', track: friend.playback.track, timing: sample() } };
  const follow = new ListenAlong({ now: () => now, getContext: () => context, apply: async job => { calls.push(job); return { positionSynced: true }; } });
  follow.start('friend'); await tick(); assert.equal(calls[0].timing.positionMs, 10_000); assert.equal(follow.view().positionSynced, true);
  now += 5000; friend.playback.timing = sample(15_000, now); follow.update(); await tick(); assert.equal(calls.length, 1);
  friend.playback.timing = sample(80_000, now); follow.update(); await tick(); assert.equal(calls.length, 2, 'friend scrubbing triggers another alignment');
  friend.playback.state = 'paused'; follow.update(); await tick(); assert.equal(calls.length, 3);
  now += 5000; friend.playback.timing = sample(80_000, now); follow.update(); await tick(); assert.equal(calls.length, 3, 'paused positions never advance');
  now += 6000; context.source.timing = sample(10_000, now); follow.update(); await tick(); assert.equal(calls.length, 4, 'fresh large drift is repaired after the cooldown');
  follow.update(); await tick(); assert.equal(calls.length, 4, 'no repeated seek loop from the same sample');
  follow.stop(); friend.playback.timing = sample(200_000, now); follow.update(); assert.equal(calls.length, 4);
});
