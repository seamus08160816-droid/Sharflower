(() => {
  if (window.__sharflowerWebMetadata) return;
  window.__sharflowerWebMetadata = true;
  let last = '';
  const publish = (force = false) => {
    try {
      const session = navigator.mediaSession;
      const m = session?.metadata;
      let value = { title: m?.title || '', artist: m?.artist || '', coverUrl: m?.artwork?.at(-1)?.src || '', state: session?.playbackState || 'none' };
      if (location.hostname === 'open.spotify.com') {
        const track = globalThis.SharflowerSpotifyTrack?.(value);
        if (track) value = { ...value, ...track };
      }
      if (location.hostname === 'music.apple.com') {
        const player = window.MusicKit?.getInstance?.();
        const item = player?.nowPlayingItem, a = item?.attributes || item;
        const id = a?.playParams?.catalogId || a?.playParams?.id || item?.playParams?.catalogId || item?.playParams?.id || item?.id;
        if (/^\d{1,20}$/.test(String(id || ''))) {
          const country = /^\/[a-z]{2}\//.test(location.pathname) ? location.pathname.split('/')[1] : 'us';
          const artwork = a?.artwork?.url || item?.artwork?.url || '';
          const position = player.currentPlaybackTime ?? player.player?.currentPlaybackTime;
          value = { ...value, title: a?.name || a?.title || value.title, artist: a?.artistName || value.artist,
            sourceUrl: `https://music.apple.com/${country}/song/${id}`,
            coverUrl: artwork.replace(/\{w\}|\{h\}/g, '300').replace(/\{f\}/g, 'jpg').replace(/\{c\}/g, 'bb') || value.coverUrl,
            state: typeof player.isPlaying === 'boolean' ? player.isPlaying ? 'playing' : 'paused' : value.state,
            duration: player.currentPlaybackDuration ?? item?.playbackDuration ?? (Number.isFinite(a?.durationInMillis) ? a.durationInMillis / 1000 : undefined), sampledAt: Date.now(), rate: 1,
            position: Number.isFinite(position) ? Math.max(0, Math.round(position * 10) / 10) : undefined,
            canSync: player.isAuthorized !== false && ['setQueue', 'play', 'pause'].every(key => typeof player[key] === 'function'),
            canQueue: player.isAuthorized !== false && typeof player.playNext === 'function' };
        }
      }
      value.title = String(value.title || '').slice(0, 200); value.artist = String(value.artist || '').slice(0, 200);
      value.coverUrl = String(value.coverUrl || '').slice(0, 2048);
      const encoded = JSON.stringify(value);
      // Playback time is sampled on demand. Ticking clocks alone need no second DOM read.
      const key = JSON.stringify({ ...value, sampledAt: undefined, position: undefined });
      if (encoded.length <= 4096 && (force || key !== last)) { last = key; document.dispatchEvent(new CustomEvent('sharflower:web-metadata', { detail: encoded })); }
    } catch { /* The DOM adapter remains available when a site's player is unavailable. */ }
  };
  // The page world survives extension reloads. Stop polling when its reader goes away.
  let timer, lastRequest;
  document.addEventListener('sharflower:request-web-metadata', () => {
    lastRequest = Date.now();
    if (!timer) timer = setInterval(() => {
      if (Date.now() - lastRequest > 15000) { clearInterval(timer); timer = null; return; }
      publish();
    }, 1000);
    publish(true);
  });
})();
