import test from 'node:test';
import assert from 'node:assert/strict';
import { AppPlayers } from '../extension/app-players.js';
function manager(saved = {}) {
  const sources = [], data = structuredClone(saved);
  const chrome = { runtime: { id: 'abcdefghijklmnopabcdefghijklmnop' }, permissions: { async contains() { return true; } },
    storage: { local: { async get() { return data; }, async set(value) { Object.assign(data, structuredClone(value)); } } } };
  const apps = new AppPlayers({ chrome, onSource: async (provider, source) => sources.push({ provider, source }) });
  return { apps, sources, data };
}
function close(apps) { for (const timer of Object.values(apps.timers)) clearTimeout(timer); apps.apple.close(); }
test('app integrations default off and expose no tokens to UI', async t => {
  const { apps } = manager(); t.after(() => close(apps));
  apps.spotify.read = () => { throw Error('must not poll an unconfigured account'); };
  apps.apple.read = () => { throw Error('must not start native automation before opt-in'); };
  await apps.init(); assert.equal(apps.view().spotify.authorized, false); assert.equal(apps.view().apple.enabled, false);
  apps.spotify.auth = { clientId: 'a'.repeat(32), accessToken: 'private', refreshToken: 'secret' };
  assert.doesNotMatch(JSON.stringify(apps.view()), /private|secret|accessToken|refreshToken/);
});
test('disconnect during a slow poll cannot restore stale playback or credentials', async t => {
  const { apps, sources, data } = manager(); t.after(() => close(apps));
  apps.spotify.auth = { clientId: 'a'.repeat(32), accessToken: 'private', expiresAt: 1e15 };
  let resolveRead; apps.spotify.read = () => new Promise(resolve => { resolveRead = resolve; });
  const read = apps.poll('spotify');
  while (!resolveRead) await new Promise(resolve => setImmediate(resolve));
  await apps.handle('SPOTIFY_DISCONNECT', {}); resolveRead({ track: { title: 'stale' } }); await read;
  assert.ok(sources.every(item => item.source === null)); assert.equal(data.spotifyAuth.accessToken, undefined);
});
test('automation denial stops native polling until explicit reconnect; country change is retained', async t => {
  const { apps, sources, data } = manager(); t.after(() => close(apps));
  apps.options.appleEnabled = true; let reads = 0;
  apps.apple.read = async () => { reads++; const error = Error('자동화 권한'); error.permissionDenied = true; throw error; };
  await apps.poll('apple'); await apps.poll('apple'); assert.equal(reads, 1); assert.equal(apps.appleDenied, true);
  apps.apple.read = async country => { reads++; assert.equal(country, 'us'); return { source: null, detail: '앱을 열어 주세요.' }; };
  await apps.handle('APPLE_APP_CONNECT', { country: 'US' }); assert.equal(reads, 2); assert.equal(data.appPlayers.appleCountry, 'us');
  assert.equal(sources.at(-1).source, null);
});
