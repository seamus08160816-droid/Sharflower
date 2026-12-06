import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { createSongTitles, titleFromPage } from '../extension/song-titles.js';

const track = { type: 'track', title: '기존 곡명', artist: 'Artist', sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' };
const page = (title, id = 'abcdefghijk') => `<meta content='https://music.youtube.com/watch?v=${id}' property='og:url'><meta property="og:title" content="${title}">`;

test('localized metadata decodes titles and verifies the exact song instead of accepting generic/error pages', () => {
  assert.equal(titleFromPage(page('&quot;봄&quot; &amp; &#x65e5;&#26412; &amp;lt;'), 'abcdefghijk'), '"봄" & 日本 &lt;');
  assert.equal(titleFromPage(page('Other song', 'lmnopqrstuv'), 'abcdefghijk'), null);
  assert.equal(titleFromPage('<title>YouTube Music</title>', 'abcdefghijk'), null);
  assert.equal(titleFromPage(page('  '), 'abcdefghijk'), null);
  assert.equal(titleFromPage(page('a'.repeat(250)), 'abcdefghijk').length, 200);
  assert.equal(titleFromPage(page('Wrong host').replace('music.youtube.com', 'music.youtube.com.evil.test'), 'abcdefghijk'), null);
});

test('title lookup is nonblocking, coalesces requests, caches per language, and preserves original metadata', async () => {
  const requests = []; const changes = [];
  const titles = createSongTitles({
    fetchPage(url, options) { return new Promise(resolve => requests.push({ url, options, resolve })); },
    onChange(language) { changes.push(language); }
  });
  assert.equal(titles.get(track, 'auto'), track);
  assert.equal(titles.get(track, 'ko'), track);
  assert.equal(titles.get(track, 'ko'), track);
  await setImmediate();
  assert.equal(requests.length, 1);
  assert.equal(new URL(requests[0].url).searchParams.get('hl'), 'ko');
  assert.equal(requests[0].options.credentials, 'omit');
  assert.equal(requests[0].options.redirect, 'error');
  requests[0].resolve(new Response(page('한국어 제목')));
  await setImmediate();
  assert.equal(titles.get(track, 'ko').title, '한국어 제목');
  assert.equal(titles.get(track, 'ko').artist, track.artist);
  assert.equal(titles.get(track, 'auto'), track);
  assert.equal(track.title, '기존 곡명');
  assert.deepEqual(changes, ['ko']);
  assert.equal(requests.length, 1);

  titles.get(track, 'en'); titles.get(track, 'ja');
  await setImmediate();
  assert.equal(requests.length, 3);
  requests[2].resolve(new Response(page('日本語の曲名')));
  await setImmediate();
  requests[1].resolve(new Response(page('English title')));
  await setImmediate();
  assert.equal(titles.get(track, 'ja').title, '日本語の曲名', 'a late response for another language cannot overwrite the selection');
  assert.equal(titles.get(track, 'en').title, 'English title');
  assert.equal(titles.get(track, 'ko').title, '한국어 제목');
});

test('missing metadata, HTTP and network errors retain the original title and retry after a cooldown', async () => {
  for (const response of [() => new Response(page('Wrong song', 'lmnopqrstuv')), () => new Response('', { status: 429 }), () => { throw new Error('offline'); }]) {
    let calls = 0; let clock = 0;
    const titles = createSongTitles({ fetchPage() { calls++; return response(); }, now: () => clock });
    titles.get(track, 'en');
    await setImmediate();
    assert.equal(titles.get(track, 'en'), track);
    assert.equal(calls, 1);
    clock = 60_001;
    titles.get(track, 'en');
    await setImmediate();
    assert.equal(calls, 2);
  }
});

test('default language, unsupported languages, albums and invalid URLs do not trigger requests', async () => {
  let calls = 0;
  const titles = createSongTitles({ fetchPage() { calls++; return new Response(''); } });
  for (const language of ['auto', 'fr', '__proto__', undefined]) assert.equal(titles.get(track, language), track);
  for (const item of [null, { ...track, type: 'album' }, { ...track, sourceUrl: 'https://evil.test/watch?v=abcdefghijk' }]) assert.equal(titles.get(item, 'ja'), item);
  await setImmediate();
  assert.equal(calls, 0);
});
