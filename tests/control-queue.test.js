import test from 'node:test';
import assert from 'node:assert/strict';
import { ControlQueue } from '../extension/control-queue.js';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

test('control queue accepts exactly 16 inputs, preserves order, and rejects overflow without affecting accepted commands', async () => {
  const queue = new ControlQueue(), gate = deferred(), order = [];
  const requests = Array.from({ length: 16 }, (_, n) => queue.enqueue('player', async () => { if (n === 0) await gate.promise; order.push(n); return n; }));
  await assert.rejects(queue.enqueue('player', () => assert.fail('overflow must not execute')), /입력이 많아요/);
  gate.resolve();
  assert.deepEqual(await Promise.all(requests), Array.from({ length: 16 }, (_, n) => n));
  assert.deepEqual(order, Array.from({ length: 16 }, (_, n) => n));
  assert.equal(await queue.enqueue('player', () => 17), 17, 'the queue remains usable after the boundary');
});

test('a failed command discards only its remaining burst and a fresh click can recover', async () => {
  const queue = new ControlQueue(), gate = deferred(), calls = [];
  const requests = [queue.enqueue('a', async () => { await gate.promise; throw new Error('player unavailable'); }),
    queue.enqueue('a', () => calls.push('must not replay')), queue.enqueue('b', () => calls.push('other player'))];
  const results = Promise.allSettled(requests); gate.resolve();
  assert.deepEqual((await results).map(item => item.status), ['rejected', 'rejected', 'fulfilled']);
  assert.deepEqual(calls, ['other player']);
  await queue.enqueue('a', () => calls.push('recovered'));
  assert.deepEqual(calls, ['other player', 'recovered']);
});

test('commands expire at the age boundary and never run later when the native player recovers', async () => {
  for (const age of [99, 100, 101]) {
    let now = 0, executed = false;
    const queue = new ControlQueue({ maxAge: 100, now: () => now }), gate = deferred();
    const first = queue.enqueue('a', () => gate.promise);
    const next = queue.enqueue('b', () => { executed = true; });
    const result = Promise.allSettled([first, next]); now = age; gate.resolve();
    assert.equal((await result)[1].status, age < 100 ? 'fulfilled' : 'rejected');
    assert.equal(executed, age < 100);
  }
});

test('a hung transport times out, aborts a delayed dispatch, clears the burst and releases the queue', async () => {
  const queue = new ControlQueue({ timeout: 20 }), gate = deferred();
  let signal, clicks = 0;
  const requests = [queue.enqueue('a', async abort => { signal = abort; await gate.promise; if (!abort.aborted) clicks++; }),
    queue.enqueue('a', () => clicks++)];
  const results = await Promise.allSettled(requests);
  assert.ok(results.every(result => result.status === 'rejected'));
  assert.equal(signal.aborted, true); gate.resolve(); await Promise.resolve();
  assert.equal(clicks, 0, 'a late callback does not issue an old click');
  await queue.enqueue('a', () => clicks++);
  assert.equal(clicks, 1);
});
