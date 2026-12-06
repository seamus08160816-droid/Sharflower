const LANGUAGES = new Set(['ko', 'en', 'ja']);
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: '\u00a0' };
function decode(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()];
    const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : entity;
  });
}
function videoId(item) {
  if (!item || item.type === 'album') return null;
  try {
    const url = new URL(item.sourceUrl);
    const id = url.searchParams.get('v');
    return url.origin === 'https://music.youtube.com' && url.pathname === '/watch' && /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch { return null; }
}

// Read metadata only; never execute the fetched page or change the music player's language.
export function titleFromPage(html, expectedId) {
  const metadata = {};
  for (const tag of html.match(/<meta\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi) || []) {
    const attributes = {};
    for (const match of tag.matchAll(/([^\s=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) {
      attributes[match[1].toLowerCase()] = decode(match[2] ?? match[3] ?? match[4]);
    }
    const property = attributes.property?.toLowerCase();
    if (property === 'og:title' || property === 'og:url') metadata[property] = attributes.content;
  }
  if (videoId({ sourceUrl: metadata['og:url'] }) !== expectedId) return null;
  return metadata['og:title']?.trim().slice(0, 200) || null;
}

export function createSongTitles({ fetchPage = (...args) => fetch(...args), onChange = () => {}, now = Date.now } = {}) {
  const cache = new Map();
  const pending = new Map();
  return {
    get(item, language) {
      const id = videoId(item);
      if (!id || !LANGUAGES.has(language)) return item;
      const key = `${language}:${id}`;
      const cached = cache.get(key);
      if ((!cached || cached.expiresAt <= now()) && !pending.has(key)) {
        const lookup = Promise.resolve().then(async () => {
          let title = null;
          try {
            const url = new URL('https://music.youtube.com/watch');
            url.search = new URLSearchParams({ v: id, hl: language }).toString();
            const response = await fetchPage(url.href, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000) });
            if (response.ok) title = titleFromPage(await response.text(), id);
          } catch { /* Missing translations and network failures retain the supplied title. */ }
          cache.delete(key);
          cache.set(key, { title, expiresAt: now() + (title ? 86_400_000 : 60_000) });
          while (cache.size > 200) cache.delete(cache.keys().next().value);
          pending.delete(key);
          if (title) onChange(language);
        });
        pending.set(key, lookup);
      }
      return cached?.title ? { ...item, title: cached.title } : item;
    }
  };
}
