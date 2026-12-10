import { musicItem, verifyMusicArtwork } from './music-protocol.js';
import { playbackTiming, positionAt } from './playback-timing.js';
export const ATELIER_NATIVE_HOST = 'com.atelier.sharflower';
const failure = (code, message) => Object.assign(new Error(message), { code });
export class AtelierApp {
  constructor({ runtime, now = Date.now }) {
    this.runtime = runtime; this.now = now; this.pending = new Map(); this.epoch = 0; this.reloadRequired = false;
  }
  close() {
    this.epoch++; this.session = null; this.revision = -1; this.artwork = null;
    const port = this.port; this.port = null; port?.disconnect();
    for (const item of this.pending.values()) { clearTimeout(item.timer); item.cleanup(); item.reject(failure('disconnected', 'atelier 연결이 종료됐어요.')); }
    this.pending.clear(); this.published = null;
  }
  request(command, values = {}, signal) {
    if (signal?.aborted) return Promise.reject(failure('cancelled', '취소된 atelier 요청입니다.'));
    if (!this.port) {
      if (typeof this.runtime.connectNative !== 'function') {
        this.reloadRequired = true;
        return Promise.reject(failure('reload_required', 'Chrome 권한 승인 후 확장을 새로고침하거나 Chrome을 다시 시작해 주세요.'));
      }
      this.reloadRequired = false;
      const port = this.runtime.connectNative(ATELIER_NATIVE_HOST); this.port = port;
      port.onMessage.addListener(message => {
        if (this.port !== port) return;
        const item = this.pending.get(message?.id); if (!item) return;
        if (new TextEncoder().encode(JSON.stringify(message)).length > 262_144) { this.close(); return; }
        this.pending.delete(message.id); clearTimeout(item.timer); item.cleanup();
        if (message.ok === true) item.resolve(message.data);
        else item.reject(failure(message.error?.code || 'native_error', message.error?.message || 'atelier 응답을 확인할 수 없어요.'));
      });
      port.onDisconnect.addListener(() => {
        void this.runtime.lastError;
        if (this.port !== port) return;
        this.epoch++; this.session = null; this.revision = -1; this.artwork = null;
        this.port = null; this.published = null;
        for (const item of this.pending.values()) { clearTimeout(item.timer); item.cleanup(); item.reject(failure('disconnected', 'atelier 설정에서 이 확장 ID를 등록하고 연결을 켜 주세요.')); }
        this.pending.clear();
      });
    }
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); cleanup(); reject(failure('timeout', 'atelier 응답이 늦어요. 앱이 실행 중인지 확인해 주세요.')); this.close(); }, 5000);
      const abort = () => { this.pending.delete(id); clearTimeout(timer); cleanup(); reject(failure('cancelled', '취소된 atelier 요청입니다.')); this.close(); };
      const cleanup = () => signal?.removeEventListener('abort', abort);
      this.pending.set(id, { resolve, reject, timer, cleanup }); signal?.addEventListener('abort', abort, { once: true });
      try { this.port.postMessage({ id, command, ...values }); } catch (error) { this.pending.delete(id); clearTimeout(timer); cleanup(); reject(error); this.close(); }
    });
  }
  async read() {
    const epoch = this.epoch;
    const status = await this.request('status');
    if (status?.protocol !== 1 || status.provider !== 'atelier' || typeof status.running !== 'boolean' || status.capabilities?.read !== true) throw failure('protocol', 'atelier 0.9.14 이상으로 업데이트해 주세요.');
    if (!status.running) { this.session = null; this.revision = -1; return { source: null, detail: 'atelier를 열어 주세요.' }; }
    if (!/^[a-f0-9]{32}$/.test(status.session || '')) throw failure('protocol', 'atelier 연결 세션을 확인할 수 없어요.');
    const value = await this.request('read', { session: status.session });
    if (value?.protocol !== 1 || value.provider !== 'atelier' || value.session !== status.session || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      !Number.isFinite(value.sampledAt) || this.now() - value.sampledAt > 10_000 || value.sampledAt - this.now() > 1000 || !['playing','paused','stopped'].includes(value.state)) throw failure('protocol', 'atelier 재생 정보가 올바르지 않아요.');
    if (epoch !== this.epoch) throw failure('disconnected', 'atelier 연결이 변경됐어요.');
    if (this.session === value.session && value.revision < this.revision) throw failure('stale_snapshot', '이전 atelier 재생 정보는 공유하지 않아요.');
    if (value.state === 'stopped') {
      if (value.track !== null || value.positionMs !== 0 || value.durationMs !== 0 || value.rate !== 1) throw failure('protocol', 'atelier 정지 상태가 올바르지 않아요.');
      this.session = value.session; this.revision = value.revision;
      return { source: null, detail: 'atelier에서 음악을 재생해 주세요.' };
    }
    if (!value.track || value.track.platform !== 'atelier' || !/^[a-f0-9]{64}$/.test(value.track.id || '') || value.track.type !== 'track' || !Number.isSafeInteger(value.positionMs) || value.positionMs < 0 ||
      !Number.isSafeInteger(value.durationMs) || value.durationMs < 0 || value.positionMs > value.durationMs || value.rate !== 1) throw failure('protocol', 'atelier 곡 정보를 확인해 주세요.');
    const track = musicItem(value.track);
    if (track.platform !== 'atelier') throw failure('protocol', 'atelier 곡의 출처를 확인해 주세요.');
    if (track.coverUrl && (this.artwork?.coverUrl !== track.coverUrl || this.artwork?.hash !== track.artworkHash)) { await verifyMusicArtwork(track); if (epoch !== this.epoch) throw failure('disconnected', 'atelier 연결이 변경됐어요.'); this.artwork = { coverUrl: track.coverUrl, hash: track.artworkHash }; }
    if (epoch !== this.epoch) throw failure('disconnected', 'atelier 연결이 변경됐어요.');
    this.session = value.session; this.revision = value.revision;
    let timing = null;
    try { timing = { ...playbackTiming({ positionMs: value.positionMs, durationMs: value.durationMs, rate: 1 }), sampledAt: value.sampledAt }; } catch { /* Longer-than-one-day local audio still shares metadata and artwork. */ }
    return { detail: track.title + (track.artist ? ' · ' + track.artist : ''), source: {
      kind: 'app', provider: 'atelier', platform: 'atelier', documentId: status.session, nativeRevision: value.revision,
      label: 'atelier', track, state: value.state, timing,
      capabilities: { play: true, previous: true, next: true, queue: false, sync: false },
      queueReason: 'atelier는 현재 곡 정보와 커버를 공유해요. 친구 로컬 곡 재생·대기열 추가·동기화는 지원하지 않아요.'
    } };
  }
  shouldPublish(source) {
    const now = this.now(), last = this.published;
    const key = source ? JSON.stringify([source.documentId,source.nativeRevision,source.state]) : 'stopped';
    const expected = last?.source ? positionAt(last.source.timing,last.source.state,now) : null;
    const actual = source ? positionAt(source.timing,source.state,now) : null;
    const changed = !last || last.key !== key || now-last.at >= 5000 || expected != null && actual != null && Math.abs(expected-actual)>1250;
    if (changed) this.published = { key, at: now, source };
    return changed;
  }
  async control(action, source, signal) {
    if (!['play','pause','previous','next'].includes(action)) throw failure('unsupported_action','지원하지 않는 atelier 제어입니다.');
    const result = await this.request('control',{ action, session: source.documentId },signal);
    if (result?.session !== source.documentId || !['playing','paused','stopped'].includes(result.state) || !Number.isSafeInteger(result.positionMs) || result.positionMs < 0) throw failure('protocol', 'atelier 제어 응답이 올바르지 않아요.');
    return { state: result.state };
  }
  async focus(source) { const value = await this.request('focus',{ session: source.documentId }); if (value?.focused !== true) throw failure('protocol', 'atelier 창을 열지 못했어요.'); return value; }
}
