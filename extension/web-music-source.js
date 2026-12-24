(() => {
  if (globalThis.__sharflowerWebSource) return;
  globalThis.__sharflowerWebSource = true;
  const platform = location.hostname === 'open.spotify.com' ? 'spotify' : location.hostname === 'music.apple.com' ? 'apple-music' : null;
  if (!platform) return;
  let metadata = {}, sequence = 0, timer, last = '', lastSentAt = 0, lastTiming, readingMetadata = false;
  const first = (root, selectors, accept = Boolean) => selectors.map(selector => root?.querySelector(selector)).find(accept);
  const visible = node => Boolean(node && !node.hidden && node.getAttribute('aria-hidden') !== 'true' && (!node.getClientRects || node.getClientRects().length > 0));
  const usable = node => visible(node) && !node.disabled && node.getAttribute('aria-disabled') !== 'true';
  function buttons() {
    if (platform === 'spotify') return { play: document.querySelector('[data-testid="control-button-playpause"]'), previous: document.querySelector('[data-testid="control-button-skip-back"]'), next: document.querySelector('[data-testid="control-button-skip-forward"]') };
    return { play: first(document, ['amp-playback-controls-play button.playback-play__pause:not([aria-hidden="true"])', 'amp-playback-controls-play button.playback-play__play:not([aria-hidden="true"])', '[data-testid="play-pause"]', '.playback-controls__playback-btn'], visible),
      previous: document.querySelector('[data-testid="playback-control-item-skip"].previous button, .skip.previous button, [data-testid="previous-track"], .playback-controls__prev-btn'),
      next: document.querySelector('[data-testid="playback-control-item-skip"].next button, .skip.next button, [data-testid="next-track"], .playback-controls__next-btn') };
  }
  const seconds = value => { const text = String(value || '').trim(); return /^\d{1,3}:\d{2}(?::\d{2})?$/.test(text) ? text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) : NaN; };
  function read() {
    readingMetadata = true;
    try { document.dispatchEvent?.(new Event('sharflower:request-web-metadata')); } finally { readingMetadata = false; }
    const controls = buttons(); const media = document.querySelector('audio, video');
    const root = platform === 'spotify' ? first(document, ['[data-testid="now-playing-widget"]', '[data-testid="now-playing-bar"]', 'footer']) : first(document, ['.lcd', 'amp-playback-controls', '[data-testid="now-playing"]']);
    const spotifyTrack = platform === 'spotify' ? globalThis.SharflowerSpotifyTrack?.(metadata) : null;
    const link = platform === 'spotify' ? root?.querySelector('a[href*="/track/"]') : root?.querySelector('a[href*="/song/"], a[href*="?i="], a[href*="&i="]');
    let sourceUrl = spotifyTrack?.sourceUrl || (platform === 'apple-music' ? metadata.sourceUrl || link?.href : link?.href || metadata.sourceUrl) || '';
    let valid = false;
    try {
      const u = new URL(sourceUrl);
      if (u.protocol === 'https:' && u.hostname === location.hostname && !u.username && !u.password && !u.port) {
        if (platform === 'spotify') {
          const match = /^\/(?:intl-[a-z]{2}\/)?track\/([A-Za-z0-9]{22})\/?$/.exec(u.pathname);
          if (match) { sourceUrl = `https://open.spotify.com/track/${match[1]}`; valid = true; }
        } else {
          const match = /^\/([a-z]{2})\/(song|album)\/(?:[^/]+\/)?([0-9]{1,20})\/?$/.exec(u.pathname);
          const id = u.searchParams.get('i') || (match?.[2] === 'song' ? match[3] : null);
          if (match && /^[0-9]{1,20}$/.test(id || '')) { sourceUrl = `https://music.apple.com/${match[1]}/song/${id}`; valid = true; }
        }
      }
    } catch {}
    const title = spotifyTrack?.title || (platform === 'apple-music' ? metadata.title || link?.textContent?.trim() : link?.textContent?.trim() || metadata.title) || '';
    const artist = platform === 'spotify' ? [...(root?.querySelectorAll('a[href*="/artist/"]') || [])].map(a => a.textContent.trim()).filter(Boolean).join(', ') || metadata.artist || '' : metadata.artist || root?.querySelector('.lcd-meta__secondary')?.textContent?.trim() || '';
    const coverUrl = spotifyTrack?.coverUrl || (platform === 'apple-music' ? metadata.coverUrl || root?.querySelector('img')?.src : root?.querySelector('img')?.src || metadata.coverUrl) || '';
    const track = valid && title ? { platform, type: 'track', title, artist, sourceUrl, coverUrl } : null;
    let state = metadata.state;
    if (platform === 'apple-music' && ['playing', 'paused', 'stopped'].includes(metadata.state)) state = metadata.state;
    else if (platform === 'apple-music' && controls.play?.classList?.contains('playback-play__pause')) state = 'playing';
    else if (platform === 'apple-music' && controls.play?.classList?.contains('playback-play__play')) state = 'paused';
    else if (platform === 'spotify' && usable(controls.play)) {
      const label = controls.play.getAttribute('aria-label') || '';
      if (/pause|일시\s*정지|一時停止/i.test(label)) state = 'playing';
      else if (/play|재생|再生/i.test(label)) state = 'paused';
    }
    else if (media) state = media.ended ? 'stopped' : media.paused ? 'paused' : media.readyState >= 3 ? 'playing' : 'unknown';
    if (!track || !['playing', 'paused', 'stopped'].includes(state)) state = 'unknown';
    const position = platform === 'spotify' ? seconds(document.querySelector('[data-testid=playback-position], .playback-bar__progress-time-elapsed')?.textContent) : metadata.position;
    const duration = platform === 'spotify' ? seconds(document.querySelector('[data-testid=playback-duration], .playback-bar__progress-time-remaining')?.textContent) : metadata.duration;
    const timing = track && Number.isFinite(position) && Number.isFinite(duration) && duration > 0 ? { positionMs: position * 1000, durationMs: duration * 1000, rate: metadata.rate || 1, sampledAt: platform === 'spotify' ? Date.now() : metadata.sampledAt || Date.now() } : null;
    return { track, state, timing, capabilities: { sync: Boolean(track && state !== 'unknown' && (platform === 'apple-music' ? metadata.canSync : usable(controls.play))), play: usable(controls.play), previous: usable(controls.previous), next: usable(controls.next),
      queue: Boolean(track && state !== 'unknown' && (platform === 'apple-music' ? metadata.canQueue : document.querySelector('[data-testid="search-input"], input[role="searchbox"]'))) } };
  }
  let stopped = false;
  async function report(force = false) {
    if (stopped) return;
    try { if (!chrome.runtime?.id) return stop(); }
    catch { return stop(); }
    watchPlayer();
    const data = read(), encoded = JSON.stringify({ ...data, timing: undefined });
    const expected = lastTiming ? lastTiming.positionMs + (data.state === 'playing' ? (Date.now() - lastTiming.sampledAt) * lastTiming.rate : 0) : null;
    const current = data.timing ? data.timing.positionMs + (data.state === 'playing' ? Math.max(0, Date.now() - data.timing.sampledAt) * data.timing.rate : 0) : null;
    const jumped = data.timing && lastTiming && (data.timing.rate !== lastTiming.rate || Math.abs(current - expected) > 2000);
    if (!force && encoded === last && !jumped && Date.now() - lastSentAt < 5000) return;
    last = encoded; lastSentAt = Date.now(); lastTiming = data.timing;
    try { await chrome.runtime.sendMessage({ type: 'SOURCE_REPORT', data: { ...data, sequence: ++sequence } }); } catch (error) { if (/context invalidated/i.test(error.message)) stop(); }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => report(), 180); };
  function onMetadata(event) {
    try { if (typeof event.detail !== 'string' || event.detail.length > 4096) return;
      const value = JSON.parse(event.detail); if (value && typeof value === 'object') { metadata = value; if (!readingMetadata) schedule(); }
    } catch {}
  }
  document.addEventListener('sharflower:web-metadata', onMetadata);
  // Observe just the player. Rediscover replaced controls at the next report.
  const observer = new MutationObserver(schedule);
  let watched = [];
  function watchPlayer() {
    const selectors = platform === 'spotify'
      ? ['[data-testid="now-playing-widget"]', '[data-testid="control-button-playpause"]', '[data-testid="now-playing-bar"]']
      : ['.lcd', 'amp-playback-controls', 'amp-playback-controls-play', '[data-testid="now-playing"]', '[data-testid="play-pause"]'];
    const nodes = selectors.map(selector => document.querySelector(selector)).filter(Boolean);
    if (nodes.length === watched.length && nodes.every((node, i) => node === watched[i])) return;
    observer.disconnect();
    watched = nodes;
    for (const node of nodes) observer.observe(node, { childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ['aria-label', 'src', 'href', 'disabled', 'aria-disabled', 'aria-hidden', 'data-uri', 'data-spotify-uri', 'data-context-item-uri'] });
  }
  const mediaEvents = ['playing', 'pause', 'ended', 'waiting', 'loadedmetadata', 'emptied', 'seeked', 'ratechange'];
  for (const event of mediaEvents) document.addEventListener(event, schedule, true);
  const heartbeat = setInterval(() => report(true), 5000);
  function stop() {
    stopped = true;
    clearInterval(heartbeat); clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener('sharflower:web-metadata', onMetadata);
    for (const event of mediaEvents) document.removeEventListener(event, schedule, true);
  }
  report(true);
  const control = SharflowerSourceControls({ read, buttons, usable, position: () => platform === 'spotify' ? seconds(document.querySelector('[data-testid=playback-position], .playback-bar__progress-time-elapsed')?.textContent) : Number.isFinite(metadata.position) ? metadata.position : document.querySelector('audio, video')?.currentTime || 0, report });
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'SOURCE_REFRESH') { report(true).catch(() => {}); respond({ ok: true }); return true; }
    if (message.type !== 'SOURCE_CONTROL') return;
    control(message).then(respond);
    return true;
  });
})();
