import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileAutosave } from '../extension/profile-autosave.js';

test('profile edits debounce and save only the latest name without a save button', async () => {
  const calls = [], draft = new ProfileAutosave({ values: { displayName: 'Original' }, delay: 5, save: async body => calls.push(body) });
  for (const name of ['N', 'Ne', 'New']) draft.set('displayName', name);
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.deepEqual(calls, [{ displayName: 'New' }]); assert.equal(draft.pending.size, 0);
});

test('a slow save never overwrites later name/photo edits, and writes remain serial', async () => {
  const calls = []; let release, inFlight = 0, maximum = 0;
  const draft = new ProfileAutosave({ values: { displayName: 'Original', avatarUrl: '' }, delay: 5000, save: async body => {
    calls.push(body); inFlight++; maximum = Math.max(maximum, inFlight);
    if (calls.length === 1) await new Promise(resolve => { release = resolve; });
    inFlight--;
  } });
  draft.set('displayName', 'First'); const saving = draft.flush();
  draft.set('displayName', 'Latest'); draft.set('avatarUrl', 'data:image/webp;base64,new', true);
  draft.sync({ displayName: 'stale snapshot', avatarUrl: '' });
  assert.equal(draft.values.displayName, 'Latest');
  release(); await saving;
  assert.deepEqual(calls, [{ displayName: 'First' }, { displayName: 'Latest', avatarUrl: 'data:image/webp;base64,new' }]);
  assert.equal(maximum, 1); assert.equal(draft.pending.size, 0);
});

test('failed autosaves preserve edits for retry and never submit empty names', async () => {
  let fail = true; const calls = [];
  const draft = new ProfileAutosave({ values: { displayName: 'Original' }, delay: 5000, save: async body => {
    if (fail) throw new Error('offline'); calls.push(body);
  } });
  draft.set('displayName', 'Saved later'); await draft.flush();
  assert.equal(draft.error, 'offline'); assert.equal(draft.pending.size, 1);
  fail = false; await draft.flush();
  assert.deepEqual(calls, [{ displayName: 'Saved later' }]);
  draft.set('displayName', '   '); await draft.flush();
  assert.equal(calls.length, 1); assert.match(draft.error, /1~30/);
  draft.set('displayName', 'Recovered'); await draft.flush(); assert.equal(calls.at(-1).displayName, 'Recovered');
});

test('navigation flushes a pending edit, while account changes cancel an unsent edit', async () => {
  let current = true; const calls = [];
  const draft = new ProfileAutosave({ values: { displayName: 'Original' }, delay: 5000, isCurrent: () => current, save: async body => calls.push(body) });
  draft.set('displayName', 'Before closing'); await draft.flush();
  assert.deepEqual(calls, [{ displayName: 'Before closing' }]);
  draft.set('displayName', 'Wrong account'); current = false; await draft.flush();
  assert.equal(calls.length, 1); assert.equal(draft.pending.size, 0);
});
