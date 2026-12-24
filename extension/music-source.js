(() => {
  if (globalThis.__sharflowerSource) return;
  globalThis.__sharflowerSource = true;
  let metadata = null; let sequence = 0; let pending; let lastState = ''; let lastSentAt = 0; let lastTiming; let readingMetadata = false;
  const bar = () => document.querySelector('ytmusic-player-bar');
  function buttons() {
    const root = bar();
    return { play: root?.querySelector('#play-pause-button'),
      previous: root?.querySelector('.previous-button, #previous-button'),
      next: root?.querySelector('.next-button, #next-button') };
  }
  const usable = node => Boolean(node && !node.disabled && node.getAttribute('aria-disabled') !== 'true');
  function read() {
    readingMetadata = true;
    try { document.dispatchEvent?.(new Event('sharflower:request-metadata')); } finally { readingMetadata = false; }
    const root = bar(); const video = document.querySelector('video, audio'); const controls = buttons();
    const ad = Boolean(document.querySelector('.ad-showing, .ad-interrupting'));
    const anchor = root?.querySelector('a[href*="watch?v="]');
    let id = metadata?.id;
    if (!/^[\w-]{11}$/.test(id || '')) {
      try { id = new URL(anchor?.href || location.href).searchParams.get('v'); } catch { id = null; }
    }
    const title = metadata?.title || root?.querySelector('.title')?.textContent?.trim();
    const artist = metadata?.artist || root?.querySelector('.byline')?.textContent?.trim() || '';
    const cover = root?.querySelector('img.image, .thumbnail img, img#img')?.src || '';
    const track = title && /^[\w-]{11}$/.test(id || '') && !ad ? { type: 'track', title, artist,
      sourceUrl: `https://music.youtube.com/watch?v=${id}`, coverUrl: cover } : null;
    const state = !video || ad ? 'unknown' : video.ended ? 'stopped' : video.paused ? 'paused' : video.readyState < 3 ? 'unknown' : track ? 'playing' : 'unknown';
    const timing = video && track && !ad && Number.isFinite(video.currentTime) && Number.isFinite(video.duration) && video.duration > 0 ? { positionMs: video.currentTime * 1000, durationMs: video.duration * 1000, rate: video.playbackRate || 1, sampledAt: Date.now() } : null;
    return { track, state, timing, capabilities: { sync: Boolean(metadata?.canSync && track && state !== 'unknown'), play: usable(controls.play), previous: usable(controls.previous), next: usable(controls.next) } };
  }
  let stopped = false;
  async function report(force = false) {
    if (stopped) return;
    try { if (!chrome.runtime?.id) return stop(); }
    catch { return stop(); }
    watchPlayer();
    const data = read(); const encoded = JSON.stringify({ ...data, timing: undefined });
    const expected = lastTiming ? lastTiming.positionMs + (data.state === 'playing' ? (Date.now() - lastSentAt) * lastTiming.rate : 0) : null;
    const jumped = data.timing && lastTiming && (data.timing.rate !== lastTiming.rate || Math.abs(data.timing.positionMs - expected) > 1500);
    if (!force && encoded === lastState && !jumped && Date.now() - lastSentAt < 5000) return;
    lastState = encoded; lastSentAt = Date.now(); lastTiming = data.timing;
    try { await chrome.runtime.sendMessage({ type: 'SOURCE_REPORT', data: { ...data, sequence: ++sequence } }); }
    catch (error) { if (/context invalidated/i.test(error.message)) stop(); }
  }
  function schedule() { clearTimeout(pending); pending = setTimeout(() => report(), 180); }
  function onMetadata(event) {
    try {
      if (typeof event.detail !== 'string' || event.detail.length > 4096) return;
      const value = JSON.parse(event.detail);
      metadata = value && /^[\w-]{11}$/.test(value.id) ? { id: value.id, title: String(value.title || '').slice(0, 200), artist: String(value.artist || '').slice(0, 200), canSync: value.canSync === true } : null;
      if (!readingMetadata) schedule();
    } catch { /* Invalid page metadata is ignored. */ }
  }
  document.addEventListener('sharflower:metadata', onMetadata);
  // Observe just the player. Rediscover replaced controls at the next report.
  const observer = new MutationObserver(schedule);
  let watched = [];
  function watchPlayer() {
    const selectors = ['ytmusic-player-bar'];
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
    clearInterval(heartbeat); clearTimeout(pending);
    observer.disconnect();
    document.removeEventListener('sharflower:metadata', onMetadata);
    for (const event of mediaEvents) document.removeEventListener(event, schedule, true);
  }
  report(true);
  const control = SharflowerSourceControls({ read, buttons, usable, position: () => document.querySelector('video, audio')?.currentTime || 0, report });
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'SOURCE_REFRESH') {
      report(true).catch(() => {}); respond({ ok: true });
      return true;
    }
    if (message.type !== 'SOURCE_CONTROL') return;
    control(message).then(respond);
    return true;
  });
})();
