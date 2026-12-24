// Runs in the existing player's MAIN world. Only bounded song metadata is returned.
export async function searchTracksInPage({ platform, title, artist, token, broad = false }) {
  const hosts = { 'youtube-music': 'music.youtube.com', spotify: 'open.spotify.com', 'apple-music': 'music.apple.com' };
  if (location.protocol !== 'https:' || location.hostname !== hosts[platform] || typeof title !== 'string' || !title.trim() || title.length > 200 || typeof artist !== 'string' || artist.length > 200 || !/^[\w:-]{8,160}$/.test(token || '')) return { candidates: [], error: '곡을 찾을 음악 플레이어를 확인해 주세요.' };
  if (window.__sharflowerFollowBusy || window.__sharflowerQueueBusy || window.__sharflowerWebQueueBusy) return { candidates: [], error: '플레이어의 이전 작업이 끝난 뒤 다시 찾아 주세요.' };
  const lease = { token, until: performance.now() + 8000 }; let timer, search, oldQuery, query;
  const restore = () => {
    if (search?.isConnected && search.value === query) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, oldQuery);
      search.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
  lease.cancel = () => { if (window.__sharflowerTrackSearch === lease) { window.__sharflowerTrackSearch = null; restore(); } };
  window.__sharflowerTrackSearch?.cancel?.(); window.__sharflowerTrackSearch = lease;
  const check = () => {
    if (window.__sharflowerTrackSearch !== lease || performance.now() >= lease.until) throw new Error('곡 찾기가 중지되었어요.');
    if (search && search.value !== query) throw new Error('검색어가 변경되어 곡 찾기를 중지했어요.');
  };
  const text = value => String(value || '').trim().slice(0, 200);
  const seconds = value => /^\d{1,3}:\d{2}(?::\d{2})?$/.test(String(value || '').trim()) ? String(value).trim().split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000 : null;
  const term = `${title} ${artist}`.trim().slice(0, 400);
  const work = async () => {
    if (platform === 'apple-music') {
      const api = window.MusicKit?.getInstance?.()?.api;
      if (!api) throw new Error('Apple Music 웹에서 로그인하고 다시 찾아 주세요.');
      const country = /^\/[a-z]{2}\//.test(location.pathname) ? location.pathname.split('/')[1] : 'us';
      const response = typeof api.music === 'function' ? await api.music(`/v1/catalog/${country}/search`, { term, types: 'songs', limit: 10 }) : typeof api.search === 'function' ? await api.search(term, { types: 'songs', limit: 10 }) : null;
      check();
      const root = response?.data?.results || response?.results || response?.data || response;
      const songs = root?.songs?.data;
      if (!Array.isArray(songs)) throw new Error('Apple Music의 곡 검색에 연결할 수 없어요.');
      return songs.slice(0, 10).flatMap(song => {
        if (!/^\d{1,20}$/.test(String(song.id || ''))) return [];
        const a = song.attributes || {};
        return [{ type: 'track', title: text(a.name), artist: text(a.artistName), album: text(a.albumName), durationMs: a.durationInMillis,
          sourceUrl: `https://music.apple.com/${country}/song/${song.id}`, coverUrl: String(a.artwork?.url || '').replace(/\{w\}|\{h\}/g, '300').replace(/\{f\}/g, 'jpg').replace(/\{c\}/g, 'bb').slice(0, 2048) }];
      });
    }
    if (platform === 'youtube-music') {
      const manager = document.querySelector('ytmusic-app')?.networkManager;
      if (typeof manager?.fetch !== 'function') throw new Error('YouTube Music 탭을 새로고침하고 다시 찾아 주세요.');
      const response = await manager.fetch('/search', { query: term }); check();
      const candidates = [], seen = new Set(); let budget = 5000;
      const runs = column => { const value = column?.musicResponsiveListItemFlexColumnRenderer?.text || column?.musicResponsiveListItemFixedColumnRenderer?.text; return value?.runs || (value?.simpleText ? [{ text: value.simpleText }] : []); };
      const inspect = (value, depth = 0) => {
        if (!value || typeof value !== 'object' || depth > 25 || --budget < 0 || candidates.length >= 20) return;
        const row = value.musicResponsiveListItemRenderer;
        if (row) {
          const columns = row.flexColumns || [], heading = runs(columns[0]);
          const endpoints = [row.navigationEndpoint?.watchEndpoint, ...heading.map(run => run.navigationEndpoint?.watchEndpoint),
            row.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint].filter(endpoint => endpoint?.videoId);
          const id = row.playlistItemData?.videoId || endpoints[0]?.videoId;
          if (/^[\w-]{11}$/.test(id || '') && !seen.has(id)) {
            seen.add(id); const details = columns.slice(1).flatMap(runs);
            const artistRuns = details.filter(run => /^UC/.test(run.navigationEndpoint?.browseEndpoint?.browseId || ''));
            const albumRuns = details.filter(run => /^MPRE|^OLAK/.test(run.navigationEndpoint?.browseEndpoint?.browseId || ''));
            const lengths = [...(row.fixedColumns || []).flatMap(runs), ...details].map(run => seconds(run.text)).filter(Boolean);
            candidates.push({ type: 'track', title: text(heading.map(run => run.text || '').join('')), artist: text(artistRuns.map(run => run.text).join(', ') || details[0]?.text), album: text(albumRuns.map(run => run.text).join('')),
              durationMs: lengths.at(-1) || null, sourceUrl: `https://music.youtube.com/watch?v=${id}`,
              officialAudio: endpoints.some(endpoint => endpoint.videoId === id && endpoint.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV'),
              coverUrl: String(row.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url || '').slice(0, 2048) });
          }
          return;
        }
        for (const child of Object.values(value)) inspect(child, depth + 1);
      };
      inspect(response?.contents || response); return candidates;
    }
    search = document.querySelector('[data-testid="search-input"], input[role="searchbox"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!search || !set) throw new Error('Spotify 웹 플레이어의 검색창을 연 뒤 다시 찾아 주세요.');
    if (broad && document.activeElement === search) throw new Error('Spotify 검색을 마친 뒤 다시 찾아 주세요.');
    oldQuery = search.value; query = term; set.call(search, query); search.dispatchEvent(new Event('input', { bubbles: true }));
    const read = () => {
      const found = [], ids = new Set();
      for (const anchor of document.querySelectorAll('a[href*="/track/"]')) {
        const row = anchor.closest('[data-testid="tracklist-row"], [role="row"]');
        if (!row || row.closest('[data-testid="now-playing-widget"], [data-testid="now-playing-bar"], footer') || row.getAttribute('aria-disabled') === 'true') continue;
        let url; try { url = new URL(anchor.href); } catch { continue; }
        const id = url.origin === location.origin && /^\/(?:intl-[a-z]{2}\/)?track\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname)?.[1];
        if (!id || ids.has(id)) continue; ids.add(id);
        const times = row.innerText.match(/\b\d{1,3}:\d{2}(?::\d{2})?\b/g);
        found.push({ type: 'track', sourceUrl: `https://open.spotify.com/track/${id}`, title: text(anchor.textContent),
          artist: text([...row.querySelectorAll('a[href*="/artist/"]')].map(node => node.textContent.trim()).filter(Boolean).join(', ')),
          album: text(row.querySelector('a[href*="/album/"]')?.textContent), durationMs: seconds(row.querySelector('[data-testid="track-duration"]')?.textContent || times?.at(-1)), coverUrl: String(row.querySelector('img')?.src || '').slice(0, 2048) });
        if (found.length >= 10) break;
      }
      return found;
    };
    const before = JSON.stringify(read()); let stable = '', at = performance.now(), lastChange = at;
    while (true) {
      check(); const candidates = read(), encoded = JSON.stringify(candidates), now = performance.now();
      if (encoded !== stable) { stable = encoded; lastChange = now; }
      if (candidates.length && now - at >= 650 && now - lastChange >= 250 && (encoded !== before || now - at > 1800)) return candidates;
      if (now - at > 6500) return candidates;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  };
  try {
    const candidates = await Promise.race([work(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('곡 검색 응답이 늦어요. 다시 찾아 주세요.')), 8000); })]);
    check(); return { candidates };
  } catch (error) { return { candidates: [], retryable: !(search && search.value !== query),
    error: /[가-힣]/.test(error.message || '') ? error.message.slice(0, 200) : '음악 플레이어의 곡 검색에 연결할 수 없어요. 음악 탭을 새로고침하고 다시 찾아 주세요.' }; }
  finally { clearTimeout(timer); if (window.__sharflowerTrackSearch === lease) lease.cancel(); }
}
