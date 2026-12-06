export const PLATFORM_NAMES = Object.freeze({ 'youtube-music': 'YouTube Music', spotify: 'Spotify', 'apple-music': 'Apple Music' });
export const MUSIC_PATTERNS = ['https://music.youtube.com/*', 'https://open.spotify.com/*', 'https://music.apple.com/*'];
export function platformOfUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return ({ 'music.youtube.com': 'youtube-music', 'www.youtube.com': 'youtube-music', 'youtube.com': 'youtube-music', 'open.spotify.com': 'spotify', 'music.apple.com': 'apple-music' })[url.hostname] || null;
  } catch { return null; }
}
const invalid = message => { throw Object.assign(new Error(message), { status: 400 }); };
export function musicLink(value, requestedType) {
  const platform = platformOfUrl(value);
  if (!platform) invalid('YouTube Music, Spotify, Apple Music의 HTTPS 링크를 입력해 주세요.');
  const url = new URL(value); let id, type;
  if (platform === 'youtube-music') {
    if (url.pathname === '/watch' && /^[\w-]{11}$/.test(url.searchParams.get('v') || '')) {
      type = 'track'; id = url.searchParams.get('v'); url.hostname = 'music.youtube.com'; url.search = new URLSearchParams({ v: id }).toString();
    } else if (url.hostname === 'music.youtube.com' && url.pathname.startsWith('/browse/') && /^[\w-]+$/.test(url.pathname.slice(8))) {
      type = 'album'; id = url.pathname.slice(8); url.search = '';
    } else if (url.hostname === 'music.youtube.com' && url.pathname === '/playlist' && /^[\w-]{8,200}$/.test(url.searchParams.get('list') || '')) {
      type = 'album'; id = url.searchParams.get('list'); url.search = new URLSearchParams({ list: id }).toString();
    }
  } else if (platform === 'spotify') {
    const match = /^\/(?:intl-[a-z]{2}\/)?(track|album)\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname);
    if (match) { type = match[1] === 'track' ? 'track' : 'album'; id = match[2]; url.pathname = `/${match[1]}/${id}`; url.search = ''; }
  } else {
    const match = /^\/([a-z]{2})\/(song|album)\/(?:[^/]+\/)?([0-9]{1,20})\/?$/.exec(url.pathname);
    if (match) {
      const song = url.searchParams.get('i');
      if (song && !/^[0-9]{1,20}$/.test(song)) invalid('Apple Music 곡 링크를 확인해 주세요.');
      type = match[2] === 'song' || song ? 'track' : 'album'; id = song || match[3];
      url.pathname = `/${match[1]}/${type === 'track' ? 'song' : 'album'}/${id}`; url.search = '';
    }
  }
  if (!id || requestedType && type !== requestedType) invalid('선택한 곡·앨범 종류와 음악 링크를 확인해 주세요.');
  url.hash = '';
  return { platform, id, type, sourceUrl: url.href };
}
export function safeImage(value, avatar = false) {
  if (typeof value !== 'string') return '';
  if (avatar && value.length <= 400_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && /(^|\.)(ytimg\.com|googleusercontent\.com|ggpht\.com|scdn\.co|spotifycdn\.com|mzstatic\.com)$/.test(url.hostname)) return url.href;
  } catch {}
  return '';
}
export function musicItem(value) {
  if (!value || typeof value !== 'object') invalid('음악 정보를 확인해 주세요.');
  const link = musicLink(value.sourceUrl, value.type === 'album' ? 'album' : value.type === 'track' ? 'track' : undefined);
  if (value.platform && value.platform !== link.platform) invalid('음악 링크와 플랫폼이 일치하지 않습니다.');
  const title = String(value.title || '').trim().slice(0, 200);
  if (!title) invalid('곡 또는 앨범 이름을 입력해 주세요.');
  return { type: link.type, platform: link.platform, title, artist: String(value.artist || '').trim().slice(0, 200), sourceUrl: link.sourceUrl, coverUrl: safeImage(value.coverUrl) };
}
