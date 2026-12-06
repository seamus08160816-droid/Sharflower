export const DEFAULT_SETTINGS = Object.freeze({
  serverUrl: 'https://sharflower-music-rooms.lucidchant5.chatgpt.site', overlayEnabled: true, hideOfflineUsers: false,
  sharePlayback: true, shareLastActive: true, hiddenSites: [], theme: 'auto', songTitleLanguage: 'auto'
});

export const SONG_TITLE_LANGUAGES = Object.freeze({ auto: '현재 표시 그대로', ko: '한국어', en: '영어', ja: '일본어' });

export function musicItem(value) {
  if (!value || typeof value !== 'object') throw new Error('음악 정보를 확인해 주세요.');
  const url = new URL(value.sourceUrl);
  if (url.protocol !== 'https:' || !['music.youtube.com', 'www.youtube.com', 'youtube.com'].includes(url.hostname)) {
    throw new Error('유튜브 뮤직의 곡 또는 앨범 링크를 입력해 주세요.');
  }
  const type = value.type === 'album' ? 'album' : 'track';
  if (type === 'track') {
    const id = url.searchParams.get('v');
    if (url.pathname !== '/watch' || !/^[\w-]{11}$/.test(id || '')) throw new Error('올바른 곡 링크가 아닙니다.');
    url.hostname = 'music.youtube.com';
    url.search = new URLSearchParams({ v: id }).toString();
  } else if (url.hostname !== 'music.youtube.com' ||
    !((url.pathname.startsWith('/browse/') && /^[\w-]+$/.test(url.pathname.slice(8))) ||
      (url.pathname === '/playlist' && /^[\w-]{8,200}$/.test(url.searchParams.get('list') || '')))) {
    throw new Error('유튜브 뮤직 앨범 링크를 확인해 주세요.');
  }
  url.hash = '';
  const title = String(value.title || '').trim().slice(0, 200);
  if (!title) throw new Error('곡 또는 앨범 이름을 입력해 주세요.');
  return { type, title, artist: String(value.artist || '').trim().slice(0, 200),
    sourceUrl: url.href, coverUrl: safeImage(value.coverUrl) };
}

export function safeImage(value, avatar = false) {
  if (typeof value !== 'string') return '';
  if (avatar && value.length <= 400_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' && /(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com)$/.test(u.hostname)) return u.href;
  } catch { /* Missing artwork uses the built-in cover. */ }
  return '';
}

export function relativeTime(value, now = Date.now()) {
  if (!value) return '활동 기록 없음';
  const minutes = Math.max(0, Math.floor((now - value) / 60_000));
  return minutes < 1 ? '방금 전' : minutes < 60 ? `${minutes}분 전` :
    minutes < 1440 ? `${Math.floor(minutes / 60)}시간 전` : `${Math.floor(minutes / 1440)}일 전`;
}

export function visibleMembers(state) {
  return (state.members || []).filter(member => member.id !== state.self?.id &&
    (!state.settings?.hideOfflineUsers || (state.connected && member.online)))
    .sort((a, b) => (a.joinedAt - b.joinedAt) || a.id.localeCompare(b.id));
}
