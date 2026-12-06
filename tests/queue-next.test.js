import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { queueNextInPage } from '../extension/queue-next.js';

function fixture({ wrapped = false } = {}) {
  const current = 'abcdefghijk'; const target = 'lmnopqrstuv';
  const render = (id, selected = false) => wrapped ? { playlistPanelVideoWrapperRenderer: { primaryRenderer: { playlistPanelVideoRenderer: { videoId: id, selected } } } } : { playlistPanelVideoRenderer: { videoId: id, selected } };
  const renderer = item => item.playlistPanelVideoRenderer || item.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer;
  const state = { items: [render(current, true), render('12345678901')], nextQueueItemId: 3, queueContextParams: 'context' };
  const calls = []; const actions = [];
  let playingId = current;
  const app = { networkManager: { async fetch(path, data) { calls.push({ path, data }); return { queueDatas: [{ content: render(target, true) }] }; } } };
  const queue = { queue: { store: { store: { getState: () => ({ queue: state }) } } }, dispatch(action) { actions.push(action); state.items.splice(action.payload.index, 0, ...action.payload.items); } };
  const context = { window: {}, location: { origin: 'https://music.youtube.com' }, setTimeout, clearTimeout, structuredClone,
    document: { querySelector(selector) { return selector === 'ytmusic-app' ? app : selector === '#movie_player' ? { getVideoData: () => ({ video_id: playingId }) } : queue; } } };
  const run = (id = target, expectedId = current) => vm.runInNewContext(`(${queueNextInPage.toString()})(${JSON.stringify(id)}, ${JSON.stringify(expectedId)})`, context);
  return { state, target, current, calls, actions, app, context, renderer, run, changeSong() { playingId = '12345678901'; } };
}

test('queue insertion adds one song immediately after the current item and keeps playback selected', async () => {
  for (const wrapped of [false, true]) {
    const f = fixture({ wrapped });
    assert.equal((await f.run()).ok, true);
    assert.deepEqual(f.state.items.map(f.renderer).map(item => item.videoId), [f.current, f.target, '12345678901']);
    assert.equal(f.renderer(f.state.items[0]).selected, true);
    assert.equal(f.renderer(f.state.items[1]).selected, false);
    assert.equal(f.calls.length, 1); assert.equal(f.actions.length, 1);
    assert.equal(f.calls[0].data.queueInsertPosition, 'INSERT_AFTER_CURRENT_VIDEO');
    assert.equal(f.context.window.__sharflowerQueueBusy, false);
  }
});

test('missing support, invalid links and unavailable songs never change the queue', async () => {
  const f = fixture();
  assert.equal((await f.run('invalid')).ok, false);
  f.app.networkManager.fetch = async () => ({ queueDatas: [] });
  assert.equal((await f.run()).ok, false);
  f.app.networkManager = null;
  assert.equal((await f.run()).ok, false);
  assert.equal(f.actions.length, 0);
  assert.equal(f.state.items.length, 2);
});

test('a track change during lookup aborts insertion and duplicate requests are blocked', async () => {
  const f = fixture();
  let finish;
  f.app.networkManager.fetch = () => new Promise(resolve => { finish = resolve; });
  const pending = f.run();
  assert.equal((await f.run()).ok, false);
  f.changeSong(); finish({ queueDatas: [{ content: { playlistPanelVideoRenderer: { videoId: f.target } } }] });
  assert.equal((await pending).ok, false);
  assert.equal(f.actions.length, 0);
  assert.equal(f.context.window.__sharflowerQueueBusy, false);
});

test('a timed out lookup cannot insert later or retry itself', async () => {
  const f = fixture();
  let finish; let expire;
  f.app.networkManager.fetch = () => new Promise(resolve => { finish = resolve; });
  f.context.setTimeout = callback => { expire = callback; return 1; };
  f.context.clearTimeout = () => {};
  const pending = f.run(); expire();
  assert.equal((await pending).ok, false);
  finish({ queueDatas: [{ content: { playlistPanelVideoRenderer: { videoId: f.target } } }] });
  await Promise.resolve();
  assert.equal(f.actions.length, 0);
  assert.equal(f.context.window.__sharflowerQueueBusy, false);
});

test('YouTube Music album insertion preserves album order after the currently playing song', async () => {
  const f = fixture();
  f.app.networkManager.fetch = async (_path, data) => {
    assert.equal(data.playlistId, 'OLAK5uy_example_album');
    return { queueDatas: ['lmnopqrstuv', 'ZYXWVUTSRQP'].map(videoId => ({ content: { playlistPanelVideoRenderer: { videoId, selected: true } } })) };
  };
  const result = await vm.runInNewContext(`(${queueNextInPage.toString()})('OLAK5uy_example_album','${f.current}','album')`, f.context);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(f.state.items.map(f.renderer).map(item => item.videoId), [f.current, 'lmnopqrstuv', 'ZYXWVUTSRQP', '12345678901']);
  assert.equal(f.renderer(f.state.items[0]).selected, true);
});
