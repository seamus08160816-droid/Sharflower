export const PLATFORM_NAMES = Object.freeze({ 'youtube-music': 'YouTube Music', spotify: 'Spotify', 'apple-music': 'Apple Music', atelier: 'atelier' });
export const MUSIC_PATTERNS = ['https://music.youtube.com/*', 'https://open.spotify.com/*', 'https://music.apple.com/*'];
export function platformOfUrl(value) {
  try {
    const url = new URL(value);
    if (/^atelier:\/\/track\/[a-f0-9]{64}$/.test(value) && url.protocol === 'atelier:' && url.hostname === 'track' && /^\/[a-f0-9]{64}$/.test(url.pathname) && !url.search && !url.hash && !url.port && !url.username && !url.password) return 'atelier';
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return ({ 'music.youtube.com': 'youtube-music', 'www.youtube.com': 'youtube-music', 'youtube.com': 'youtube-music', 'open.spotify.com': 'spotify', 'music.apple.com': 'apple-music' })[url.hostname] || null;
  } catch { return null; }
}
const invalid = message => { throw Object.assign(new Error(message), { status: 400 }); };
export function musicLink(value, requestedType) {
  const platform = platformOfUrl(value);
  if (!platform) invalid('YouTube Music, Spotify, Apple Music의 HTTPS 링크를 입력해 주세요.');
  const url = new URL(value); let id, type;
  if (platform === 'atelier') { type = 'track'; id = url.pathname.slice(1); } else if (platform === 'youtube-music') {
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
export function safeImage(value, avatar = false, localCover = false) {
  if (typeof value !== 'string') return '';
  if (localCover && value.length <= 87_407 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    const body = value.slice(23), padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
    if (body.length % 4 === 0 && body.length / 4 * 3 - padding <= 65_536) {
      // Only a bounded JPEG frame is accepted, even if an untrusted client labels it as local artwork.
      try {
        const bytes = Uint8Array.from(atob(body), c => c.charCodeAt(0));
        if (bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return '';
        for (let offset = 2; offset + 8 < bytes.length;) {
          if (bytes[offset++] !== 255) return '';
          while (bytes[offset] === 255) offset++;
          const marker = bytes[offset++];
          if (marker === 218 || marker === 217) break;
          if (marker === 216 || marker >= 208 && marker <= 215) continue;
          const length = bytes[offset] * 256 + bytes[offset + 1];
          if (length < 2 || offset + length > bytes.length) return '';
          if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)) {
            const height = bytes[offset + 3] * 256 + bytes[offset + 4], width = bytes[offset + 5] * 256 + bytes[offset + 6];
            return width > 0 && height > 0 && width <= 256 && height <= 256 ? value : '';
          }
          offset += length;
        }
      } catch {}
    }
  }
  if (localCover) return '';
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
  const local = link.platform === 'atelier';
  const text = v => (local ? String(v || '') : String(v || '').trim()).slice(0, 200);
  if (local && ['title', 'artist', 'album', 'albumArtist'].some(key => typeof value[key] !== 'string' || value[key].length > 200)) invalid('atelier 태그 정보를 확인해 주세요.');
  const title = text(value.title); if (!title.trim()) invalid('곡 또는 앨범 이름을 입력해 주세요.');
  const coverUrl = safeImage(value.coverUrl, false, local);
  if (local && value.id && value.id !== link.id) invalid('atelier 곡 ID를 확인해 주세요.');
  if (local && coverUrl && !/^[a-f0-9]{64}$/.test(value.artworkHash || '')) invalid('atelier 커버 해시를 확인해 주세요.');
  return { type: link.type, platform: link.platform, title, artist: text(value.artist), sourceUrl: link.sourceUrl, coverUrl,
    ...(local ? { id: link.id, album: text(value.album), albumArtist: text(value.albumArtist), artworkHash: coverUrl ? value.artworkHash : '' } : {}) };
}

// Verify the bytes at the two ingress points (native host and playback API), before
// the same bounded image is forwarded to room members or stored in reaction history.
export async function verifyMusicArtwork(item) {
  if (item?.platform !== 'atelier' || !item.coverUrl) return item;
  const bytes = Uint8Array.from(atob(item.coverUrl.slice(23)), character => character.charCodeAt(0));
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (hash !== item.artworkHash) invalid('atelier 커버 데이터와 해시가 일치하지 않아요.');
  return item;
}
