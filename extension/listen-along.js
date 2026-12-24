import { positionAt } from './playback-timing.js';
import { canMatchPlatforms, candidateItem, matchKey, matchingDuration, rankTrackCandidates, sameRecordingVersion, searchTerms } from './track-matching.js';
import { musicLink } from './music-protocol.js';

// Apple Music can report the same catalog ID under a different storefront.
function sameTrack(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  try {
    const left = musicLink(a, 'track'), right = musicLink(b, 'track');
    return left.platform === right.platform && left.id === right.id;
  } catch { return false; }
}
export class ListenAlong {
  constructor({ getContext, apply, resolveTrack = null, cancel = () => {}, persist = () => {}, onChange = () => {}, id = () => crypto.randomUUID(), now = Date.now }) {
    Object.assign(this, { getContext, apply, resolveTrack, cancel, persist, onChange, id, now });
    this.status = 'off'; this.error = ''; this.canceling = Promise.resolve();
  }
  view() {
    return { active: Boolean(this.session), userId: this.session?.userId, displayName: this.session?.displayName,
      roomId: this.session?.roomId, platform: this.session?.platform, crossPlatform: Boolean(this.session?.crossPlatform),
      match: this.selection || null, matchedTrack: this.matched?.track || null, timingReason: this.timingReason || '',
      positionSynced: Boolean(this.positionSynced), status: this.status, error: this.error, errorId: this.errorId, errorAt: this.errorAt };
  }
  changed() { this.onChange(this.view()); }
  start(userId) {
    const context = this.getContext(), friend = context.members?.find(member => member.id === userId);
    if (!context.connected || !context.accountId || !context.roomId || !friend?.online || friend.sharePlayback === false || !friend.playback?.track || friend.id === context.accountId) throw new Error('같은 방에서 곡을 공유 중인 친구를 선택해 주세요.');
    if (!context.source?.sync || context.source.platform !== friend.playback.track.platform && !(this.resolveTrack && canMatchPlatforms(friend.playback.track.platform, context.source.platform))) throw new Error('동기화를 지원하는 음악 플레이어를 먼저 연결해 주세요.');
    if (this.session?.userId === userId && this.session.roomId === context.roomId && this.session.sourceTabId === context.source.tabId) return this.view();
    this.stop();
    this.session = { id: this.id(), userId, displayName: friend.displayName, roomId: context.roomId, server: context.server,
      accountId: context.accountId, platform: context.source.platform, sourceTabId: context.source.tabId,
      crossPlatform: context.source.platform !== friend.playback.track.platform, matches: [] };
    this.observedTiming = null; this.observedSignature = null; this.positionSynced = false; this.appliedAt = 0;
    this.applied = null; this.status = 'syncing'; this.error = ''; this.errorId = null;
    this.persist(this.session); this.changed(); this.update(); return this.view();
  }
  restore(session) {
    if (!session?.id || !session.userId || !session.sourceTabId) return;
    this.session = session; this.status = 'waiting'; this.applied = null; this.update();
  }
  abortCurrent() {
    if (!this.current || this.current.controller.signal.aborted) return;
    this.current.controller.abort();
    this.canceling = Promise.resolve(this.cancel(this.current)).catch(() => {});
  }
  stop(reason = '') {
    this.searchState = null; this.repairs = 0;
    this.abortCurrent(); this.session = null; this.pending = null; this.applied = null; this.selection = null; this.matched = null; this.timingReason = ''; this.observedTiming = null; this.positionSynced = false; this.status = 'off';
    this.error = reason; this.errorId = reason ? this.id() : null;
    this.errorAt = reason ? Date.now() : null;
    this.persist(null); this.changed(); return this.view();
  }
  update(manualChoice = false) {
    const session = this.session; if (!session) return;
    const context = this.getContext();
    if (context.server !== session.server || context.accountId !== session.accountId || context.roomId !== session.roomId) { this.stop(); return; }
    if (!context.connected || !context.source) {
      this.abortCurrent(); this.pending = null; this.applied = null; this.positionSynced = false;
      if (this.status !== 'waiting') { this.status = 'waiting'; this.changed(); }
      return;
    }
    const friend = context.members?.find(member => member.id === session.userId);
    if (!friend?.online || friend.sharePlayback === false) { this.stop('친구의 재생 정보를 볼 수 없어 동기화를 중지했어요.'); return; }
    if (!friend.playback?.track || !['playing', 'paused', 'stopped'].includes(friend.playback.state)) {
      this.abortCurrent(); this.pending = null; this.applied = null; this.positionSynced = false;
      if (this.status !== 'waiting') { this.status = 'waiting'; this.changed(); }
      return;
    }
    if (context.source.tabId !== session.sourceTabId || context.source.platform !== session.platform ||
      friend.playback.track.platform !== session.platform && !(this.resolveTrack && canMatchPlatforms(friend.playback.track.platform, session.platform))) { this.stop('동기화할 수 없는 음악 플랫폼으로 변경되었어요.'); return; }
    if (!context.source.sync) {
      this.abortCurrent(); this.pending = null; this.applied = null; this.positionSynced = false;
      if (this.status !== 'waiting') { this.status = 'waiting'; this.changed(); }
      return;
    }
    session.crossPlatform = friend.playback.track.platform !== session.platform;
    const state = friend.playback.state === 'playing' ? 'playing' : 'paused';
    const signature = `${friend.playback.track.sourceUrl}:${state}`;
    const now = this.now(), incoming = friend.playback.timing;
    const target = positionAt(incoming, state, now);
    let broad = false, previousResults;
    if (this.selection) {
      const track = friend.playback.track;
      const sameKey = this.selection.key === matchKey(track, context.source);
      const changed = this.selection.title !== track.title || this.selection.artist !== track.artist;
      const length = matchingDuration(track, target == null ? null : incoming);
      const newLength = length && (!this.searchState.length || Math.abs(length - this.searchState.length) > 2000);
      const retry = now >= this.searchState.retryAt;
      if (sameKey && !changed && (manualChoice || (!newLength && !retry))) {
        if (this.status !== 'needs-match') { this.status = 'needs-match'; this.changed(); }
        return;
      }
      if (sameKey && !changed) {
        broad = retry || this.searchState.broad;
        if (newLength && this.searchState.results.length) previousResults = this.searchState.results;
      }
      this.selection = null; this.searchState = null; this.applied = null;
    }
    if (target == null && this.positionSynced) { this.positionSynced = false; this.changed(); }
    const previous = this.observedSignature === signature ? positionAt(this.observedTiming, state, now) : null;
    const firstTiming = target != null && previous == null;
    const seeked = target != null && previous != null && (Math.abs(target - previous) > 2000 || incoming.rate !== this.observedTiming.rate);
    this.observedTiming = target != null ? { ...incoming } : null; this.observedSignature = signature;
    const targetUrl = this.matched?.sourceUrl === friend.playback.track.sourceUrl ? this.matched.track.sourceUrl : friend.playback.track.sourceUrl;
    const own = context.source, same = sameTrack(own.track?.sourceUrl, targetUrl);
    const ownPosition = same && own.timing?.sampledAt > this.appliedAt ? positionAt(own.timing, own.state, now) : null;
    const timingRecovered = Boolean(this.timingReason && target != null && same &&
      Math.abs(context.source.timing?.durationMs - incoming.durationMs) <= 2000 && sameRecordingVersion(friend.playback.track, this.matched?.track));
    if (this.current?.session.id === session.id && this.current.signature === signature && !this.current.controller.signal.aborted && !seeked && !firstTiming) return;
    if (!this.current && !this.pending && signature === this.applied && !firstTiming && !seeked && !timingRecovered) {
      // Only react to a post-command observation, not a cached pre-load report.
      const fresh = Math.max(own.reportedAt || 0, own.timing?.sampledAt || 0) > this.appliedAt;
      if (!fresh || this.status === 'waiting') return;
      const wrongPlayback = Boolean(own.track && !same || ['playing','paused','stopped'].includes(own.state) && (own.state === 'playing') !== (state === 'playing'));
      const offset = ownPosition != null && target != null ? Math.abs(ownPosition - target) : null;
      if (this.status === 'verifying' && same && !wrongPlayback) {
        this.positionSynced = !this.timingReason && offset != null && offset <= 3000;
        this.status = 'following'; this.changed();
      }
      const needsSeek = !this.timingReason && target != null && (!this.positionSynced || offset > 3000);
      if (!wrongPlayback && !needsSeek) { this.repairs = 0; return; }
      const elapsed = now - this.appliedAt;
      if (elapsed < (wrongPlayback || !this.positionSynced ? 4000 : 10000)) return;
      if (state === 'playing' && target != null && incoming.durationMs - target < 1500) return;
      if (this.repairs >= 2) {
        if (wrongPlayback) this.stop('내 플레이어에서 친구의 곡을 재생하지 못해 동기화를 중지했어요.');
        else if (this.positionSynced) { this.positionSynced = false; this.changed(); }
        return;
      }
      this.repairs++;
    } else this.repairs = 0;
    this.abortCurrent();
    this.pending = { session: { ...session }, source: { ...context.source }, track: { ...friend.playback.track }, state, signature, broad, previousResults,
      timing: target != null ? { ...incoming } : null, operationId: this.id(), controller: new AbortController() };
    this.drain();
  }
  remember(key, track) {
    this.session.matches = [...(this.session.matches || []).filter(value => value.key !== key), { key, track }].slice(-50);
    this.persist(this.session);
  }
  selectMatch({ requestId, sourceUrl, useCurrent = false }) {
    this.update(true);
    const selection = this.selection, context = this.getContext();
    if (this.status !== 'needs-match' || !this.session || !selection || selection.requestId !== requestId) throw new Error('선택할 곡이 변경되었어요. 다시 확인해 주세요.');
    let track;
    if (useCurrent) {
      if (!context.source?.track || context.source.track.sourceUrl !== sourceUrl) throw new Error('내 현재 곡이 변경되었어요. 다시 확인해 주세요.');
      track = candidateItem({ ...context.source.track, durationMs: context.source.timing?.durationMs }, this.session.platform);
    } else track = selection.candidates.find(item => item.sourceUrl === sourceUrl);
    if (!track) throw new Error('표시된 후보에서 곡을 선택해 주세요.');
    this.remember(selection.key, candidateItem(track, this.session.platform));
    this.selection = null; this.searchState = null; this.applied = null; this.update(); return this.view();
  }
  retryMatch(requestId) {
    this.update(true);
    if (this.status !== 'needs-match' || !this.selection || this.selection.requestId !== requestId) throw new Error('선택할 곡이 변경되었어요.');
    this.selection = null; this.searchState = null; this.applied = null; this.update(); return this.view();
  }
  async matchJob(job) {
    if (job.track.platform === job.session.platform) { this.matched = null; this.timingReason = ''; return job; }
    const key = matchKey(job.track, job.source);
    let track;
    const saved = this.session?.matches?.find(value => value.key === key);
    if (saved) { try { track = candidateItem(saved.track, job.session.platform); } catch {} }
    if (!track) {
      this.status = 'matching'; this.positionSynced = false; this.changed();
      const found = job.previousResults ? { candidates: job.previousResults } :
        await this.resolveTrack({ ...job, query: searchTerms(job.track, job.broad) });
      if (job.controller.signal.aborted || this.session?.id !== job.session.id) return null;
      const result = rankTrackCandidates(job.track, job.timing, found?.candidates, job.session.platform);
      track = result.track;
      if (!track) {
        const retry = !job.broad && !result.candidates.length && found?.retryable !== false;
        this.searchState = { length: matchingDuration(job.track, job.timing), broad: job.broad,
          results: Array.isArray(found?.candidates) ? found.candidates.slice(0, 30) : [],
          retryAt: retry ? this.now() + 3000 : Infinity };
        this.selection = { requestId: this.id(), key, sourceUrl: job.track.sourceUrl, title: job.track.title, artist: job.track.artist,
          targetPlatform: job.session.platform, candidates: result.candidates.map(({ score, automatic, ...item }) => item),
          message: retry ? '잠시 후 곡명으로 다시 찾아요.' : found?.error || (result.candidates.length ? '같은 음원인지 확인하고 선택해 주세요.' : '맞는 곡을 찾지 못했어요. 내 플레이어에서 같은 곡을 재생한 뒤 연결할 수 있어요.') };
        this.status = 'needs-match'; this.matched = null; this.changed(); return null;
      }
      this.remember(key, candidateItem(track, job.session.platform));
    }
    this.matched = { sourceUrl: job.track.sourceUrl, track };
    const ownDuration = sameTrack(job.source.track?.sourceUrl, track.sourceUrl) ? job.source.timing?.durationMs : null;
    const length = matchingDuration(job.track, job.timing), targetLength = ownDuration || track.durationMs;
    const compatible = length && targetLength && Math.abs(length - targetLength) <= 2000 && sameRecordingVersion(job.track, track);
    this.timingReason = compatible ? '' : '곡 버전이나 재생 길이를 확인할 수 없어 곡과 재생 상태만 맞춰요.';
    return { ...job, originalTrack: job.track, track, timing: compatible ? job.timing : null };
  }
  executeJob(job) {
    if (job.track.platform === job.session.platform) { this.matched = null; this.timingReason = ''; return this.apply(job); }
    return this.matchJob(job).then(matched => {
      if (!matched || job.controller.signal.aborted || this.session?.id !== job.session.id) return null;
      return this.apply(matched);
    });
  }
  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.pending) {
        const job = this.pending; this.pending = null;
        if (this.session?.id !== job.session.id) continue;
        this.current = job; this.status = 'syncing'; this.positionSynced = false; this.changed();
        let timer, aborted;
        try {
          const result = await Promise.race([
            this.executeJob(job),
            new Promise((_, reject) => {
              aborted = () => reject(new Error('동기화가 중지되었어요.'));
              job.controller.signal.addEventListener('abort', aborted, { once: true });
              if (job.controller.signal.aborted) aborted();
              timer = setTimeout(() => reject(new Error('플레이어 응답이 늦어 동기화를 중지했어요. 다시 시작해 주세요.')), 25_000);
            })
          ]);
          if (!job.controller.signal.aborted && this.session?.id === job.session.id && !this.selection) {
            this.applied = job.signature; this.appliedAt = this.now(); this.positionSynced = result?.positionSynced === true;
            this.status = result?.waiting ? 'waiting' : result?.verifyPlayback ? 'verifying' : 'following'; this.changed();
          }
        } catch (error) {
          if (!job.controller.signal.aborted && this.session?.id === job.session.id) this.stop(error.message || '동기화를 이어갈 수 없어요.');
        } finally {
          clearTimeout(timer); job.controller.signal.removeEventListener('abort', aborted);
          if (this.current === job) this.current = null;
        }
      }
    } finally { this.running = false; }
  }
}
