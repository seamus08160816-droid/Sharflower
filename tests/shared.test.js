import test from 'node:test';
import assert from 'node:assert/strict';
import { musicItem, safeImage, visibleMembers } from '../extension/shared.js';

test('music URLs are canonicalized and unsafe links/images are rejected', () => {
  const item = musicItem({ title: 'Track', sourceUrl: 'https://www.youtube.com/watch?v=abcdefghijk&tracking=secret#time' });
  assert.equal(item.sourceUrl, 'https://music.youtube.com/watch?v=abcdefghijk');
  for (const url of ['javascript:alert(1)', 'https://music.youtube.com.evil.test/watch?v=abcdefghijk', 'http://music.youtube.com/watch?v=abcdefghijk', 'https://music.youtube.com/watch?v=short']) {
    assert.throws(() => musicItem({ title: 'Track', sourceUrl: url }));
  }
  assert.equal(safeImage('https://tracker.test/photo.png'), '');
  assert.equal(safeImage('data:image/svg+xml;base64,AA==', true), '');
});
test('offline hiding is separate from paused playback and never filters self controls', () => {
  const paused = { id: 'paused', online: true, joinedAt: 1, playback: { state: 'paused' } };
  const offline = { id: 'offline', online: false, joinedAt: 2 };
  const state = { connected: true, settings: { hideOfflineUsers: true }, self: { id: 'self' }, members: [paused, offline, { id: 'self' }] };
  assert.deepEqual(visibleMembers(state).map(x => x.id), ['paused']);
  state.connected = false; assert.deepEqual(visibleMembers(state), []);
  state.settings.hideOfflineUsers = false; assert.equal(visibleMembers(state).length, 2);
});
test('inactive hiding and offline hiding are independent and apply before display limits', () => {
  const state = { connected: true, self: { id: 'self' }, settings: { hideInactiveUsers: true }, members: [
    { id: 'paused', online: true, joinedAt: 1, playback: { state: 'paused' } },
    { id: 'playing', online: true, joinedAt: 2, playback: { state: 'playing' } },
    { id: 'unknown', online: false, joinedAt: 3 }, { id: 'stopped', online: true, joinedAt: 4, playback: { state: 'stopped' } }, { id: 'self' }
  ] };
  assert.deepEqual(visibleMembers(state).map(member => member.id), ['playing']);
  state.settings.hideInactiveUsers = false; state.settings.hideOfflineUsers = true;
  assert.deepEqual(visibleMembers(state).map(member => member.id), ['paused', 'playing', 'stopped']);
  state.settings.hideInactiveUsers = true;
  assert.deepEqual(visibleMembers(state).map(member => member.id), ['playing']);
});
