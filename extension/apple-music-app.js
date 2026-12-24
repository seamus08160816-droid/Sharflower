import { musicItem, musicLink, safeImage } from './music-protocol.js';
export const NATIVE_HOST = 'com.sharflower.apple_music';
const normalize = text => String(text || '').normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]/gu, '');
const albumName = value => normalize(String(value || '').replace(/\s+[-–—]\s+(?:Single|EP)$/i, ''));
const catalogKey = (country, m) => JSON.stringify([country, m.title, m.artist, m.album, m.duration]);
const identity = m => JSON.stringify([m.persistentId, m.title, m.artist, m.album]);
// Library persistent IDs identify the current track locally. Only Apple URLs can leave the device.
function catalogMatches(metadata, results) {
  const matches = new Map(), choices = new Map();
  for (const item of results || []) {
    if (item?.kind !== 'song' || !/^\d{1,20}$/.test(String(item.trackId))) continue;
    const title = normalize(item.trackName) === normalize(metadata.title);
    const artist = normalize(item.artistName) === normalize(metadata.artist);
    const album = !metadata.album || albumName(item.collectionName) === albumName(metadata.album);
    const length = metadata.duration > 0 && Number.isFinite(item.trackTimeMillis) && Math.abs(item.trackTimeMillis / 1000 - metadata.duration) <= 3;
    if (!(title && artist || length && (title || artist))) continue;
    try {
      const link = musicLink(item.trackViewUrl, 'track');
      if (link.platform !== 'apple-music' || link.id !== String(item.trackId)) continue;
      const coverUrl = safeImage(item.artworkUrl100) || safeImage(item.artworkUrl60) || safeImage(item.artworkUrl30);
      const track = musicItem({ title: item.trackName, artist: item.artistName, sourceUrl: link.sourceUrl, coverUrl });
      choices.set(link.sourceUrl, { ...track, album: String(item.collectionName || '').slice(0, 200) });
      if (title && artist && album && length) matches.set(link.sourceUrl, { ...track, title: metadata.title, artist: metadata.artist });
    } catch { /* Catalog results without a public song link cannot be shared. */ }
  }
  return { track: matches.size === 1 ? [...matches.values()][0] : null, choices: [...choices.values()].slice(0, 5) };
}
export function matchAppleTrack(metadata, results) { return catalogMatches(metadata, results).track; }
export class AppleMusicApp {
  constructor({ runtime, fetch: request = globalThis.fetch, now = Date.now }) {
    Object.assign(this, { runtime, fetch: request.bind(globalThis), now }); this.pending = new Map(); this.cache = new Map(); this.nextSearch = 0;
  }
  close() {
    this.current = null;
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
    const key = catalogKey(country, metadata);
    const cached = this.cache.get(key);
    if (cached?.until > this.now()) return cached.track;
    if (this.now() < this.nextSearch) return null;
    this.nextSearch = this.now() + 3500;
    const url = new URL('https://itunes.apple.com/search');
    url.search = new URLSearchParams({ term: `${metadata.artist} ${metadata.title}`.slice(0, 400), entity: 'song', media: 'music', country, limit: '25' }).toString();
    const signal = AbortSignal.timeout(7000);
    const search = async () => {
      const response = await this.fetch(url.href, { signal, credentials: 'omit' });
      if (!response.ok) throw new Error('Apple Music 곡 링크를 확인할 수 없어요.');
      const { results } = await response.json();
      if (!Array.isArray(results)) throw new Error('Apple Music 검색 응답을 확인할 수 없어요.');
      return results;
    };
    let results = await search();
    // The Korean iTunes store can return an empty song catalog. Never use a
    // fallback to override a conflicting result or invent a Korean catalog ID.
    if (country === 'kr' && !results.length) {
      this.nextSearch = this.now() + 7000;
      url.searchParams.set('country', 'us');
      results = await search();
    }
    const { track, choices } = catalogMatches(metadata, results);
    this.cache.set(key, { track, choices, until: this.now() + (track ? 86_400_000 : 300_000) });
    if (this.cache.size > 100) this.cache.delete(this.cache.keys().next().value);
    return track;
  }
  async read(country = 'kr') {
    const status = await this.request('status');
    if (status.protocol !== 1) throw new Error('Apple Music 보조 프로그램을 최신 버전으로 설치해 주세요.');
    if (!status.running) return { source: null, detail: 'Mac에서 Apple Music 앱을 열어 주세요.' };
    const metadata = await this.request('read', { session: status.session });
    if (!metadata.title) return { source: null, detail: 'Apple Music 앱에서 음악을 재생해 주세요.' };
    const key = JSON.stringify([status.session, identity(metadata)]);
    if (key !== this.current?.key) this.current = { key, id: crypto.randomUUID(), cover: '', retryAt: 0 };
    const current = this.current;
    const artwork = async () => {
      if (!status.artwork || current.cover || this.now() < current.retryAt) return;
      current.retryAt = this.now() + 30_000;
      const picture = await this.request('artwork', { session: status.session });
      if (identity(picture) === identity(metadata)) current.cover = safeImage(picture.coverUrl, false, true);
    };
    let track = null, catalogError = false;
    const picture = artwork().catch(() => {});
    try { track = await this.resolve(metadata, country); }
    catch { catalogError = true; }
    await picture;
    const latest = await this.request('read', { session: status.session });
    if (identity(latest) !== identity(metadata) || current !== this.current) return { source: null, detail: '곡이 변경되어 재생 정보를 다시 확인하고 있어요.' };
    const cached = this.cache.get(catalogKey(country, metadata));
    const choices = !track && cached?.until > this.now() ? cached.choices : [];
    const commonCover = choices.length && choices.every(item => item.coverUrl === choices[0].coverUrl &&
      normalize(item.artist) === normalize(metadata.artist) && albumName(item.album) === albumName(metadata.album)) ? choices[0].coverUrl : '';
    metadata.state = latest.state;
    const description = [metadata.title, metadata.artist].filter(Boolean).join(' · ');
    const reason = catalogError ? '곡 링크 검색에 실패해 다시 시도 중이에요.' : '일치하는 곡 링크를 찾지 못했어요.';
    return { detail: track ? description : `${description} · ${reason} 곡명을 눌러 추천 링크를 지정할 수 있어요.`,
      source: { kind: 'app', provider: 'apple-music', platform: 'apple-music', documentId: String(status.session),
        timing: track && Number.isFinite(latest.position) && latest.duration > 0 ? { positionMs: latest.position * 1000, durationMs: latest.duration * 1000, rate: 1, sampledAt: Date.now() } : null,
        nativeTrackId: metadata.persistentId, label: 'Mac Apple Music', track, state: metadata.state,
        localTitle: track ? '' : String(metadata.title).slice(0, 200),
        appleDisplay: { id: current.id, title: String(metadata.title).slice(0, 200), artist: String(metadata.artist || '').slice(0, 200),
          coverUrl: current.cover || track?.coverUrl || commonCover, choices },
        capabilities: { play: true, previous: true, next: true, queue: false, sync: false },
        queueReason: 'Mac Apple Music 앱의 대기열 추가는 지원되지 않아요. Apple Music 웹 플레이어를 이용해 주세요.' } };
  }
  async control(action, source, signal) {
    const result = await this.request('control', { action, session: Number(source.documentId) }, signal);
    return { state: result.state };
  }
  async focus(source) { await this.request('focus', { session: Number(source.documentId) }); }
}
