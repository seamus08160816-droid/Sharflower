import { positionAt } from './playback-timing.js';
export class ListenAlong {
  constructor({ getContext, apply, cancel = () => {}, persist = () => {}, onChange = () => {}, id = () => crypto.randomUUID(), now = Date.now }) {
    Object.assign(this, { getContext, apply, cancel, persist, onChange, id, now });
    this.status = 'off'; this.error = ''; this.canceling = Promise.resolve();
  }
  view() {
    return { active: Boolean(this.session), userId: this.session?.userId, displayName: this.session?.displayName,
      roomId: this.session?.roomId, positionSynced: Boolean(this.positionSynced), status: this.status, error: this.error, errorId: this.errorId, errorAt: this.errorAt };
  }
  changed() { this.onChange(this.view()); }
  start(userId) {
    const context = this.getContext(), friend = context.members?.find(member => member.id === userId);
    if (!context.connected || !context.accountId || !context.roomId || !friend?.online || friend.sharePlayback === false || !friend.playback?.track || friend.id === context.accountId) throw new Error('같은 방에서 곡을 공유 중인 친구를 선택해 주세요.');
    if (!context.source?.sync || context.source.platform !== friend.playback.track.platform) throw new Error('같은 플랫폼의 음악 플레이어를 먼저 연결해 주세요.');
    if (this.session?.userId === userId && this.session.roomId === context.roomId && this.session.sourceTabId === context.source.tabId) return this.view();
    this.stop();
    this.session = { id: this.id(), userId, displayName: friend.displayName, roomId: context.roomId, server: context.server,
      accountId: context.accountId, platform: context.source.platform, sourceTabId: context.source.tabId };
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
    this.abortCurrent(); this.session = null; this.pending = null; this.applied = null; this.observedTiming = null; this.positionSynced = false; this.status = 'off';
    this.error = reason; this.errorId = reason ? this.id() : null;
    this.errorAt = reason ? Date.now() : null;
    this.persist(null); this.changed(); return this.view();
  }
  update() {
    const session = this.session; if (!session) return;
    const context = this.getContext();
    if (context.server !== session.server || context.accountId !== session.accountId || context.roomId !== session.roomId) { this.stop(); return; }
    if (!context.connected || !context.source) {
      this.abortCurrent(); this.pending = null; this.applied = null;
      if (this.status !== 'waiting') { this.status = 'waiting'; this.changed(); }
      return;
    }
    const friend = context.members?.find(member => member.id === session.userId);
    if (!friend?.online || friend.sharePlayback === false) { this.stop('친구의 재생 정보를 볼 수 없어 동기화를 중지했어요.'); return; }
    if (!friend.playback?.track || !['playing', 'paused', 'stopped'].includes(friend.playback.state)) {
      this.abortCurrent(); this.pending = null; this.applied = null;
      if (this.status !== 'waiting') { this.status = 'waiting'; this.changed(); }
      return;
    }
    if (context.source.tabId !== session.sourceTabId || context.source.platform !== session.platform || friend.playback.track.platform !== session.platform) { this.stop('음악 플랫폼이 변경되어 동기화를 중지했어요.'); return; }
    if (!context.source.sync) {
      this.abortCurrent(); this.pending = null; this.applied = null;
      if (this.status !== 'waiting') { this.status = 'waiting'; this.changed(); }
      return;
    }
    const state = friend.playback.state === 'playing' ? 'playing' : 'paused';
    const signature = `${friend.playback.track.sourceUrl}:${state}`;
    const now = this.now(), incoming = friend.playback.timing;
    const target = positionAt(incoming, state, now);
    if (target == null && this.positionSynced) { this.positionSynced = false; this.changed(); }
    const previous = this.observedSignature === signature ? positionAt(this.observedTiming, state, now) : null;
    const firstTiming = target != null && previous == null;
    const seeked = target != null && previous != null && (Math.abs(target - previous) > 2000 || incoming.rate !== this.observedTiming.rate);
    this.observedTiming = target != null ? { ...incoming } : null; this.observedSignature = signature;
    const ownPosition = context.source.track?.sourceUrl === friend.playback.track.sourceUrl && context.source.timing?.sampledAt > this.appliedAt ? positionAt(context.source.timing, context.source.state, now) : null;
    const drifted = this.positionSynced && now - this.appliedAt > 10_000 && ownPosition != null && target != null && Math.abs(ownPosition - target) > 3000;
    const needsPosition = firstTiming || seeked || drifted;
    if (this.current?.session.id === session.id && this.current.signature === signature && !this.current.controller.signal.aborted && !seeked && !firstTiming) return;
    if (!this.current && !this.pending && signature === this.applied && !needsPosition) return;
    this.abortCurrent();
    this.pending = { session: { ...session }, source: { ...context.source }, track: { ...friend.playback.track }, state, signature,
      timing: target != null ? { ...incoming } : null, operationId: this.id(), controller: new AbortController() };
    this.drain();
  }
  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.pending) {
        const job = this.pending; this.pending = null;
        if (this.session?.id !== job.session.id) continue;
        this.current = job; this.status = 'syncing'; this.changed();
        let timer, aborted;
        try {
          const result = await Promise.race([
            this.apply(job),
            new Promise((_, reject) => {
              aborted = () => reject(new Error('동기화가 중지되었어요.'));
              job.controller.signal.addEventListener('abort', aborted, { once: true });
              if (job.controller.signal.aborted) aborted();
              timer = setTimeout(() => reject(new Error('플레이어 응답이 늦어 동기화를 중지했어요. 다시 시작해 주세요.')), 15_000);
            })
          ]);
          if (!job.controller.signal.aborted && this.session?.id === job.session.id) {
            this.applied = job.signature; this.appliedAt = this.now(); this.positionSynced = result?.positionSynced === true; this.status = result?.waiting ? 'waiting' : 'following'; this.changed();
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
