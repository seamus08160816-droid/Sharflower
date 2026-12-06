(() => {
  const item = (title, artist, suffix) => ({ type: 'track', title, artist, coverUrl: '', sourceUrl: `https://music.youtube.com/watch?v=demo000000${suffix}` });
  const songs = [item('Soft Landing', 'the afternoon club', '1'), item('Afterglow', 'summer notes', '2'), item('Blue Hour', 'night swimming', '3'), item('Sunday, Slowly', 'a little room', '4')];
  const state = {
    active: true, connected: true, settings: { overlayEnabled: true, hideOfflineUsers: false, theme: 'light' },
    room: { id: 'preview', name: '오후의 작업실' },
    self: { id: 'me', displayName: '나', avatarUrl: '', online: true, playback: { state: 'playing', track: songs[2] } },
    members: [
      { id: 'minjun', displayName: '민준', avatarUrl: '', online: true, joinedAt: 1, playback: { state: 'playing', track: songs[0] }, recommendation: { id: 'r1', item: songs[1] } },
      { id: 'seoyeon', displayName: '서연', avatarUrl: '', online: true, joinedAt: 2, playback: { state: 'paused', track: songs[3] }, recommendation: null }
    ], controls: { connected: true, platform: 'youtube-music', sync: true, play: true, previous: true, next: true }
  };
  let songIndex = 2; let nextSongIndex = null; let noticeTimer;
  function activity(text) { const e = document.querySelector('#activity'); e.textContent = text; e.hidden = false; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { e.hidden = true; }, 4000); }
  const overlay = new SharflowerOverlay({ onAction: async (action, data) => {
    if (action === 'music') {
      const song = songs.find(song => song.sourceUrl === data.url); activity(`음악 페이지 열기 · ${song?.title || data.url}`);
    } else if (action === 'focus-source') activity('연결된 유튜브 뮤직 탭으로 이동 · 미리보기');
    else if (action === 'recommend-current') {
      state.self.recommendation = { id: crypto.randomUUID(), item: state.self.playback.track };
      overlay.setState(state); activity(`현재 곡 추천 · ${state.self.playback.track.title}`);
    } else if (action === 'start-follow') {
      const friend = state.members.find(user => user.id === data.userId);
      state.following = { active: true, userId: friend.id, displayName: friend.displayName, status: 'following' };
      state.self.playback = { ...friend.playback }; overlay.setState(state);
    } else if (action === 'stop-follow') { state.following = { active: false }; overlay.setState(state); }
    else if (action === 'queue-next') {
      const index = songs.findIndex(song => song.sourceUrl === data.url);
      if (index < 0) throw new Error('추가할 곡을 확인해 주세요.');
      nextSongIndex = index; activity(`내 다음 곡으로 추가 · ${songs[index].title}`);
    } else if (action === 'reaction') {
      const friend = state.members.find(user => user.id === data.recipientId);
      overlay.receiveReactions([{ id: crypto.randomUUID(), roomId: state.room.id, recipientId: friend.id, emoji: data.emoji }]);
      activity(`${friend.displayName}의 곡에 반응을 보냈어요.`);
    } else if (action === 'profile') activity(`프로필 열기 · ${data.userId === 'me' ? '나' : data.userId === 'minjun' ? '민준' : '서연'}`);
    else if (action === 'control') {
      state.following = { active: false };
      if (data.action === 'previous') songIndex = (songIndex + songs.length - 1) % songs.length;
      if (data.action === 'next') { songIndex = nextSongIndex ?? (songIndex + 1) % songs.length; nextSongIndex = null; }
      state.self.playback = { track: songs[songIndex], state: data.action === 'pause' ? 'paused' : 'playing' };
      overlay.setState(state); activity(data.action === 'pause' ? '내 곡을 일시정지했어요.' : data.action === 'play' ? '내 곡을 다시 재생해요.' : `내 곡 변경 · ${songs[songIndex].title}`);
    } else activity('설정창에서 방 참여자 목록을 열어요.');
  } });
  overlay.setState(state);
  document.querySelector('#hide-offline').addEventListener('change', event => { state.settings.hideOfflineUsers = event.target.checked; overlay.setState(state); });
  document.querySelector('#friend-offline').addEventListener('change', event => { state.members[1].online = !event.target.checked; overlay.setState(state); });
  document.querySelector('#dark-background').addEventListener('change', event => { document.body.classList.toggle('dark', event.target.checked); state.settings.theme = event.target.checked ? 'dark' : 'light'; overlay.setState(state); });
  document.querySelector('#change-recommendation').addEventListener('click', () => {
    const previous = state.members[0].recommendation?.item;
    const next = previous?.sourceUrl === songs[1].sourceUrl ? songs[3] : songs[1];
    state.members[0].recommendation = { id: crypto.randomUUID(), item: next }; overlay.setState(state); activity(`방 전체 추천 변경 · ${next.title}`);
  });
  document.querySelector('#clear-recommendation').addEventListener('click', () => { state.members[0].recommendation = null; overlay.setState(state); activity('민준의 추천 커버만 사라지고 현재 곡은 유지돼요.'); });
  globalThis.sharflowerPreview = { state, overlay };
})();
