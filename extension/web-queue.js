// Serialized into the existing Apple Music tab. No account credentials leave the page.
export async function queueAppleMusicInPage(id, expectedId, type = 'track') {
  let locked = false;
  try {
    if (location.origin !== 'https://music.apple.com' || !/^\d{1,20}$/.test(id) || !/^\d{1,20}$/.test(expectedId || '') || !['track', 'album'].includes(type)) throw new Error('Apple Music 음악 링크를 확인해 주세요.');
    if (window.__sharflowerWebQueueBusy || window.__sharflowerFollowBusy) throw new Error('플레이어의 이전 작업을 처리하고 있어요.');
    const player = window.MusicKit?.getInstance?.();
    const itemId = item => String(item?.attributes?.playParams?.catalogId || item?.attributes?.playParams?.id || item?.playParams?.catalogId || item?.playParams?.id || item?.id || '');
    if (!player || typeof player.playNext !== 'function' || player.isAuthorized === false) throw new Error('Apple Music 웹에서 로그인하고 음악을 먼저 재생해 주세요.');
    if (itemId(player.nowPlayingItem) !== expectedId) throw new Error('현재 곡이 변경되었습니다. 다시 선택해 주세요.');
    window.__sharflowerWebQueueBusy = true; locked = true;
    await player.playNext(type === 'album' ? { album: id } : { song: id });
    if (itemId(player.nowPlayingItem) !== expectedId) throw new Error('현재 곡이 변경되었습니다. Apple Music의 다음 곡 목록을 확인해 주세요.');
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message || 'Apple Music 다음 곡으로 추가하지 못했어요.' }; }
  finally { if (locked) window.__sharflowerWebQueueBusy = false; }
}

// Use Spotify's own search and Add to queue action in the authenticated web player.
export async function queueSpotifyInPage(id, expectedId, type = 'track', searchText = '') {
  let locked = false, search, oldQuery, query;
  try {
    if (location.origin !== 'https://open.spotify.com' || !/^[A-Za-z0-9]{22}$/.test(id) || !/^[A-Za-z0-9]{22}$/.test(expectedId || '') || !['track', 'album'].includes(type)) throw new Error('Spotify 음악 링크를 확인해 주세요.');
    if (window.__sharflowerWebQueueBusy || window.__sharflowerFollowBusy) throw new Error('플레이어의 이전 작업을 처리하고 있어요.');
    const currentId = () => {
      const track = globalThis.SharflowerSpotifyTrack?.();
      if (track) return new URL(track.sourceUrl).pathname.split('/').at(-1);
      const root = document.querySelector('[data-testid="now-playing-widget"], [data-testid="now-playing-bar"], footer');
      const href = root?.querySelector('a[href*="/track/"]')?.href;
      try { return new URL(href).pathname.match(/\/track\/([A-Za-z0-9]{22})\/?$/)?.[1]; } catch { return null; }
    };
    const checkCurrent = () => { if (currentId() !== expectedId) throw new Error('현재 곡이 변경되었습니다. 다시 선택해 주세요.'); };
    checkCurrent(); window.__sharflowerWebQueueBusy = true; locked = true;
    const targetRow = () => {
      let fallback;
      for (const anchor of document.querySelectorAll(`a[href*="/${type}/"]`)) {
        try {
          if (!new URL(anchor.href).pathname.endsWith(`/${type}/${id}`)) continue;
          if (anchor.closest('[data-testid="now-playing-widget"], [data-testid="now-playing-bar"], footer')) continue;
          const row = anchor.closest('[data-testid="tracklist-row"], [data-testid="card-container"], [role="row"], [data-testid="card"]');
          if (row?.querySelector('button[data-testid="more-button"], button[aria-haspopup="menu"]')) return row;
          fallback ||= row || anchor;
        } catch {}
      }
      return fallback;
    };
    const waitFor = async (read, milliseconds) => {
      const until = Date.now() + milliseconds;
      do { checkCurrent(); const value = read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 100)); } while (Date.now() < until);
      return null;
    };
    let row = targetRow();
    if (!row) {
      search = document.querySelector('[data-testid="search-input"], input[role="searchbox"]');
      if (!search || !Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set) throw new Error('Spotify 검색 입력에 연결할 수 없어요. 웹 플레이어에서 검색창을 열어 주세요.');
      oldQuery = search.value; query = String(searchText || '').trim().slice(0, 400);
      if (!query) {
        const response = await fetch(`/oembed?url=${encodeURIComponent(`https://open.spotify.com/${type}/${id}`)}`, { credentials: 'omit', signal: AbortSignal.timeout(3000) });
        if (response.ok) query = String((await response.json()).title || '').slice(0, 200);
      }
      if (!query) throw new Error('음악 제목을 불러오지 못했어요. 음악 페이지에서 확인해 주세요.');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, query);
      search.dispatchEvent(new Event('input', { bubbles: true }));
      row = await waitFor(targetRow, 6000);
    }
    if (!row) throw new Error('Spotify에서 이 음악을 찾지 못했어요. 로그인 상태와 이용 가능 여부를 확인해 주세요.');
    checkCurrent();
    const more = row.querySelector('button[data-testid="more-button"], button[aria-haspopup="menu"]');
    if (more && !more.disabled) more.click();
    else row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    const add = await waitFor(() => [...document.querySelectorAll('[data-testid="add-to-queue"], [data-testid="add-to-queue-menu-item"], [role="menuitem"]')].find(node => !node.disabled && node.getAttribute('aria-disabled') !== 'true' && (['add-to-queue', 'add-to-queue-menu-item'].includes(node.getAttribute('data-testid')) || /^(add to queue|(?:재생 )?대기열에 추가(?:하기)?|다음 재생목록에 추가(?:하기)?|キューに追加(?:する)?)$/i.test(node.textContent.trim()))), 2500);
    if (!add) throw new Error('Spotify의 대기열 추가 메뉴를 사용할 수 없어요. 계정과 재생 상태를 확인해 주세요.');
    const selector = '[role="status"], [role="alert"], [data-testid="toast"]';
    const previous = new Map([...document.querySelectorAll(selector)].map(node => [node, node.textContent]));
    checkCurrent(); add.click();
    const confirmation = await waitFor(() => [...document.querySelectorAll(selector)].find(node => previous.get(node) !== node.textContent && /added to (?:the )?queue|대기열에 추가|재생목록에 추가|キューに追加/i.test(node.textContent)), 4000);
    if (!confirmation) throw new Error('추가 응답을 확인하지 못했어요. 중복으로 추가하기 전에 Spotify 대기열을 확인해 주세요.');
    return { ok: true };
  } catch (error) { return { ok: false, error: error.message || 'Spotify 대기열에 추가하지 못했어요.' }; }
  finally {
    if (search?.isConnected && search.value === query) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, oldQuery);
      search.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (locked) window.__sharflowerWebQueueBusy = false;
  }
}
