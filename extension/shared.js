export const DEFAULT_SETTINGS = Object.freeze({
  serverUrl: 'https://sharflower-music-rooms.lucidchant5.chatgpt.site', overlayEnabled: true, hideOfflineUsers: false,
  hideInactiveUsers: false, maxVisibleFriends: 0, overlayMinimized: false,
  sharePlayback: true, shareLastActive: true, hiddenSites: [], theme: 'auto', uiLanguage: 'auto', songTitleLanguage: 'auto', preferredSource: 'auto'
});

export const SONG_TITLE_LANGUAGES = Object.freeze({ auto: '현재 표시 그대로', ko: '한국어', en: '영어', ja: '일본어' });

export { musicItem, safeImage, verifyMusicArtwork, musicLink, platformOfUrl, PLATFORM_NAMES, MUSIC_PATTERNS } from './music-protocol.js';

export function relativeTime(value, now = Date.now(), locale = 'ko') {
  if (locale !== 'ko') {
    if (!value) return locale === 'ja' ? 'アクティビティなし' : 'No recent activity';
    const minutes = Math.max(0, Math.floor((now - value) / 60000));
    if (!minutes) return locale === 'ja' ? 'たった今' : 'Just now';
    const [unit, amount] = minutes < 60 ? ['minute', minutes] :
      minutes < 1440 ? ['hour', Math.floor(minutes / 60)] : ['day', Math.floor(minutes / 1440)];
    return new Intl.RelativeTimeFormat(locale, { style: 'short' }).format(-amount, unit);
  }
  if (!value) return '활동 기록 없음';
  const minutes = Math.max(0, Math.floor((now - value) / 60_000));
  return minutes < 1 ? '방금 전' : minutes < 60 ? `${minutes}분 전` :
    minutes < 1440 ? `${Math.floor(minutes / 60)}시간 전` : `${Math.floor(minutes / 1440)}일 전`;
}

export function visibleMembers(state) {
  return (state.members || []).filter(member => member.id !== state.self?.id &&
    (!state.settings?.hideOfflineUsers || (state.connected && member.online)) &&
    (!state.settings?.hideInactiveUsers || member.playback?.state === 'playing'))
    .sort((a, b) => (a.joinedAt - b.joinedAt) || a.id.localeCompare(b.id));
}
