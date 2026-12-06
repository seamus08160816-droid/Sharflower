// This function is serialized into the music tab's MAIN world; keep it self-contained.
export async function queueNextInPage(videoId, expectedVideoId, itemType = 'track') {
  let locked = false;
  let timeout;
  try {
    if (location.origin !== 'https://music.youtube.com' || !['track', 'album'].includes(itemType) || !(itemType === 'album' ? /^[\w-]{5,200}$/.test(videoId) : /^[\w-]{11}$/.test(videoId)) || !/^[\w-]{11}$/.test(expectedVideoId || '')) {
      throw new Error('추가할 곡과 유튜브 뮤직 연결을 확인해 주세요.');
    }
    if (window.__sharflowerQueueBusy || window.__sharflowerFollowBusy) throw new Error('플레이어의 이전 작업을 처리하고 있어요.');
    window.__sharflowerQueueBusy = true; locked = true;
    const queue = document.querySelector('ytmusic-player-queue #queue, #queue');
    const app = document.querySelector('ytmusic-app');
    const store = queue?.queue?.store?.store;
    if (typeof store?.getState !== 'function' || typeof queue?.dispatch !== 'function' || typeof app?.networkManager?.fetch !== 'function') {
      throw new Error('재생목록에 연결할 수 없어요. 유튜브 뮤직 탭을 새로고침하고 음악을 재생해 주세요.');
    }
    const renderer = item => item?.playlistPanelVideoRenderer || item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    const currentQueue = () => {
      const state = store.getState()?.queue;
      if (!Array.isArray(state?.items)) throw new Error('재생목록을 확인할 수 없어요. 유튜브 뮤직 탭을 확인해 주세요.');
      const index = state.items.findIndex(item => renderer(item)?.selected);
      const playingId = document.querySelector('#movie_player')?.getVideoData?.()?.video_id;
      if (!(index >= 0) || renderer(state.items[index])?.videoId !== expectedVideoId || (playingId && playingId !== expectedVideoId)) {
        throw new Error('현재 곡이 변경되었거나 재생목록을 확인할 수 없어요. 다시 선택해 주세요.');
      }
      return { state, index };
    };
    const before = currentQueue();
    const response = await Promise.race([
      (async () => {
        let playlistId = videoId;
        if (itemType === 'album' && videoId.startsWith('MPRE')) {
          const album = await app.networkManager.fetch('/browse', { browseId: videoId });
          const find = value => {
            if (!value || typeof value !== 'object') return null;
            if (value.watchPlaylistEndpoint?.playlistId) return value.watchPlaylistEndpoint.playlistId;
            for (const child of Object.values(value)) { const result = find(child); if (result) return result; }
            return null;
          };
          playlistId = find(album?.header);
          if (!playlistId || !/^[\w-]{8,200}$/.test(playlistId)) throw new Error('앨범 재생목록을 확인할 수 없어요. 음악 페이지에서 확인해 주세요.');
        }
        return app.networkManager.fetch('/music/get_queue', { ...(itemType === 'album' ? { playlistId } : { videoIds: [videoId] }), queueInsertPosition: 'INSERT_AFTER_CURRENT_VIDEO', queueContextParams: before.state.queueContextParams });
      })(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('곡 정보를 불러오지 못했어요. 잠시 후 다시 선택해 주세요.')), 5000); })
    ]);
    clearTimeout(timeout);
    const available = Array.isArray(response?.queueDatas) ? response.queueDatas.map(entry => entry.content).filter(item => /^[\w-]{11}$/.test(renderer(item)?.videoId || '')) : [];
    const contents = itemType === 'album' ? available : available.filter(item => renderer(item).videoId === videoId).slice(0, 1);
    if (contents.length > 200) throw new Error('한 번에 200곡까지 추가할 수 있어요. 앨범 페이지에서 확인해 주세요.');
    if (!contents.length) throw new Error('이 음악을 재생목록에 추가할 수 없어요. 유튜브 뮤직에서 열어 확인해 주세요.');
    const items = structuredClone(contents);
    for (const item of items) renderer(item).selected = false;
    const { state, index } = currentQueue();
    const length = state.items.length;
    queue.dispatch({ type: 'ADD_ITEMS', payload: { items, index: index + 1, nextQueueItemId: state.nextQueueItemId, shouldAssignIds: true, shuffleEnabled: false } });
    for (let attempt = 0; attempt < 8; attempt++) {
      const after = currentQueue();
      if (after.state.items.length === length + items.length && items.every((item, offset) => renderer(after.state.items[after.index + 1 + offset])?.videoId === renderer(item).videoId)) return { ok: true };
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('추가 여부를 확인하지 못했어요. 유튜브 뮤직의 다음 곡 목록을 확인해 주세요.');
  } catch (error) {
    return { ok: false, error: error.message || '다음 곡으로 추가하지 못했어요.' };
  } finally {
    clearTimeout(timeout);
    if (locked) window.__sharflowerQueueBusy = false;
  }
}
