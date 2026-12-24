import { positionAt } from './playback-timing.js';
import { musicItem, musicLink } from './music-protocol.js';

const SCOPES = 'user-read-playback-state user-modify-playback-state';
const encoded = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => encoded(crypto.getRandomValues(new Uint8Array(32)));
const canceled = () => new Error('Spotify 연결 정보가 변경됐어요. 다시 연결해 주세요.');
export class SpotifyClient {
  constructor({ storage, identity, fetch: request = globalThis.fetch, now = Date.now }) {
    Object.assign(this, { storage, identity, fetch: request.bind(globalThis), now });
    this.auth = {}; this.epoch = 0; this.cooldown = 0; this.writes = Promise.resolve();
  }
  async init() { this.auth = (await this.storage.get('spotifyAuth')).spotifyAuth || {}; }
  redirectURL() { return this.identity?.getRedirectURL('spotify') || ''; }
  view() { return { clientId: this.auth.clientId || '', authorized: Boolean(this.auth.refreshToken || this.auth.accessToken), redirectUrl: this.redirectURL() }; }
  save() {
    const value = { ...this.auth };
    this.writes = this.writes.catch(() => {}).then(() => this.storage.set({ spotifyAuth: value }));
    return this.writes;
  }
  async configure(value) {
    const clientId = String(value || '').trim();
    if (clientId && !/^[a-f0-9]{32}$/i.test(clientId)) throw new Error('Spotify Client ID는 32자리 영문·숫자 ID를 입력해 주세요.');
    if (clientId === this.auth.clientId) return;
    this.epoch++; this.auth = { clientId }; this.cooldown = 0; await this.save();
  }
  async disconnect() { this.epoch++; this.auth = { clientId: this.auth.clientId }; this.cooldown = 0; await this.save(); }
  async connect() {
    if (!this.auth.clientId) throw new Error('Client ID를 먼저 저장해 주세요.');
    if (this.connecting) throw new Error('Spotify 로그인 창이 이미 열려 있어요.');
    this.connecting = true;
    const epoch = ++this.epoch, clientId = this.auth.clientId, state = random(), verifier = random();
    try {
      const redirect = this.redirectURL();
      if (!redirect) throw new Error('Chrome 로그인 권한을 허용해 주세요.');
      const challenge = encoded(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      const url = new URL('https://accounts.spotify.com/authorize');
      url.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect,
        state, code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES }).toString();
      const result = await this.identity.launchWebAuthFlow({ url: url.href, interactive: true });
      if (epoch !== this.epoch) throw canceled();
      const callback = new URL(result), expected = new URL(redirect);
      if (callback.origin !== expected.origin || callback.pathname !== expected.pathname || callback.hash || callback.searchParams.get('state') !== state) throw new Error('Spotify 로그인 응답을 확인할 수 없어요. 다시 연결해 주세요.');
      if (callback.searchParams.has('error') || !callback.searchParams.get('code')) throw new Error('Spotify 로그인이 취소되었어요.');
      const auth = await this.exchange({ grant_type: 'authorization_code', client_id: clientId, code: callback.searchParams.get('code'), redirect_uri: redirect, code_verifier: verifier });
      if (epoch !== this.epoch) throw canceled();
      this.auth = { clientId, ...auth }; await this.save();
    } finally { this.connecting = false; }
  }
  async exchange(body) {
    const response = await this.fetch('https://accounts.spotify.com/api/token', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString(), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      const error = new Error(response.status === 400 ? 'Spotify 로그인이 만료됐어요. 다시 연결해 주세요.' : 'Spotify 로그인 서버에 연결할 수 없어요.');
      error.invalidAuth = response.status === 400; throw error;
    }
    const value = await response.json();
    if (!value.access_token || !Number.isFinite(value.expires_in) || value.expires_in <= 0) throw new Error('Spotify 로그인 응답이 올바르지 않아요.');
    if (value.scope && SCOPES.split(' ').some(scope => !value.scope.split(' ').includes(scope))) throw new Error('재생 정보와 제어 권한을 모두 허용해 주세요.');
    return { accessToken: value.access_token, ...(value.refresh_token ? { refreshToken: value.refresh_token } : {}), expiresAt: this.now() + value.expires_in * 1000 };
  }
  async access(force = false) {
    if (!force && this.auth.accessToken && this.auth.expiresAt > this.now() + 60_000) return this.auth.accessToken;
    if (!this.auth.refreshToken) throw new Error('Spotify 계정을 연결해 주세요.');
    const epoch = this.epoch;
    if (this.refreshing?.epoch === epoch) return this.refreshing.promise;
    const pending = { epoch };
    pending.promise = (async () => {
      try {
        const next = await this.exchange({ grant_type: 'refresh_token', refresh_token: this.auth.refreshToken, client_id: this.auth.clientId });
        if (this.epoch !== epoch) throw canceled();
        this.auth = { ...this.auth, ...next }; await this.save(); return this.auth.accessToken;
      } catch (error) {
        if (error.invalidAuth && this.epoch === epoch) await this.disconnect();
        throw error;
      } finally { if (this.refreshing === pending) this.refreshing = null; }
    })();
    this.refreshing = pending; return pending.promise;
  }
  async api(path, { method = 'GET', body, signal } = {}, retry = true) {
    if (!path.startsWith('/me/player') && !(method === 'GET' && /^\/search\?/.test(path))) throw new Error('허용되지 않은 Spotify 요청입니다.');
    if (this.cooldown > this.now()) throw new Error('Spotify 요청이 많아요. 잠시 후 다시 시도해 주세요.');
    const epoch = this.epoch, accessToken = await this.access();
    if (epoch !== this.epoch || signal?.aborted) throw canceled();
    const response = await this.fetch(`https://api.spotify.com/v1${path}`, { method,
      headers: { Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000) });
    if (epoch !== this.epoch) throw canceled();
    if (response.status === 401 && retry) { await this.access(true); return this.api(path, { method, body, signal }, false); }
    if (response.status === 401) { await this.disconnect(); throw new Error('Spotify 로그인이 만료됐어요. 다시 연결해 주세요.'); }
    if (response.status === 429) {
      const delay = Number(response.headers.get('Retry-After'));
      this.cooldown = this.now() + Math.min(86_400, Math.max(5, Number.isFinite(delay) ? delay : 30)) * 1000;
    }
    if (!response.ok) throw new Error(response.status === 403 ? 'Spotify 권한을 확인해 주세요. 앱 허용 사용자 등록이 필요하며 재생 제어에는 Premium이 필요해요.' :
      response.status === 404 ? 'Spotify 앱에서 음악을 먼저 재생해 주세요.' : response.status === 429 ? 'Spotify 요청이 많아요. 잠시 후 다시 시도해 주세요.' : 'Spotify 요청에 실패했어요. 재생 상태를 확인한 뒤 다시 눌러 주세요.');
    return response.status === 204 ? null : response.json();
  }
  async read() {
    const startedAt = this.now();
    const value = await this.api('/me/player');
    this.playback = value;
    if (!value?.device || value.device.is_private_session) return null;
    const item = value.item;
    let track = null;
    if (item?.type === 'track' && !item.is_local && /^[a-zA-Z0-9]{22}$/.test(item.id)) track = musicItem({
      title: item.name, artist: (item.artists || []).map(a => a.name).join(', '), sourceUrl: `https://open.spotify.com/track/${item.id}`, coverUrl: item.album?.images?.[0]?.url });
    const allowed = Boolean(track && value.device.id && !value.device.is_restricted);
    return { kind: 'app', provider: 'spotify', platform: 'spotify', documentId: value.device.id || 'read-only',
      timing: track && Number.isFinite(value.progress_ms) && item.duration_ms > 0 ? { positionMs: value.progress_ms, durationMs: item.duration_ms, rate: 1, sampledAt: (startedAt + this.now()) / 2 } : null,
      label: String(value.device.name || 'Spotify 재생 기기').slice(0, 120), state: track ? value.is_playing ? 'playing' : 'paused' : 'unknown', track,
      capabilities: { play: allowed, previous: allowed && !value.actions?.disallows?.skipping_prev, next: allowed && !value.actions?.disallows?.skipping_next, queue: allowed, sync: allowed } };
  }
  async device(expected, signal) {
    await this.read();
    const device = this.playback?.device;
    if (signal?.aborted || !expected || device?.id !== expected || device.is_private_session || device.is_restricted) throw new Error('Spotify 재생 기기가 변경되었거나 제어할 수 없어요. 다시 선택해 주세요.');
    return `device_id=${encodeURIComponent(device.id)}`;
  }
  async search(track, signal) {
    const query = new URLSearchParams({ q: `${String(track.title || '').slice(0, 200)} ${String(track.artist || '').slice(0, 200)}`.trim().slice(0, 250), type: 'track', limit: '10' });
    const response = await this.api(`/search?${query}`, { signal });
    return (response?.tracks?.items || []).slice(0, 10).flatMap(item => {
      if (item?.type !== 'track' || item.is_local || item.is_playable === false || !/^[A-Za-z0-9]{22}$/.test(item.id || '')) return [];
      try { return [{ ...musicItem({ type: 'track', title: item.name, artist: (item.artists || []).map(artist => artist.name).join(', '), sourceUrl: `https://open.spotify.com/track/${item.id}`, coverUrl: item.album?.images?.[0]?.url }), album: String(item.album?.name || '').slice(0, 200), durationMs: item.duration_ms }]; }
      catch { return []; }
    });
  }
  async control(action, expected, signal) {
    const query = await this.device(expected, signal);
    const actions = { play: ['play', 'PUT'], pause: ['pause', 'PUT'], previous: ['previous', 'POST'], next: ['next', 'POST'] };
    if (!actions[action]) throw new Error('지원하지 않는 Spotify 제어입니다.');
    const [path, method] = actions[action]; await this.api(`/me/player/${path}?${query}`, { method, signal });
    return { state: action === 'pause' ? 'paused' : 'playing' };
  }
  async queue(item, expected, signal) {
    const link = musicLink(item.sourceUrl, item.type);
    if (link.platform !== 'spotify' || link.type !== 'track') throw new Error('Spotify 앱에는 곡 단위로 추가할 수 있어요. 앨범은 Spotify에서 열어 주세요.');
    const query = await this.device(expected, signal);
    await this.api(`/me/player/queue?${query}&uri=${encodeURIComponent(`spotify:track:${link.id}`)}`, { method: 'POST', signal });
  }
  async follow(track, state, expected, signal, timing) {
    const link = musicLink(track.sourceUrl, 'track');
    if (link.platform !== 'spotify') throw new Error('Spotify 곡만 동기화할 수 있어요.');
    const query = await this.device(expected, signal);
    if (state !== 'playing' && this.playback.item?.id !== link.id) {
      await this.api(`/me/player/pause?${query}`, { method: 'PUT', signal }); return { waiting: true };
    }
    const changed = this.playback.item?.id !== link.id;
    const target = () => { const value = positionAt(timing, state, this.now()); return value == null ? null : Math.floor(Math.max(0, Math.min(timing.durationMs - 50, value))); };
    const position = target();
    await this.api(`/me/player/${state === 'playing' ? 'play' : 'pause'}?${query}`, { method: 'PUT', signal,
      ...(state === 'playing' && (changed || position != null) ? { body: { ...(changed ? { uris: [`spotify:track:${link.id}`] } : {}), ...(position != null ? { position_ms: position } : {}) } } : {}) });
    if (state === 'paused' && position != null) await this.api(`/me/player/seek?${query}&position_ms=${target()}`, { method: 'PUT', signal });
    // A 204 acknowledges the command, not the device's actual playback.
    return { ok: true, verifyPlayback: true, positionSynced: false };
  }
}
