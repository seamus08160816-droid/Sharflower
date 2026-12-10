import { musicItem, platformOfUrl } from './music-protocol.js';

const platforms = ['youtube-music', 'spotify', 'apple-music'];
export const canMatchPlatforms = (from, to) => platforms.includes(from) && platforms.includes(to);
const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\b(?:official\s*(?:music\s*)?(?:video|audio)|lyrics?|mv)\b/gi, '').replace(/\s*[-–]\s*topic\s*$/i, '').replace(/[^\p{L}\p{N}]/gu, '');
function versions(value) {
  const text = String(value || '').normalize('NFKC').toLowerCase();
  const terms = [/live|라이브|실황/, /remix|리믹스/, /remaster|리마스터/, /acoustic|어쿠스틱/, /instrumental|반주/, /cover|커버/, /karaoke|노래방/, /sped|speed\s*up/, /slowed|slow\s*down/, /radio\s*edit/, /extended|확장/, /demo|데모/, /\bmono\b/, /\bstereo\b/];
  return terms.map((term, index) => term.test(text) ? index : null).filter(value => value !== null).join(',');
}
const duration = value => Number.isFinite(value) && value > 0 && value <= 86_400_000 ? Math.round(value) : null;
export function sameRecordingVersion(a, b) { return versions(a?.title) === versions(b?.title); }
export function matchingDuration(original, timing) { return duration(timing?.durationMs) || duration(original?.durationMs); }
export function candidateItem(raw, platform) {
  const item = musicItem(raw);
  if (item.type !== 'track' || item.platform !== platform || !platforms.includes(platform)) throw new Error('선택한 플레이어의 곡만 연결할 수 있어요.');
  return { ...item, album: String(raw.album || '').trim().slice(0, 200), durationMs: duration(raw.durationMs),
    officialAudio: platform !== 'youtube-music' || raw.officialAudio === true };
}
export function rankTrackCandidates(original, timing, rawCandidates, platform) {
  const title = normalize(original.title), artist = normalize(original.artist), length = matchingDuration(original, timing), seen = new Set(), candidates = [];
  for (const raw of (Array.isArray(rawCandidates) ? rawCandidates : []).slice(0, 30)) {
    let item; try { item = candidateItem(raw, platform); } catch { continue; }
    if (seen.has(item.sourceUrl)) continue; seen.add(item.sourceUrl);
    const exactTitle = Boolean(title && title === normalize(item.title));
    const exactArtist = Boolean(artist && artist === normalize(item.artist));
    const similarArtist = exactArtist || Boolean(artist.length > 2 && normalize(item.artist).includes(artist));
    const closeLength = Boolean(length && item.durationMs && Math.abs(length - item.durationMs) <= 2000);
    if (!exactTitle && !(similarArtist && closeLength)) continue;
    const sameVersion = sameRecordingVersion(original, item);
    const automatic = exactTitle && exactArtist && closeLength && sameVersion && item.officialAudio;
    const reason = !sameVersion ? '다른 버전일 수 있어요' : length && item.durationMs && !closeLength ? '재생 길이가 달라요' : !length || !item.durationMs ? '재생 길이 확인 필요' : !exactArtist ? '아티스트 확인 필요' : !item.officialAudio ? '음원 버전 확인 필요' : '곡 정보와 길이가 일치해요';
    candidates.push({ ...item, automatic, reason, score: Number(exactTitle) * 4 + Number(exactArtist) * 3 + Number(closeLength) * 2 + Number(sameVersion) + Number(Boolean(original.album && normalize(original.album) === normalize(item.album))) });
  }
  candidates.sort((a, b) => b.score - a.score || a.sourceUrl.localeCompare(b.sourceUrl));
  const automatic = candidates.filter(item => item.automatic);
  return { candidates: candidates.slice(0, 8), track: automatic.length === 1 ? automatic[0] : null };
}
export function matchKey(track, source) {
  let country = '';
  if (source.platform === 'apple-music') { try { country = new URL(source.track?.sourceUrl).pathname.split('/')[1]; } catch {} }
  return `${platformOfUrl(track.sourceUrl)}:${track.sourceUrl}:${source.platform}:${country}`;
}
