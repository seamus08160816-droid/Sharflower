import test from 'node:test';
import assert from 'node:assert/strict';
import { rankTrackCandidates } from '../extension/track-matching.js';
import { ListenAlong } from '../extension/listen-along.js';

const apple = (id = '123456789', patch = {}) => ({ title: 'A Song', artist: 'Artist', album: 'Album', durationMs: 180_000, sourceUrl: `https://music.apple.com/kr/song/${id}`, ...patch });
const original = { title: 'A Song', artist: 'Artist', platform: 'youtube-music', sourceUrl: 'https://music.youtube.com/watch?v=fixture0001' };
const timing = { positionMs: 10_000, durationMs: 180_000, rate: 1, sampledAt: 100_000 };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('only one exact recording with matching duration is selected automatically', () => {
  assert.equal(rankTrackCandidates(original, timing, [apple()], 'apple-music').track.sourceUrl, apple().sourceUrl);
  assert.equal(rankTrackCandidates(original, timing, [apple('1'), apple('2')], 'apple-music').track, null);
  for (const patch of [{ artist: 'Other artist' }, { durationMs: null }, { durationMs: 190_000 }, { title: 'A Song (Live)' }]) {
    assert.equal(rankTrackCandidates(original, timing, [apple('1', patch)], 'apple-music').track, null);
  }
  assert.equal(rankTrackCandidates(original, null, [apple()], 'apple-music').track, null);
  assert.equal(rankTrackCandidates(original, timing, [{ ...apple(), sourceUrl: 'https://evil.test/song/1' }, { ...apple(), sourceUrl: 'https://open.spotify.com/album/0000000000000000000001' }], 'apple-music').candidates.length, 0);
  const youtube = { ...original, durationMs: 180_000 };
  assert.equal(rankTrackCandidates(apple(), timing, [youtube], 'youtube-music').track, null, 'unidentified music videos require a choice');
  assert.ok(rankTrackCandidates(apple(), timing, [{ ...youtube, officialAudio: true }], 'youtube-music').track);
});

function setup(resolveTrack = async () => ({ candidates: [apple()] })) {
  let now = 100_000, sequence = 0;
  const context = { server: 'https://room.test', accountId: 'self', roomId: 'room', connected: true,
    members: [{ id: 'friend', online: true, sharePlayback: true, displayName: 'Friend', playback: { track: { ...original }, state: 'playing', timing: { ...timing } } }],
    source: { tabId: 1, documentId: 'doc', platform: 'apple-music', sync: true, state: 'playing', track: { ...apple('5'), platform: 'apple-music' }, timing: { ...timing } } };
  const calls = [], lookups = [], saved = [];
  const follow = new ListenAlong({ getContext: () => context, now: () => now, id: () => `test-operation-${++sequence}`,
    resolveTrack: async job => { lookups.push(job); return resolveTrack(job); }, apply: async job => { calls.push(job); return { positionSynced: Boolean(job.timing) }; }, persist: value => saved.push(structuredClone(value)) });
  return { context, friend: context.members[0], follow, calls, lookups, saved, advance: value => { now += value; } };
}

test('cross-platform follow resolves once, reuses the mapping for pause/seek, repairs target drift and restores saved choices', async () => {
  const h = setup(); h.follow.start('friend'); await tick();
  assert.equal(h.follow.view().status, 'following'); assert.equal(h.follow.view().crossPlatform, true);
  assert.equal(h.calls[0].track.sourceUrl, apple().sourceUrl); assert.equal(h.calls[0].originalTrack.sourceUrl, original.sourceUrl);
  assert.equal(h.calls[0].timing.positionMs, timing.positionMs);
  h.friend.playback.state = 'paused'; h.follow.update(); await tick();
  assert.equal(h.lookups.length, 1); assert.equal(h.calls.at(-1).state, 'paused');
  h.friend.playback.timing.positionMs = 50_000; h.follow.update(); await tick(); assert.equal(h.calls.at(-1).timing.positionMs, 50_000);
  h.advance(11_000); h.context.source.track = { ...apple(), platform: 'apple-music' }; h.context.source.timing = { ...timing, positionMs: 1000, sampledAt: 111_000 };
  h.follow.update(); await tick(); assert.equal(h.calls.length, 4, 'drift compares the matched target URI instead of the original URI');
  const saved = h.saved.at(-1); h.follow.stop(); h.follow.restore(saved); await tick();
  assert.equal(h.follow.view().status, 'following'); assert.equal(h.lookups.length, 1); h.follow.stop();
});

