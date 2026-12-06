import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../extension/source-controls.js', import.meta.url), 'utf8');

function fixture({ stuck = false, position = 0, readyAfter = 0, report = () => new Promise(() => {}) } = {}) {
  let time = 0, state = 'playing', track = 0, enabled = true;
  const clicks = [];
  const context = { Date: { now: () => time }, setTimeout(fn, ms) { time += ms; queueMicrotask(fn); } };
  vm.runInNewContext(source, context);
  const read = () => ({ state, track: { sourceUrl: `track-${track}` } });
  const buttons = () => Object.fromEntries(['play', 'previous', 'next'].map(action => [action, { enabled: enabled && time >= readyAfter, click() {
    clicks.push(action); if (stuck) return;
    if (action === 'play') state = state === 'playing' ? 'paused' : 'playing';
    else if (action === 'previous' && position > 3) position = 0;
    else track += action === 'next' ? 1 : -1;
  } }]));
  const control = context.SharflowerSourceControls({ read, buttons, usable: button => button?.enabled, position: () => position, report });
  let id = 0;
  return { clicks, read, control, send: (action, extra) => control({ commandId: `command-${++id}`, action, ...extra }), disable() { enabled = false; } };
}

test('local control completion ignores indefinitely pending state publication and duplicate IDs click exactly once', async () => {
  const f = fixture();
  const response = await f.send('pause', { commandId: 'same' });
  assert.equal(response.ok, true); assert.equal(response.state, 'paused');
  assert.equal((await f.send('pause', { commandId: 'same' })).ok, true);
  assert.deepEqual(f.clicks, ['play']);
  assert.equal((await f.send('play')).ok, true, 'publication cannot leave the source busy');
  assert.deepEqual(f.clicks, ['play', 'play']);
});

test('previous succeeds when it restarts the same song, including repeat input after restart', async () => {
  const f = fixture({ position: 20 });
  assert.equal((await f.send('previous')).ok, true);
  assert.equal(f.read().track.sourceUrl, 'track-0');
  assert.equal((await f.send('previous')).ok, true);
  assert.equal(f.read().track.sourceUrl, 'track--1');
});

test('queue ends, no-op skips and unchanged native state time out without locking future input', async () => {
  const f = fixture({ stuck: true });
  assert.equal((await f.send('next')).ok, false);
  assert.equal((await f.send('previous')).ok, false);
  assert.equal((await f.send('play')).ok, true, 'an already playing player needs no click and remains usable');
  assert.deepEqual(f.clicks, ['next', 'previous']);
});

test('unsupported input, disabled controls and mismatched track guards never click', async () => {
  const f = fixture();
  assert.equal((await f.send('toggle')).ok, false);
  assert.equal((await f.send('next', { commandId: '' })).ok, false);
  assert.equal((await f.send('next', { expectedUrl: 'stale' })).ok, false);
  f.disable(); assert.equal((await f.send('next')).ok, false);
  assert.equal(f.clicks.length, 0);
});


test('temporarily disabled native controls are awaited up to the readiness boundary', async () => {
  for (const delay of [200, 999, 1000, 1001]) {
    const f = fixture({ readyAfter: delay });
    assert.equal((await f.send('next')).ok, delay <= 1000);
    assert.equal(f.clicks.length, delay <= 1000 ? 1 : 0);
  }
});
