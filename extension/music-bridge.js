(() => {
  if (window.__sharflowerMetadataBridge) return;
  window.__sharflowerMetadataBridge = true;
  let last = '';
  const publish = (force = false) => {
    try {
      const player = document.querySelector('#movie_player');
      const data = player?.getVideoData?.();
      const metadata = data && { id: data.video_id, title: data.title, artist: data.author, canSync: ['loadVideoById', 'playVideo', 'pauseVideo'].every(key => typeof player[key] === 'function') };
      const encoded = JSON.stringify(metadata || null);
      if (force || encoded !== last) { last = encoded; document.dispatchEvent(new CustomEvent('sharflower:metadata', { detail: encoded })); }
    } catch { /* DOM fallback remains available if YouTube changes its player. */ }
  };
  // The page world survives extension reloads. Stop polling when its reader goes away.
  let timer, lastRequest;
  document.addEventListener('sharflower:request-metadata', () => {
    lastRequest = Date.now();
    if (!timer) timer = setInterval(() => {
      if (Date.now() - lastRequest > 15000) { clearInterval(timer); timer = null; return; }
      publish();
    }, 1000);
    publish(true);
  });
})();
