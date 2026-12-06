(() => {
  if (globalThis.SharflowerSpotifyTrack) return;
  // Spotify can link the current title to its album. Only an explicit track ID identifies the song.
  globalThis.SharflowerSpotifyTrack = (metadata = {}) => {
    const roots = ['[data-testid="now-playing-widget"]', '[data-testid="now-playing-bar"]', 'footer']
      .map(selector => document.querySelector(selector)).filter(Boolean);
    const root = roots[0];
    const titleNode = root?.querySelector('[data-testid="context-item-info-title"]') || root?.querySelector('a[href*="/track/"]') || root?.querySelector('a[href*="/album/"]');
    const title = titleNode?.textContent?.trim() || metadata.title || '';
    const idFrom = value => {
      if (typeof value !== 'string') return null;
      const uri = /^spotify:track:([A-Za-z0-9]{22})$/.exec(value);
      if (uri) return uri[1];
      try {
        const url = new URL(value, 'https://open.spotify.com/');
        if (url.origin !== 'https://open.spotify.com' || url.username || url.password) return null;
        return /^\/(?:intl-[a-z]{2}\/)?track\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname)?.[1] ||
          /^spotify:track:([A-Za-z0-9]{22})$/.exec(url.searchParams.get('uri') || '')?.[1] || null;
      } catch { return null; }
    };
    const nodeId = node => idFrom(node?.href) || ['data-uri', 'data-spotify-uri', 'data-context-item-uri'].map(name => idFrom(node?.getAttribute?.(name))).find(Boolean);
    let id;
    for (const area of roots) {
      id = nodeId(area) || nodeId(titleNode);
      for (const node of area.querySelectorAll?.('a[href], [data-uri], [data-spotify-uri], [data-context-item-uri]') || []) {
        if (id) break;
        id = nodeId(node);
      }
      if (id) break;
    }
    if (!id && title) {
      // Some player layouts expose only an album link. Read matching track metadata
      // from that widget's React props; never traverse hooks, stores, or credentials.
      const found = new Set(), seen = new Set(); let remaining = 80;
      const normalize = value => typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/g, ' ').trim() : '';
      const inspect = (value, depth = 0) => {
        if (!value || typeof value !== 'object' || depth > 5 || remaining-- <= 0 || seen.has(value)) return;
        seen.add(value);
        const name = value.name || value.title || value.metadata?.name || value.metadata?.title;
        const candidate = idFrom(value.uri);
        if (candidate && normalize(name) === normalize(title)) found.add(candidate);
        if (Array.isArray(value)) { value.slice(0, 6).forEach(child => inspect(child, depth + 1)); return; }
        for (const key of ['item', 'track', 'currentTrack', 'nowPlaying', 'nowPlayingItem', 'nowPlayingTrack', 'trackMetadata', 'itemMetadata', 'metadata', 'props', 'children']) inspect(value[key], depth + 1);
      };
      try {
        for (const node of [titleNode, root].filter(Boolean)) {
          for (const key of Object.getOwnPropertyNames(node)) {
            if (key.startsWith('__reactProps$')) inspect(node[key]);
            else if (key.startsWith('__reactFiber$')) {
              let fiber = node[key];
              for (let level = 0; fiber && level < 8; level++, fiber = fiber.return) {
                if (['BODY', 'HTML', 'MAIN'].includes(fiber.stateNode?.tagName)) break;
                inspect(fiber.memoizedProps);
              }
            }
          }
        }
      } catch { /* DOM and MediaSession metadata remain available. */ }
      if (found.size === 1) id = [...found][0];
    }
    if (!id) {
      const views = document.querySelectorAll?.('[data-testid="now-playing-view"], [data-testid="now-playing-view-container"]') || [];
      const candidates = views.length ? [...views].flatMap(view => [...view.querySelectorAll('a[href*="uri="]')]) : [...(document.querySelectorAll?.('a[href*="uri="]') || [])];
      const ids = new Set(candidates.filter(node => !node.closest?.('#sharflower-root')).map(nodeId).filter(Boolean));
      if (ids.size === 1) id = [...ids][0];
    }
    if (!id && (!titleNode || title === metadata.title)) id = idFrom(metadata.sourceUrl);
    if (!id || !title) return null;
    const artist = [...(root?.querySelectorAll?.('a[href*="/artist/"]') || [])].map(node => node.textContent?.trim()).filter(Boolean).join(', ') || metadata.artist || '';
    return { platform: 'spotify', type: 'track', sourceUrl: `https://open.spotify.com/track/${id}`, title, artist,
      coverUrl: root?.querySelector('img')?.src || metadata.coverUrl || '' };
  };
})();
