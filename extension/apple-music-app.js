import { musicItem } from './music-protocol.js';
export const NATIVE_HOST = 'com.sharflower.apple_music';
const normalize = text => String(text || '').normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]/gu, '');
// Only publish an unambiguous catalog match. Library persistent IDs are not Apple Music IDs.
export function matchAppleTrack(metadata, results) {
  const matches = new Map();
  for (const item of results || []) {
    if (item.kind !== 'song' || !/^\d{1,20}$/.test(String(item.trackId)) ||
      normalize(item.trackName) !== normalize(metadata.title) || normalize(item.artistName) !== normalize(metadata.artist) ||
      metadata.album && normalize(item.collectionName) !== normalize(metadata.album) ||
      !(metadata.duration > 0) || !Number.isFinite(item.trackTimeMillis) || Math.abs(item.trackTimeMillis / 1000 - metadata.duration) > 3) continue;
    try {
      const track = musicItem({ title: metadata.title, artist: metadata.artist, sourceUrl: item.trackViewUrl, coverUrl: item.artworkUrl100 });
      if (track.platform === 'apple-music' && track.type === 'track') matches.set(track.sourceUrl, track);
    } catch { /* Catalog results without a public song link cannot be shared. */ }
  }
  return matches.size === 1 ? [...matches.values()][0] : null;
}
export class AppleMusicApp {
  constructor({ runtime, fetch: request = globalThis.fetch, now = Date.now }) {
    Object.assign(this, { runtime, fetch: request, now }); this.pending = new Map(); this.cache = new Map(); this.nextSearch = 0;
  }
  close() {
    const port = this.port; this.port = null; port?.disconnect();
    for (const item of this.pending.values()) { clearTimeout(item.timer); item.cleanup?.(); item.reject(new Error('Apple Music 보조 프로그램 연결이 종료됐어요.')); }
    this.pending.clear();
  }
  request(command, values = {}, signal) {
    if (signal?.aborted) return Promise.reject(new Error('취소된 Apple Music 요청입니다.'));
    if (!this.port) {
      const port = this.runtime.connectNative(NATIVE_HOST); this.port = port;
      port.onMessage.addListener(message => {
        const item = this.pending.get(message.id); if (!item) return;
        this.pending.delete(message.id); clearTimeout(item.timer); item.cleanup?.();
        if (message.ok) item.resolve(message.data);
        else { const error = new Error(message.error || 'Apple Music 앱에 연결할 수 없어요.'); error.permissionDenied = message.code === -1743; item.reject(error); }
      });
      port.onDisconnect.addListener(() => {
        // Read lastError to acknowledge Chrome's native host error; never expose arbitrary native stderr.
        void this.runtime.lastError;
        if (this.port !== port) return;
        this.port = null;
        for (const item of this.pending.values()) { clearTimeout(item.timer); item.cleanup?.(); item.reject(new Error('보조 프로그램을 설치하고 확장 프로그램 ID를 등록해 주세요.')); }
        this.pending.clear();
      });
    }
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { const item = this.pending.get(id); this.pending.delete(id); item?.cleanup(); reject(new Error('Apple Music 응답이 늦어요. Mac의 자동화 권한을 확인해 주세요.')); this.close(); }, 12_000);
      const abort = () => { this.pending.delete(id); clearTimeout(timer); cleanup(); reject(new Error('취소된 Apple Music 요청입니다.')); this.close(); };
      const cleanup = () => signal?.removeEventListener('abort', abort);
      this.pending.set(id, { timer, resolve, reject, cleanup });
      signal?.addEventListener('abort', abort, { once: true });
      try { this.port.postMessage({ id, command, ...values }); }
      catch (error) { this.pending.delete(id); clearTimeout(timer); cleanup(); reject(error); }
    });
  }
  async resolve(metadata, country) {
    if (!metadata.title || !metadata.artist) return null;
    const key = JSON.stringify([country, metadata.title, metadata.artist, metadata.album, metadata.duration]);
    const cached = this.cache.get(key);
    if (cached?.until > this.now()) return cached.track;
    if (this.now() < this.nextSearch) return null;
    this.nextSearch = this.now() + 3500;
    const url = new URL('https://itunes.apple.com/search');
    url.search = new URLSearchParams({ term: `${metadata.artist} ${metadata.title}`.slice(0, 400), entity: 'song', media: 'music', country, limit: '25' }).toString();
    const response = await this.fetch(url.href, { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('Apple Music 곡 링크를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.');
    const track = matchAppleTrack(metadata, (await response.json()).results);
    this.cache.set(key, { track, until: this.now() + (track ? 86_400_000 : 300_000) });
    if (this.cache.size > 100) this.cache.delete(this.cache.keys().next().value);
    return track;
  }
  async read(country = 'kr') {
    const status = await this.request('status');
    if (status.protocol !== 1) throw new Error('Apple Music 보조 프로그램을 최신 버전으로 설치해 주세요.');
    if (!status.running) return { source: null, detail: 'Mac에서 Apple Music 앱을 열어 주세요.' };
    const metadata = await this.request('read', { session: status.session });
    if (!metadata.title) return { source: null, detail: 'Apple Music 앱에서 음악을 재생해 주세요.' };
    const track = await this.resolve(metadata, country);
    const latest = await this.request('read', { session: status.session });
    if (latest.persistentId !== metadata.persistentId || latest.title !== metadata.title || latest.artist !== metadata.artist) return { source: null, detail: '곡이 변경되어 재생 정보를 다시 확인하고 있어요.' };
    metadata.state = latest.state;
    return { detail: track ? `${metadata.title} · ${metadata.artist}` : '카탈로그에서 정확히 일치하는 곡을 찾지 못했어요. 기본 재생 제어만 사용할 수 있어요.',
      source: { kind: 'app', provider: 'apple-music', platform: 'apple-music', documentId: String(status.session),
        timing: track && Number.isFinite(latest.position) && latest.duration > 0 ? { positionMs: latest.position * 1000, durationMs: latest.duration * 1000, rate: 1, sampledAt: Date.now() } : null,
        nativeTrackId: metadata.persistentId, label: 'Mac Apple Music', track, state: track ? metadata.state : 'unknown',
        capabilities: { play: true, previous: true, next: true, queue: false, sync: false },
        queueReason: 'Mac Apple Music 앱의 대기열 추가는 지원되지 않아요. Apple Music 웹 플레이어를 이용해 주세요.' } };
  }
  async control(action, source, signal) {
    const result = await this.request('control', { action, session: Number(source.documentId) }, signal);
    return { state: result.state };
  }
  async focus(source) { await this.request('focus', { session: Number(source.documentId) }); }
}
