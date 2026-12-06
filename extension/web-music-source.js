(() => {
  if (globalThis.__sharflowerWebSource) return;
  globalThis.__sharflowerWebSource = true;
  const platform = location.hostname === 'open.spotify.com' ? 'spotify' : location.hostname === 'music.apple.com' ? 'apple-music' : null;
  if (!platform) return;
  let metadata = {}, sequence = 0, timer, last = '', commandBusy = false;
  const commands = new Set();
  const first = (root, selectors) => selectors.map(selector => root?.querySelector(selector)).find(Boolean);
  const usable = node => Boolean(node && !node.disabled && !node.hidden && node.getAttribute('aria-disabled') !== 'true' && node.getAttribute('aria-hidden') !== 'true');
  function buttons() {
    if (platform === 'spotify') return { play: document.querySelector('[data-testid="control-button-playpause"]'), previous: document.querySelector('[data-testid="control-button-skip-back"]'), next: document.querySelector('[data-testid="control-button-skip-forward"]') };
    return { play: first(document, ['amp-playback-controls-play button.playback-play__pause:not([aria-hidden="true"])', 'amp-playback-controls-play button.playback-play__play:not([aria-hidden="true"])', '[data-testid="play-pause"]', '.playback-controls__playback-btn']),
      previous: document.querySelector('[data-testid="playback-control-item-skip"].previous button, .skip.previous button, [data-testid="previous-track"], .playback-controls__prev-btn'),
      next: document.querySelector('[data-testid="playback-control-item-skip"].next button, .skip.next button, [data-testid="next-track"], .playback-controls__next-btn') };
  }
  function read() {
    const controls = buttons(); const media = document.querySelector('audio, video');
    const root = platform === 'spotify' ? first(document, ['[data-testid="now-playing-widget"]', '[data-testid="now-playing-bar"]', 'footer']) : first(document, ['.lcd', 'amp-playback-controls', '[data-testid="now-playing"]']);
    const spotifyTrack = platform === 'spotify' ? globalThis.SharflowerSpotifyTrack?.(metadata) : null;
    const link = platform === 'spotify' ? root?.querySelector('a[href*="/track/"]') : root?.querySelector('a[href*="/song/"], a[href*="?i="], a[href*="&i="]');
    let sourceUrl = spotifyTrack?.sourceUrl || link?.href || metadata.sourceUrl || '';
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
    const title = spotifyTrack?.title || link?.textContent?.trim() || metadata.title || '';
    const artist = platform === 'spotify' ? [...(root?.querySelectorAll('a[href*="/artist/"]') || [])].map(a => a.textContent.trim()).filter(Boolean).join(', ') || metadata.artist || '' : metadata.artist || root?.querySelector('.lcd-meta__secondary')?.textContent?.trim() || '';
    const track = valid && title ? { platform, type: 'track', title, artist, sourceUrl, coverUrl: spotifyTrack?.coverUrl || root?.querySelector('img')?.src || metadata.coverUrl || '' } : null;
    let state = metadata.state;
    if (platform === 'apple-music' && ['playing', 'paused', 'stopped'].includes(metadata.state)) state = metadata.state;
    else if (platform === 'spotify' && usable(controls.play)) {
      const label = controls.play.getAttribute('aria-label') || '';
      if (/pause|일시\s*정지|一時停止/i.test(label)) state = 'playing';
      else if (/play|재생|再生/i.test(label)) state = 'paused';
    }
    else if (media) state = media.ended ? 'stopped' : media.paused ? 'paused' : media.readyState >= 3 ? 'playing' : 'unknown';
    if (!track || !['playing', 'paused', 'stopped'].includes(state)) state = 'unknown';
    return { track, state, capabilities: { play: usable(controls.play), previous: usable(controls.previous), next: usable(controls.next),
      queue: Boolean(track && state !== 'unknown' && (platform === 'apple-music' ? metadata.canQueue : document.querySelector('[data-testid="search-input"], input[role="searchbox"]'))) } };
  }
  async function report(force = false) {
    const data = read(), encoded = JSON.stringify(data);
    if (!force && encoded === last) return;
    last = encoded;
    try { await chrome.runtime.sendMessage({ type: 'SOURCE_REPORT', data: { ...data, sequence: ++sequence } }); } catch {}
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => report(), 180); };
  document.addEventListener('sharflower:web-metadata', event => {
    try { if (typeof event.detail !== 'string' || event.detail.length > 4096) return;
      const value = JSON.parse(event.detail); if (value && typeof value === 'object') { metadata = value; schedule(); }
    } catch {}
  });
  new MutationObserver(records => { if (records.some(record => !record.target.closest?.('#sharflower-root'))) schedule(); }).observe(document.documentElement, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'src', 'href', 'disabled', 'aria-disabled', 'aria-hidden', 'data-uri', 'data-spotify-uri', 'data-context-item-uri'] });
  document.addEventListener('playing', schedule, true); document.addEventListener('pause', schedule, true);
  setInterval(() => report(true), 15_000); report(true);
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'SOURCE_REFRESH') { report(true).then(() => respond({ ok: true })); return true; }
    if (message.type !== 'SOURCE_CONTROL') return;
    (async () => {
      if (commandBusy || commands.has(message.commandId)) throw new Error('이전 명령을 처리하고 있어요.');
      const before = read();
      if (message.expectedUrl && before.track?.sourceUrl !== message.expectedUrl) throw new Error('현재 곡이 변경되었습니다. 다시 눌러 주세요.');
      const key = ['play', 'pause'].includes(message.action) ? 'play' : message.action;
      if (!['previous', 'next', 'play'].includes(key) || !usable(buttons()[key])) throw new Error('현재 사용할 수 없는 기능입니다.');
      commands.add(message.commandId); if (commands.size > 100) commands.delete(commands.values().next().value);
      commandBusy = true;
      try {
        const unchanged = message.action === 'play' && before.state === 'playing' || message.action === 'pause' && before.state === 'paused';
        if (!unchanged) buttons()[key].click();
        for (let attempt = 0; attempt < 26; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 100));
          const after = read();
          if (message.action === 'play' ? after.state === 'playing' : message.action === 'pause' ? after.state === 'paused' : after.track?.sourceUrl && after.track.sourceUrl !== before.track?.sourceUrl) { await report(true); return { ok: true }; }
        }
        throw new Error('원본 웹 플레이어에서 상태를 확인해 주세요.');
      } finally { commandBusy = false; }
    })().then(respond).catch(error => respond({ ok: false, error: error.message }));
    return true;
  });
})();
