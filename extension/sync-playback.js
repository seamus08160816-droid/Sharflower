// Serialized into the existing player's MAIN world. No service credentials are read.
export async function syncPlaybackInPage({ platform, id, state, token, timing, crossPlatform = false, title = '', artist = '' }) {
  const hosts = { 'youtube-music': 'music.youtube.com', spotify: 'open.spotify.com', 'apple-music': 'music.apple.com' };
  const validId = platform === 'youtube-music' ? /^[\w-]{11}$/ : platform === 'spotify' ? /^[A-Za-z0-9]{22}$/ : /^\d{1,20}$/;
  if (location.protocol !== 'https:' || location.hostname !== hosts[platform] || !validId.test(id) || !['playing', 'paused'].includes(state) || !/^[\w:-]{8,160}$/.test(token || '')) return { ok: false, error: '동기화할 음악과 플랫폼을 확인해 주세요.' };
  if (window.__sharflowerFollowBusy || window.__sharflowerQueueBusy || window.__sharflowerWebQueueBusy) return { ok: false, error: '플레이어의 다른 작업이 끝난 뒤 동기화를 다시 시작해 주세요.' };
  const lease = { token, until: performance.now() + 10_000 };
  window.__sharflowerFollow = lease; window.__sharflowerFollowBusy = token;
  let timer, search, oldQuery, query;
  const active = () => window.__sharflowerFollow === lease && performance.now() < lease.until;
  const check = () => { if (!active()) throw new Error('동기화가 중지되었어요.'); };
  const wait = async read => {
    while (active()) { const value = read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 100)); }
    check();
  };
  const enteredAt = performance.now(), age = timing ? Date.now() - timing.sampledAt : NaN;
  const hasTiming = timing && Number.isFinite(timing.positionMs) && timing.positionMs >= 0 && timing.positionMs <= 86_400_000 &&
    Number.isFinite(timing.durationMs) && timing.durationMs > 0 && timing.durationMs <= 86_400_000 && timing.positionMs <= timing.durationMs + 1000 &&
    Number.isFinite(timing.rate) && timing.rate >= .25 && timing.rate <= 4 && age >= -1000 && age <= 65_000;
  const desired = duration => {
    check(); if (!hasTiming) return null;
    const end = Number.isFinite(duration) && duration > 0 ? Math.min(duration, timing.durationMs / 1000) : timing.durationMs / 1000;
    const elapsed = state === 'playing' ? (Math.max(0, age) + performance.now() - enteredAt) * timing.rate : 0;
    return Math.max(0, Math.min(end - .05, (timing.positionMs + elapsed) / 1000));
  };
  const align = async ({ read, seek, duration, rate }) => {
    if (!hasTiming || !seek || !Number.isFinite(read())) return { positionSynced: false };
    if (crossPlatform && (!Number.isFinite(duration?.()) || Math.abs(duration() * 1000 - timing.durationMs) > 2000)) return { positionSynced: false };
    // A player can start the track before its seek control is ready. Bound
    // confirmation so a failed seek doesn't tear down the whole session.
    const deadline = Math.min(lease.until - 300, performance.now() + 2000);
    let timeout;
    try {
      const expired = new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('seek timeout')), Math.max(0, deadline - performance.now()));
      });
      check(); if (rate) await Promise.race([rate(timing.rate), expired]); check();
      if (performance.now() >= deadline) return { positionSynced: false };
      await Promise.race([seek(desired(duration?.())), expired]); check();
      while (performance.now() < deadline) {
        check();
        if (Number.isFinite(read()) && Math.abs(read() - desired(duration?.())) <= 1.5) return { positionSynced: true };
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    } catch { check(); } finally { clearTimeout(timeout); }
    return { positionSynced: false };
  };
  const seconds = text => /^\d{1,3}:\d{2}(?::\d{2})?$/.test(String(text || '').trim()) ? String(text).trim().split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : NaN;
  const itemId = item => String(item?.attributes?.playParams?.catalogId || item?.attributes?.playParams?.id || item?.playParams?.catalogId || item?.playParams?.id || item?.id || '');
  const spotify = () => {
    const track = globalThis.SharflowerSpotifyTrack?.();
    const label = document.querySelector('[data-testid="control-button-playpause"]')?.getAttribute('aria-label') || '';
    let current;
    try { current = new URL(track?.sourceUrl).pathname.split('/').at(-1); } catch {}
    return { id: current, state: /pause|일시\s*정지|一時停止/i.test(label) ? 'playing' : /play|재생|再生/i.test(label) ? 'paused' : 'unknown' };
  };
  const work = async () => {
    check();
    if (platform === 'youtube-music') {
      const player = document.querySelector('#movie_player');
      if (!player || !['loadVideoById', 'playVideo', 'pauseVideo'].every(key => typeof player[key] === 'function')) throw new Error('YouTube Music 탭을 새로고침하고 다시 동기화해 주세요.');
      const current = () => player.getVideoData?.()?.video_id;
      if (state === 'paused' && current() !== id) { player.pauseVideo(); await wait(() => player.getPlayerState?.() === 2 || document.querySelector('video, audio')?.paused); return { ok: true, waiting: true }; }
      if (current() !== id) player.loadVideoById(hasTiming ? { videoId: id, startSeconds: crossPlatform ? 0 : desired() } : id);
      else if (state === 'playing') player.playVideo(); else player.pauseVideo();
      await wait(() => {
        const media = document.querySelector('video, audio'), value = player.getPlayerState?.();
        return current() === id && (state === 'playing' ? value === 1 || value === undefined && media && !media.paused : value === 2 || value === 5 || value === undefined && media?.paused);
      });
      const aligned = await align({ read: () => current() === id ? player.getCurrentTime?.() : NaN, seek: typeof player.seekTo === 'function' ? value => player.seekTo(value, true) : null, duration: () => player.getDuration?.(), rate: typeof player.setPlaybackRate === 'function' ? value => player.setPlaybackRate(value) : null });
      return { ok: true, ...aligned };
    }
    if (platform === 'apple-music') {
      const player = window.MusicKit?.getInstance?.();
      if (!player || player.isAuthorized === false || !['setQueue', 'play', 'pause'].every(key => typeof player[key] === 'function')) throw new Error('Apple Music 웹 플레이어에서 로그인하고 다시 동기화해 주세요.');
      if (state === 'paused' && itemId(player.nowPlayingItem) !== id) { await player.pause(); check(); await wait(() => !player.isPlaying); return { ok: true, waiting: true }; }
      const changed = itemId(player.nowPlayingItem) !== id;
      if (changed) { await player.setQueue({ song: id }); check(); }
      if (state === 'playing' && (changed || !player.isPlaying)) await player.play();
      else if (state === 'paused' && player.isPlaying) await player.pause();
      check(); await wait(() => itemId(player.nowPlayingItem) === id && Boolean(player.isPlaying) === (state === 'playing'));
      const aligned = await align({ read: () => itemId(player.nowPlayingItem) === id ? player.currentPlaybackTime ?? player.player?.currentPlaybackTime : NaN, seek: typeof player.seekToTime === 'function' ? value => player.seekToTime(value) : null, duration: () => player.currentPlaybackDuration ?? player.nowPlayingItem?.attributes?.durationInMillis / 1000 });
      return { ok: true, ...aligned };
    }
    const toggle = async desired => {
      if (spotify().state !== desired) {
        const button = document.querySelector('[data-testid="control-button-playpause"]');
        if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') throw new Error('Spotify 재생 버튼에 연결할 수 없어요.');
        check(); button.click();
      }
      await wait(() => spotify().state === desired);
    };
    if (state === 'paused' && spotify().id !== id) { await toggle('paused'); return { ok: true, waiting: true }; }
    if (spotify().id !== id) {
      const targetRow = () => {
        for (const anchor of document.querySelectorAll('a[href*="/track/"]')) {
          try {
            const url = new URL(anchor.href);
            if (url.origin !== location.origin || !url.pathname.match(new RegExp(`^/(?:intl-[a-z]{2}/)?track/${id}/?$`)) || anchor.closest('[data-testid="now-playing-widget"], [data-testid="now-playing-bar"], footer')) continue;
            const row = anchor.closest('[data-testid="tracklist-row"], [role="row"]'); if (row) return row;
          } catch {}
        }
        return null;
      };
      let row = targetRow();
      if (!row) {
        search = document.querySelector('[data-testid="search-input"], input[role="searchbox"]');
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (!search || !set) throw new Error('Spotify 검색창을 연 뒤 다시 동기화해 주세요.');
        oldQuery = search.value; query = `${title} ${artist}`.trim().slice(0, 400);
        if (!query) throw new Error('동기화할 곡 제목을 확인할 수 없어요.');
        set.call(search, query); search.dispatchEvent(new Event('input', { bubbles: true }));
        row = await wait(targetRow);
      }
      check();
      const play = row.querySelector('button[data-testid="play-button"], button[aria-label^="Play "], button[aria-label^="재생"], button[aria-label^="再生"]');
      if (play && !play.disabled) play.click();
      else row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
      await wait(() => spotify().id === id && spotify().state === 'playing');
    }
    await toggle(state);
    const slider = document.querySelector('[data-testid="playback-progressbar"] input[type="range"], input[data-testid="playback-progressbar"], [data-testid="playback-progressbar"] [role="slider"], [data-testid="playback-progressbar"][role="slider"]');
    const readPosition = () => spotify().id === id ? seconds(document.querySelector('[data-testid="playback-position"], .playback-bar__progress-time-elapsed')?.textContent) : NaN;
    const duration = () => seconds(document.querySelector('[data-testid="playback-duration"], .playback-bar__progress-time-remaining')?.textContent);
    const seek = slider && !slider.disabled && slider.getAttribute('aria-disabled') !== 'true' && Number.isFinite(duration()) ? value => {
      check(); if (spotify().id !== id) throw new Error('Spotify 곡이 변경되어 위치 맞춤을 중지했어요.');
      const fraction = Math.max(0, Math.min(1, value / duration()));
      if (slider.tagName === 'INPUT') {
        const min = Number(slider.min || 0), max = Number(slider.max || 100);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(slider, String(min + (max - min) * fraction));
        slider.dispatchEvent(new Event('input', { bubbles: true })); slider.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        const rect = slider.getBoundingClientRect(); if (rect.width <= 0) throw new Error('Spotify 재생 위치 바를 표시한 뒤 다시 동기화해 주세요.');
        const events = { bubbles: true, cancelable: true, clientX: rect.left + rect.width * fraction, clientY: rect.top + rect.height / 2, button: 0, view: window };
        slider.dispatchEvent(new PointerEvent('pointerdown', { ...events, buttons: 1, pointerId: 1, isPrimary: true }));
        slider.dispatchEvent(new MouseEvent('mousedown', { ...events, buttons: 1 }));
        document.dispatchEvent(new PointerEvent('pointerup', { ...events, pointerId: 1, isPrimary: true }));
        document.dispatchEvent(new MouseEvent('mouseup', events)); slider.dispatchEvent(new MouseEvent('click', events));
      }
    } : null;
    const aligned = await align({ read: readPosition, seek, duration });
    return { ok: true, ...aligned };
  };
  try {
    return await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('플레이어 응답이 늦어 동기화를 중지했어요.')), 10_000); })]);
  } catch (error) { return { ok: false, cancelled: !active(), error: error.message || '동기화할 수 없어요.' }; }
  finally {
    clearTimeout(timer);
    if (search?.isConnected && search.value === query && (!window.__sharflowerFollow || window.__sharflowerFollow === lease)) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, oldQuery);
      search.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (window.__sharflowerFollowBusy === token) window.__sharflowerFollowBusy = null;
    if (window.__sharflowerFollow === lease) window.__sharflowerFollow = null;
  }
}

export function cancelPlaybackSyncInPage(token) {
  if (window.__sharflowerFollow?.token === token) window.__sharflowerFollow = null;
  if (window.__sharflowerFollowBusy === token) window.__sharflowerFollowBusy = null;
  if (window.__sharflowerTrackSearch?.token === token) window.__sharflowerTrackSearch.cancel?.();
}