test('ambiguous results wait for a guarded choice and do not operate the player', async () => {
  const h = setup(async () => ({ candidates: [apple('1'), apple('2')] })); h.follow.start('friend'); await tick();
  assert.equal(h.follow.view().status, 'needs-match'); assert.equal(h.calls.length, 0);
  const match = h.follow.view().match;
  assert.throws(() => h.follow.selectMatch({ requestId: 'stale', sourceUrl: apple('1').sourceUrl }));
  assert.throws(() => h.follow.selectMatch({ requestId: match.requestId, sourceUrl: 'https://evil.test' }));
  h.friend.playback.state = 'paused'; h.friend.playback.timing.positionMs = 40_000; h.follow.update();
  assert.equal(h.lookups.length, 1, 'progress and pause cannot restart an unresolved search');
  h.follow.selectMatch({ requestId: match.requestId, sourceUrl: apple('2').sourceUrl }); await tick();
  assert.equal(h.calls[0].state, 'paused'); assert.equal(h.calls[0].timing.positionMs, 40_000); assert.equal(h.calls[0].track.sourceUrl, apple('2').sourceUrl);
  h.follow.stop();
});

test('a new friend track invalidates the old choice; current-track fallback is explicit and version mismatch disables time alignment', async () => {
  const h = setup(async () => ({ candidates: [] })); h.follow.start('friend'); await tick(); const old = h.follow.view().match;
  h.friend.playback.track.sourceUrl = 'https://music.youtube.com/watch?v=fixture0002'; h.follow.update(); await tick();
  assert.throws(() => h.follow.selectMatch({ requestId: old.requestId, sourceUrl: h.context.source.track.sourceUrl, useCurrent: true }));
  h.context.source.track.title = 'A Song (Live)';
  const match = h.follow.view().match;
  h.follow.selectMatch({ requestId: match.requestId, sourceUrl: h.context.source.track.sourceUrl, useCurrent: true }); await tick();
  assert.equal(h.calls[0].timing, null); assert.equal(h.follow.view().positionSynced, false); assert.match(h.follow.view().timingReason, /버전/); h.follow.stop();
});

test('late searches after stop cannot show a choice or start playback; manual retry is bounded to the current request', async () => {
  let release; const h = setup(() => new Promise(resolve => { release = resolve; }));
  h.follow.start('friend'); await tick(); h.follow.stop(); release({ candidates: [apple()] }); await tick();
  assert.equal(h.calls.length, 0); assert.equal(h.follow.view().match, null);
  const retry = setup(async () => ({ candidates: [] })); retry.follow.start('friend'); await tick();
  const first = retry.follow.view().match; retry.follow.retryMatch(first.requestId); await tick();
  assert.equal(retry.lookups.length, 2); assert.notEqual(retry.follow.view().match.requestId, first.requestId); retry.follow.stop();
});
test('missing candidate duration waits for a choice and aligns once the actual target duration becomes available', async () => {
  const h = setup(async () => ({ candidates: [apple('1', { durationMs: null })] })); h.follow.start('friend'); await tick();
  h.follow.selectMatch({ requestId: h.follow.view().match.requestId, sourceUrl: apple('1').sourceUrl }); await tick();
  assert.equal(h.calls[0].timing, null);
  h.context.source.track = { ...apple('1'), platform: 'apple-music' }; h.context.source.timing = { ...timing };
  h.follow.update(); await tick(); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].timing.positionMs, 10_000);
  h.follow.update(); await tick(); assert.equal(h.calls.length, 2, 'the same recovered duration never creates a seek loop'); h.follow.stop();
});
test('an unresolved choice becomes available again after transport or player recovery without repeating the search', async () => {
  const h = setup(async () => ({ candidates: [] })); h.follow.start('friend'); await tick(); const requestId = h.follow.view().match.requestId;
  h.context.connected = false; h.follow.update(); assert.equal(h.follow.view().status, 'waiting');
  h.context.connected = true; h.follow.update(); assert.equal(h.follow.view().status, 'needs-match'); assert.equal(h.follow.view().match.requestId, requestId);
  h.context.source.sync = false; h.follow.update(); assert.equal(h.follow.view().status, 'waiting');
  h.context.source.sync = true; h.follow.update(); assert.equal(h.follow.view().status, 'needs-match'); assert.equal(h.lookups.length, 1); h.follow.stop();
});
