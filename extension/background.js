import './i18n.js';
import { authorizePanel, togglePanel } from './toolbar-panel.js';
import { playbackTiming, outgoingTiming, localTiming } from './playback-timing.js';
import { DEFAULT_SETTINGS, SONG_TITLE_LANGUAGES, musicItem, musicLink, platformOfUrl, MUSIC_PATTERNS } from './shared.js';
import { createSongTitles } from './song-titles.js';
import { AppPlayers } from './app-players.js';
import { ControlQueue } from './control-queue.js';
import { ListenAlong } from './listen-along.js';
import { canMatchPlatforms } from './track-matching.js';
import { searchTracksInPage } from './search-tracks.js';
import { syncPlaybackInPage, cancelPlaybackSyncInPage } from './sync-playback.js';
import { queueNextInPage } from './queue-next.js';
import { queueAppleMusicInPage, queueSpotifyInPage } from './web-queue.js';

let serverRoundTripMs = 0;
let settings = { ...DEFAULT_SETTINGS };
let token = null;
let credentials = {};
let snapshot = { self: null, room: null, members: [] };
let connected = false;
let socket;
let heartbeat;
let reconnectTimer;
let publishTimer;
let publishChain = Promise.resolve();
let registrationChain = Promise.resolve();
let lastOwnTrack = null;
const sources = new Map();
let representativeId;
let retryDelay = 1000;
let polling;
let queueBusy = false;
const controlQueue = new ControlQueue();
let roomSwitchChain = Promise.resolve();
let reactionFeed;
let reactionStateTimer;
const seenReactions = new Set();
let followPersistence = Promise.resolve();
const listenAlong = new ListenAlong({
  getContext() {
    const source = chooseSource();
    return { server: settings.serverUrl, accountId: snapshot.self?.id, roomId: snapshot.room?.id, connected,
      members: (snapshot.members || []).map(member => ({ ...member, playback: member.playback && { ...member.playback,
        track: member.playback.track && { ...member.playback.track, platform: platformOfUrl(member.playback.track.sourceUrl) } } })),
      source: source && { ...source, tabId: representativeId, sync: source.capabilities.sync } };
  },
  apply: applyFollowPlayback,
  resolveTrack: findFollowTrack,
  cancel: cancelFollowPlayback,
  persist(value) { followPersistence = followPersistence.catch(() => {}).then(() => chrome.storage.local.set({ listenAlong: value })); },
  onChange() { broadcast().catch(() => {}); }
});
async function cancelFollowPlayback(job) {
  if (!job?.source || job.source.kind === 'app') return;
  await chrome.scripting.executeScript({ target: { tabId: job.source.tabId, ...(job.source.documentId ? { documentIds: [job.source.documentId] } : { frameIds: [0] }) },
    world: 'MAIN', func: cancelPlaybackSyncInPage, args: [job.operationId] }).catch(() => {});
}
async function findFollowTrack(job) {
  await listenAlong.canceling;
  if (job.controller.signal.aborted) return { candidates: [] };
  const source = sources.get(job.source.tabId);
  if (!source || source.documentId !== job.source.documentId) throw new Error('음악 플레이어 연결이 변경되었어요. 다시 동기화해 주세요.');
  if (source.kind === 'app') {
    try { return { candidates: await appPlayers.search(source, job) }; }
    catch (error) {
      return { candidates: [], retryable: error instanceof TypeError || error.name === 'TimeoutError',
        error: error.message || 'Spotify에서 곡을 찾지 못했어요.' };
    }
  }
  const tab = await chrome.tabs.get(job.source.tabId).catch(() => null);
  if (job.controller.signal.aborted) return { candidates: [] };
  if (platformOfUrl(tab?.url) !== job.session.platform) throw new Error('곡을 찾을 음악 탭을 다시 확인해 주세요.');
  let timer;
  try {
    const result = await Promise.race([
      chrome.scripting.executeScript({ target: { tabId: job.source.tabId, ...(job.source.documentId ? { documentIds: [job.source.documentId] } : { frameIds: [0] }) }, world: 'MAIN',
        func: searchTracksInPage, args: [{ platform: job.session.platform, ...job.query, broad: job.broad, token: job.operationId }] }),
      new Promise(resolve => { timer = setTimeout(() => resolve([]), 9000); })
    ]);
    return result?.[0]?.result || { candidates: [], error: '음악 플레이어의 검색에 연결할 수 없어요.' };
  } catch {
    return { candidates: [], error: '음악 탭에서 검색을 실행하지 못했어요. 탭을 확인하고 다시 시도해 주세요.' };
  } finally { clearTimeout(timer); }
}
async function applyFollowPlayback(job) {
  await listenAlong.canceling;
  const current = sources.get(job.source.tabId);
  if (job.source.kind === 'app') {
    if (job.controller.signal.aborted) return;
    if (!current || current.documentId !== job.source.documentId) throw new Error('앱 연결이 변경됐어요. 동기화를 다시 시작해 주세요.');
    return appPlayers.follow(current, job);
  }
  const tab = await chrome.tabs.get(job.source.tabId).catch(() => null);
  if (job.controller.signal.aborted || listenAlong.session?.id !== job.session.id) return;
  if (!current || current.documentId !== job.source.documentId || platformOfUrl(tab?.url) !== job.session.platform) throw new Error('음악 탭 연결이 변경됐어요. 동기화를 다시 시작해 주세요.');
  const link = musicLink(job.track.sourceUrl, 'track');
  if (link.platform !== job.session.platform) throw new Error('같은 플랫폼의 음악만 동기화할 수 있어요.');
  let timer;
  try {
    const result = await Promise.race([
      chrome.scripting.executeScript({ target: { tabId: job.source.tabId, ...(job.source.documentId ? { documentIds: [job.source.documentId] } : { frameIds: [0] }) }, world: 'MAIN',
        func: syncPlaybackInPage, args: [{ platform: link.platform, id: link.id, state: job.state, timing: job.timing, crossPlatform: Boolean(job.originalTrack), token: job.operationId, title: job.track.title, artist: job.track.artist }] }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('플레이어 응답이 늦어 동기화를 중지했어요.')), 12_000); })
    ]);
    if (job.controller.signal.aborted) return;
    if (!result?.[0]?.result?.ok) throw new Error(result?.[0]?.result?.error || '웹 플레이어에서 이 곡을 재생할 수 없어요.');
    return result[0].result;
  } finally { clearTimeout(timer); }
}
const reactionKey = value => `${settings.serverUrl}:${value.self?.id || ''}:${value.room?.id || ''}`;
async function receiveReactions(events) {
  const key = reactionKey(snapshot);
  const accepted = [];
  for (const event of events || []) {
    if (!event?.id || event.roomId !== snapshot.room?.id || seenReactions.has(event.id) ||
      !['heart', 'exclamation', 'firework', 'thumbsup', 'victory', 'laugh'].includes(event.emoji)) continue;
    try { musicItem(event.item); } catch { continue; }
    seenReactions.add(event.id); accepted.push(event);
    if (seenReactions.size > 2000) seenReactions.delete(seenReactions.values().next().value);
    if (event.recipientId === snapshot.self?.id) snapshot.self.receivedReactionVersion = Math.max(snapshot.self.receivedReactionVersion || 0, event.sequence);
  }
  if (!accepted.length) return;
  const active = await activeTabIds(), tabs = await chrome.tabs.query({});
  if (key !== reactionKey(snapshot)) return;
  await Promise.allSettled(tabs.filter(tab => isVisible(tab, active)).map(tab => chrome.tabs.sendMessage(tab.id,
    { type: 'REACTION_EVENTS', events: accepted }, { frameId: 0 })));
  chrome.runtime.sendMessage({ type: 'REACTION_EVENTS', events: accepted }).catch(() => {});
  if (!reactionStateTimer) reactionStateTimer = setTimeout(() => {
    reactionStateTimer = null;
    chrome.storage.local.set({ snapshot }).then(broadcast).catch(() => {});
  }, 700);
}
async function pullReactions() {
  const feed = reactionFeed;
  if (!feed?.roomId || feed.pending || feed.cursor >= (snapshot.room?.reactionCursor || 0)) return;
  feed.pending = true;
  try {
    for (let page = 0; page < 5; page++) {
      const result = await api(`/v1/reactions?roomId=${encodeURIComponent(feed.roomId)}&after=${feed.cursor}`);
      if (reactionFeed !== feed) return;
      await receiveReactions(result.events);
      feed.cursor = result.cursor;
      if (!result.hasMore) break;
    }
  } finally { feed.pending = false; }
}
const songTitles = createSongTitles({ onChange: language => {
  if (settings.songTitleLanguage === language) { schedulePublish(); broadcast().catch(() => {}); }
} });

function musicTab(url) {
  try { return MUSIC_PATTERNS.some(pattern => new URL(url).origin === pattern.slice(0, -2)); }
  catch { return false; }
}

function serverAddress(value) {
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('서버는 HTTPS 주소 또는 로컬 개발 서버를 사용해 주세요.');
  }
  return url.origin;
}
async function api(path, { method = 'GET', body } = {}) {
  const requestStarted = performance.now();
  const response = await fetch(`${settings.serverUrl}${path}`, { method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10_000) });
  const result = await response.json();
  const elapsed = Math.min(3000, performance.now() - requestStarted);
  if (response.ok) serverRoundTripMs = serverRoundTripMs ? serverRoundTripMs * .7 + elapsed * .3 : elapsed;
  if (!response.ok) throw new Error(result.error || '서버에 연결할 수 없습니다.');
  return result;
}
async function rememberTrack(track) {
  if (JSON.stringify(lastOwnTrack) === JSON.stringify(track)) return;
  lastOwnTrack = track;
  await chrome.storage.local.set({ lastOwnTrack });
}
const appPlayers = new AppPlayers({ chrome, onChange: () => { chrome.runtime.sendMessage({ type: 'APP_STATE_CHANGED' }).catch(() => {}); },
  async onSource(provider, value) {
    const id = `app:${provider}`, previous = sources.get(id);
    if (value && previous && previous.documentId !== value.documentId && listenAlong.session?.sourceTabId === id) listenAlong.stop('재생 기기가 변경되어 동기화를 중지했어요.');
    if (!value) sources.delete(id);
    else sources.set(id, { ...value, publicId: previous?.documentId === value.documentId ? previous.publicId : crypto.randomUUID(), reportedAt: Date.now(), startedAt: value.state === 'playing' &&
      (previous?.state !== 'playing' || previous?.track?.sourceUrl !== value.track?.sourceUrl) ? Date.now() : previous?.startedAt || 0 });
    const source = chooseSource();
    if (source?.track && (source.state === 'playing' || source.provider === 'atelier')) await rememberTrack(source.track);
    else if (lastOwnTrack?.platform === 'atelier') { lastOwnTrack = null; await chrome.storage.local.set({ lastOwnTrack }); }
    schedulePublish(); listenAlong.update(); await broadcast();
  }
});
function chooseSource() {
  const now = Date.now();
  for (const [id, value] of sources) if (value.reportedAt < now - 65_000) sources.delete(id);
  const preferred = settings.preferredSource || 'auto';
  const candidates = [...sources].filter(([id, source]) => preferred === 'auto' || preferred === 'web' && source.kind !== 'app' || preferred === 'spotify-app' && id === 'app:spotify' || preferred === 'apple-music-app' && id === 'app:apple' || preferred === 'atelier-app' && id === 'app:atelier');
  const playing = candidates.filter(([, source]) => source.state === 'playing').sort((a, b) => b[1].startedAt - a[1].startedAt);
  if (playing.length) representativeId = playing[0][0];
  else if (!candidates.some(([id]) => id === representativeId) || !sources.get(representativeId)?.track) representativeId = candidates.sort((a, b) => Number(Boolean(b[1].track)) - Number(Boolean(a[1].track)) || b[1].reportedAt - a[1].reportedAt)[0]?.[0];
  return sources.get(representativeId);
}
function overlayState() {
  const source = chooseSource();
  const localTitle = source?.localTitle || '';
  const self = snapshot.self ? { ...snapshot.self, online: true,
    playback: { localTitle, appleDisplay: source?.appleDisplay, track: source?.appleDisplay ? source.track : songTitles.get(lastOwnTrack?.platform === 'atelier' && source?.provider !== 'atelier' ? null : lastOwnTrack, settings.songTitleLanguage), state: source?.state === 'playing' ? 'playing' : 'paused' } } : null;
  return { ...snapshot, self, connected, settings, following: listenAlong.view(),
    controls: { kind: source?.kind || 'web', queueReason: source?.queueReason || '', queueAlbums: source?.provider !== 'spotify', sourceId: source ? source.publicId || `${representativeId}:${source.documentId || source.platform}` : null, connected: Boolean(source), sync: Boolean(source?.capabilities?.sync), crossPlatformSync: Boolean(source?.capabilities?.sync && canMatchPlatforms(source?.platform, source?.platform)), platform: source?.platform || platformOfUrl(source?.track?.sourceUrl), queue: Boolean(source?.track && source?.capabilities?.queue), play: Boolean(source?.capabilities?.play),
      previous: Boolean(source?.capabilities?.previous), next: Boolean(source?.capabilities?.next), currentTrack: songTitles.get(source?.track || null, settings.songTitleLanguage) } };
}
async function activeTabIds() {
  return new Set((await chrome.tabs.query({ active: true })).map(tab => tab.id));
}
function isVisible(tab, activeIds) {
  if (!tab?.url || !activeIds.has(tab.id)) return false;
  try { return /^https?:$/.test(new URL(tab.url).protocol) && !settings.hiddenSites.includes(new URL(tab.url).hostname); }
  catch { return false; }
}
async function broadcast({ languageChanged = false } = {}) {
  // Hidden documents suspend on visibilitychange and fetch fresh state on return.
  const tabs = await chrome.tabs.query(languageChanged ? {} : { active: true });
  const active = new Set(tabs.filter(tab => tab.active).map(tab => tab.id));
  const data = overlayState();
  await Promise.allSettled(tabs.map(tab => chrome.tabs.sendMessage(tab.id, {
    type: 'OVERLAY_STATE', data: isVisible(tab, active) ? { ...data, active: true }
      : { active: false, settings: { uiLanguage: settings.uiLanguage } }
  }, { frameId: 0 })));
  chrome.runtime.sendMessage({ type: 'APP_STATE_CHANGED' }).catch(() => {});
}
async function acceptSnapshot(value) {
  if (!value?.self) return;
  if (value.self.id === snapshot.self?.id && (value.roomRevision || 0) < (snapshot.roomRevision || 0)) return;
  if (value.self.id === snapshot.self?.id && (value.roomRevision || 0) === (snapshot.roomRevision || 0) &&
    Number.isFinite(value.serverTime) && Number.isFinite(snapshot.serverTime) && value.serverTime < snapshot.serverTime) return;
  if (value.self.id === snapshot.self?.id) value.self.receivedReactionVersion = Math.max(value.self.receivedReactionVersion || 0, snapshot.self.receivedReactionVersion || 0);
  const key = reactionKey(value);
  if (reactionFeed?.key !== key) {
    reactionFeed = { key, roomId: value.room?.id, cursor: value.room?.reactionCursor || 0 };
    seenReactions.clear();
  }
  const receivedAt = Date.now();
  const localMember = member => member && ({ ...member, playback: member.playback && { ...member.playback, timing: localTiming(member.playback, value.serverTime, receivedAt, serverRoundTripMs / 2) } });
  snapshot = { ...value, self: localMember(value.self), members: (value.members || []).map(localMember) };
  listenAlong.update();
  settings.sharePlayback = value.self.sharePlayback;
  settings.shareLastActive = value.self.shareLastActive;
  await chrome.storage.local.set({ snapshot, settings });
  await broadcast();
  await pullReactions();
}
function connect() {
  if (!token || polling || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
  clearTimeout(reconnectTimer);
  if (snapshot.transport === 'polling') {
    const session = { timer: null, presenceAt: 0 }; polling = session;
    const tick = async () => {
      let delay = Math.max(3000, Number(snapshot.pollIntervalMs) || 3000);
      try {
        if (Date.now() - session.presenceAt >= 20_000) {
          await api('/v1/presence', { method: 'POST', body: { online: true } });
          session.presenceAt = Date.now();
        }
        if (polling !== session) return;
        const next = await api('/v1/state');
        if (polling !== session) return;
        connected = true; retryDelay = 1000;
        await acceptSnapshot(next);
      } catch {
        if (polling !== session) return;
        connected = false; listenAlong.update(); await broadcast();
        delay = retryDelay; retryDelay = Math.min(30_000, retryDelay * 2);
      }
      if (polling === session) session.timer = setTimeout(tick, delay);
    };
    tick().catch(() => {}); return;
  }
  const address = new URL('/realtime', settings.serverUrl); address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
  const current = new WebSocket(address.href); socket = current;
  current.onopen = () => { if (socket === current) current.send(JSON.stringify({ type: 'auth', token })); };
  current.onmessage = event => {
    if (socket !== current) return;
    try {
      const message = JSON.parse(event.data);
      if (message.type === 'snapshot') {
        connected = true; retryDelay = 1000;
        acceptSnapshot(message.data).catch(() => {});
        if (!heartbeat) heartbeat = setInterval(() => {
          if (current.readyState === WebSocket.OPEN) current.send(JSON.stringify({ type: 'ping' }));
        }, 20_000);
      } else if (message.type === 'reaction') receiveReactions([message.data]).catch(() => {});
    } catch { /* Ignore malformed state rather than rendering untrusted markup. */ }
  };
  current.onerror = () => {};
  current.onclose = event => {
    if (socket !== current) return;
    clearInterval(heartbeat); heartbeat = null; socket = null; connected = false; listenAlong.update(); broadcast().catch(() => {});
    if (event.code === 4001) return;
    reconnectTimer = setTimeout(connect, retryDelay + Math.random() * 400);
    retryDelay = Math.min(30_000, retryDelay * 2);
  };
}
function disconnect() {
  if (polling) { clearTimeout(polling.timer); polling = null; }
  clearInterval(heartbeat); heartbeat = null; clearTimeout(reconnectTimer);
  const old = socket; socket = null; old?.close(); connected = false;
  listenAlong.update();
}
function schedulePublish() {
  clearTimeout(publishTimer);
  publishTimer = setTimeout(() => {
    publishChain = publishChain.catch(() => {}).then(async () => {
      if (!token || !settings.sharePlayback) return;
      const source = chooseSource();
      if (source?.localTitle) {
        // A native title without a verified URL belongs only on my device.
        await api('/v1/playback', { method: 'POST', body: { state: 'unknown', track: null, timing: null } });
        return;
      }
      const track = source?.provider === 'atelier' ? source.track : source?.state === 'playing' ? source.track : lastOwnTrack;
      await api('/v1/playback', { method: 'POST', body: { state: source?.state || 'stopped', track: songTitles.get(track, settings.songTitleLanguage), timing: source?.track?.sourceUrl === track?.sourceUrl ? outgoingTiming(source, Date.now(), serverRoundTripMs / 2) : null, updateTitle: true, updateMetadata: source?.provider === 'atelier' } });
    }).catch(() => {});
  }, 150);
}
async function registerOverlayNow() {
  const granted = await chrome.permissions.getAll();
  const patterns = (granted.origins || []).filter(origin => origin === 'http://*/*' || origin === 'https://*/*');
  const registered = await chrome.scripting.getRegisteredContentScripts();
  if (registered.some(script => script.id === 'sharflower-overlay')) await chrome.scripting.unregisterContentScripts({ ids: ['sharflower-overlay'] });
  if (patterns.length) await chrome.scripting.registerContentScripts([{ id: 'sharflower-overlay', matches: patterns,
    excludeMatches: MUSIC_PATTERNS, js: ['i18n.js', 'overlay.js'], runAt: 'document_idle', allFrames: false }]);
  const tabs = await chrome.tabs.query({});
  await Promise.allSettled(tabs.filter(tab => /^https?:\/\//.test(tab.url || '')).map(tab => chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['i18n.js', 'overlay.js'] })));
}
function registerOverlay() {
  registrationChain = registrationChain.catch(() => {}).then(registerOverlayNow);
  return registrationChain;
}
async function restoreMusicSources(inject = false) {
  const tabs = await chrome.tabs.query({ url: MUSIC_PATTERNS });
  await Promise.allSettled(tabs.filter(tab => musicTab(tab.url)).map(async tab => {
    if (inject) {
      const youtube = platformOfUrl(tab.url) === 'youtube-music';
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: youtube ? ['music-bridge.js'] : ['spotify-track.js', 'web-music-bridge.js'] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: youtube ? ['source-controls.js', 'music-source.js', 'i18n.js', 'overlay.js'] : ['spotify-track.js', 'source-controls.js', 'web-music-source.js', 'i18n.js', 'overlay.js'] });
    }
    await chrome.tabs.sendMessage(tab.id, { type: 'SOURCE_REFRESH' }, { frameId: 0 });
  }));
}
function applyLanguage() {
  const ui = SharflowerI18n.create();
  ui.use(settings.uiLanguage);
  chrome.action?.setTitle?.({ title: ui.t('Sharflower 설정') }).catch(() => {});
}
const ready = (async () => {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  const saved = await chrome.storage.local.get(['settings', 'credentials', 'snapshot', 'lastOwnTrack', 'listenAlong']);
  settings = { ...DEFAULT_SETTINGS, ...saved.settings }; credentials = saved.credentials || {};
  if (!Object.hasOwn(SONG_TITLE_LANGUAGES, settings.songTitleLanguage)) settings.songTitleLanguage = DEFAULT_SETTINGS.songTitleLanguage;
  if (!SharflowerI18n.languages.includes(settings.uiLanguage)) settings.uiLanguage = 'auto';
  applyLanguage();
  token = credentials[settings.serverUrl] || null;
  snapshot = saved.snapshot || snapshot; lastOwnTrack = saved.lastOwnTrack || null;
  reactionFeed = { key: reactionKey(snapshot), roomId: snapshot.room?.id, cursor: snapshot.room?.reactionCursor || 0 };
  await chrome.alarms.create('sharflower-reconnect', { periodInMinutes: .5 });
  connect(); listenAlong.restore(saved.listenAlong);
  await appPlayers.init();
})();
ready.then(() => restoreMusicSources()).catch(() => {});

function trustedUI(sender) {
  try {
    const url = new URL(sender.url);
    return url.href.startsWith(chrome.runtime.getURL('')) && (!sender.tab || ['/settings.html', '/floating.html', '/panel.html'].includes(url.pathname));
  } catch { return false; }
}
async function handle(message, sender) {
  if (sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL('panel.html')) {
    if (!await authorizePanel(message, sender)) throw new Error('설정 패널 인증이 만료되었습니다.');
    if (message.type === 'PANEL_INIT') return true;
  }
  await ready;
  if (message.type === 'GET_OVERLAY') {
    if (sender.frameId === 0 && sender.tab?.id && /^https?:/.test(sender.url)) {
      chrome.action?.setPopup({ tabId: sender.tab.id, popup: '' }).catch(() => {});
    }
    const active = await activeTabIds(); return { ...overlayState(), active: isVisible(sender.tab, active) };
  }
  if (message.type === 'SET_OVERLAY_MINIMIZED') {
    if ((sender.tab && sender.frameId !== 0 && !trustedUI(sender)) || typeof message.minimized !== 'boolean') throw new Error('표시 상태를 변경할 수 없는 화면입니다.');
    settings = { ...settings, overlayMinimized: message.minimized };
    await chrome.storage.local.set({ settings }); await broadcast(); return overlayState();
  }
  if (message.type === 'SELECT_FOLLOW_MATCH' || message.type === 'RETRY_FOLLOW_MATCH') {
    if (sender.tab && sender.frameId !== 0 && !trustedUI(sender)) throw new Error('곡을 선택할 수 없는 화면입니다.');
    if (message.type === 'SELECT_FOLLOW_MATCH') listenAlong.selectMatch({ requestId: message.requestId, sourceUrl: message.sourceUrl, useCurrent: message.useCurrent === true });
    else listenAlong.retryMatch(message.requestId);
    return overlayState();
  }
  if (message.type === 'START_FOLLOW' || message.type === 'STOP_FOLLOW') {
    if (sender.tab && sender.frameId !== 0 && !trustedUI(sender)) throw new Error('동기화할 수 없는 화면입니다.');
    if (message.type === 'STOP_FOLLOW') { listenAlong.stop(); await listenAlong.canceling; }
    else {
      if (message.roomId !== snapshot.room?.id) throw new Error('방이 변경됐어요. 다시 선택해 주세요.');
      const source = chooseSource();
      if (queueBusy || source && controlQueue.has(`${representativeId}:${source.documentId || source.platform}`)) throw new Error('입력한 재생 명령이 끝난 뒤 동기화를 시작해 주세요.');
      listenAlong.start(message.userId);
    }
    return overlayState();
  }
  if (message.type === 'SWITCH_ROOM') {
    if (sender.tab && sender.frameId !== 0 && !trustedUI(sender)) throw new Error('방을 선택할 수 없는 화면입니다.');
    const server = settings.serverUrl, account = snapshot.self?.id;
    const switchRoom = async () => {
      if (settings.serverUrl !== server || snapshot.self?.id !== account) throw new Error('연결 정보가 변경되었습니다.');
      const rooms = snapshot.rooms || (snapshot.room ? [snapshot.room] : []);
      if (!rooms.some(room => room.id === message.roomId)) throw new Error('참여 중인 방만 선택할 수 있습니다.');
      const next = await api('/v1/rooms/switch', { method: 'POST', body: { roomId: message.roomId } });
      if (settings.serverUrl !== server || snapshot.self?.id !== account) throw new Error('연결 정보가 변경되었습니다.');
      await acceptSnapshot(next); return overlayState();
    };
    const result = roomSwitchChain.catch(() => {}).then(switchRoom);
    roomSwitchChain = result; return result;
  }
  if (message.type === 'SEND_REACTION') {
    if (sender.tab && sender.frameId !== 0) throw new Error('반응을 보낼 수 없는 화면입니다.');
    const friend = snapshot.members?.find(member => member.id === message.recipientId && member.id !== snapshot.self?.id);
    if (!friend || !snapshot.room || message.roomId !== snapshot.room.id || !friend.playback?.track ||
      musicLink(message.sourceUrl).sourceUrl !== friend.playback.track.sourceUrl) throw new Error('친구의 곡이 변경되었습니다. 다시 선택해 주세요.');
    const result = await api('/v1/reactions', { method: 'POST', body: { roomId: snapshot.room.id,
      recipientId: friend.id, sourceUrl: friend.playback.track.sourceUrl, emoji: message.emoji, requestId: crypto.randomUUID() } });
    await receiveReactions([result.event]); return null;
  }
  if (message.type === 'SOURCE_REPORT') {
    if (sender.frameId !== 0 || !musicTab(sender.url) || !sender.tab?.id) throw new Error('유효하지 않은 재생 소스입니다.');
    const currentTab = await chrome.tabs.get(sender.tab.id).catch(() => null);
    if (!musicTab(currentTab?.url) || platformOfUrl(currentTab.url) !== platformOfUrl(sender.url)) return null;
    const platform = platformOfUrl(currentTab.url);
    const data = message.data; const previous = sources.get(sender.tab.id);
    if (!data || !['playing', 'paused', 'stopped', 'unknown'].includes(data.state)) throw new Error('잘못된 재생 상태입니다.');
    if (previous && previous.documentId === sender.documentId && previous.sequence >= data.sequence) return null;
    let track = null;
    if (data.track) {
      track = musicItem(data.track);
      if (track.platform !== platform) throw new Error('재생 탭과 음악 플랫폼이 일치하지 않습니다.');
    }
    if (data.state === 'playing' && !track) data.state = 'unknown';
    const startedAt = data.state === 'playing' && (previous?.state !== 'playing' || previous?.track?.sourceUrl !== track?.sourceUrl) ? Date.now() : previous?.startedAt || 0;
    let timing = null;
    try { const value = playbackTiming(data.timing); if (value && Number.isFinite(data.timing.sampledAt) && Math.abs(Date.now() - data.timing.sampledAt) <= 65_000) timing = { ...value, sampledAt: data.timing.sampledAt }; } catch {}
    sources.set(sender.tab.id, { timing, platform, state: data.state, track, sequence: data.sequence, documentId: sender.documentId,
      reportedAt: Date.now(), startedAt, capabilities: { sync: data.capabilities?.sync === true, queue: platform === 'youtube-music' || Boolean(data.capabilities?.queue), play: Boolean(data.capabilities?.play), previous: Boolean(data.capabilities?.previous), next: Boolean(data.capabilities?.next) } });
    const source = chooseSource();
    if (source?.state === 'playing' && source.track) await rememberTrack(source.track);
    schedulePublish(); listenAlong.update(); await broadcast(); return null;
  }
  if (message.type === 'RECOMMEND_CURRENT') {
    if (sender.tab && sender.frameId !== 0 && !trustedUI(sender)) throw new Error('추천할 수 없는 화면입니다.');
    const source = chooseSource(); let track = source?.track;
    if (!token || !snapshot.room || message.roomId !== snapshot.room.id) throw new Error('추천할 방을 먼저 선택해 주세요.');
    if (source?.appleDisplay && message.appleId === source.appleDisplay.id && !track) {
      const display = source.appleDisplay;
      const link = musicLink(message.sourceUrl, 'track');
      if (link.platform !== 'apple-music') throw new Error('Apple Music 곡 링크를 입력해 주세요.');
      const choice = display.choices.find(item => item.sourceUrl === link.sourceUrl);
      track = musicItem(choice || { title: display.title, artist: display.artist, sourceUrl: link.sourceUrl });
    } else if (!track || track.sourceUrl !== message.sourceUrl) throw new Error('현재 곡이 변경됐어요. 다시 선택해 주세요.');
    if (track.platform === 'atelier') throw new Error('atelier 로컬 곡은 재생 가능한 추천 링크로 공유할 수 없어요.');
    const server = settings.serverUrl, account = snapshot.self?.id, roomId = snapshot.room.id;
    await api('/v1/recommendations', { method: 'POST', body: { roomId, item: songTitles.get(track, settings.songTitleLanguage), requestId: crypto.randomUUID() } });
    if (settings.serverUrl === server && snapshot.self?.id === account && snapshot.room?.id === roomId) await acceptSnapshot(await api('/v1/state'));
    return null;
  }
  if (message.type === 'FOCUS_MUSIC_SOURCE') {
    const source = chooseSource();
    if (source?.kind === 'app') return appPlayers.focus(source);
    const tab = source ? await chrome.tabs.get(representativeId).catch(() => null) : null;
    if (!musicTab(tab?.url)) throw new Error('연결된 음악 웹 플레이어 탭이 없습니다. 음악을 먼저 재생해 주세요.');
    const window = await chrome.windows.get(tab.windowId);
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true, ...(window.state === 'minimized' ? { state: 'normal' } : {}) });
    return null;
  }
  if (message.type === 'OPEN_MUSIC') {
    const item = musicItem({ sourceUrl: message.url, title: '음악' });
    if (item.platform === 'atelier') throw new Error('친구의 로컬 음원은 웹에서 열거나 가져올 수 없어요.');
    await chrome.tabs.create({ url: item.sourceUrl }); return null;
  }
  if (message.type === 'QUEUE_NEXT') {
    const item = musicItem({ type: message.itemType, title: '음악', sourceUrl: message.url });
    const source = chooseSource();
    if (!source?.track) throw new Error('연결된 음악 플레이어에서 음악을 먼저 재생해 주세요.');
    if (item.platform !== source.platform) throw new Error('같은 플랫폼의 음악만 다음 곡으로 추가할 수 있어요.');
    if (!source.capabilities.queue) throw new Error(source.queueReason || '현재 플레이어의 대기열 기능에 연결할 수 없어요.');
    if (queueBusy) throw new Error('이전 곡 추가를 처리하고 있어요.');
    const tabId = representativeId;
    queueBusy = true;
    try {
      if (source.kind === 'app') { await appPlayers.queue(source, item); return null; }
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!musicTab(tab?.url) || platformOfUrl(tab.url) !== item.platform) throw new Error('음악 웹 플레이어 탭에 다시 연결해 주세요.');
      const target = { tabId, ...(source.documentId ? { documentIds: [source.documentId] } : { frameIds: [0] }) };
      const destination = musicLink(item.sourceUrl), current = musicLink(source.track.sourceUrl);
      const func = item.platform === 'spotify' ? queueSpotifyInPage : item.platform === 'apple-music' ? queueAppleMusicInPage : queueNextInPage;
      const args = [destination.id, current.id];
      if (item.platform !== 'youtube-music' || item.type === 'album') args.push(item.type);
      if (item.platform === 'spotify') args.push(`${String(message.title || '').slice(0, 200)} ${String(message.artist || '').slice(0, 200)}`.trim());
      const results = await chrome.scripting.executeScript({ target, world: 'MAIN', func, args });
      const result = results?.[0]?.result;
      if (!result?.ok) throw new Error(result?.error || '다음 곡으로 추가하지 못했어요. 음악 웹 플레이어를 확인해 주세요.');
      return null;
    } finally { queueBusy = false; }
  }
  if (message.type === 'OPEN_SETTINGS') {
    if (message.profile && message.profile === snapshot.self?.id &&
        sender.tab?.id && sender.frameId === 0 && /^https?:/.test(sender.url)) {
      if (!await togglePanel(sender.tab.id, 'profile')) throw new Error('패널을 열 수 없습니다.');
      return null;
    }
    const url = new URL(chrome.runtime.getURL('settings.html'));
    if (message.profile) url.searchParams.set('profile', String(message.profile));
    if (message.tab) url.hash = String(message.tab);
    await chrome.tabs.create({ url: url.href }); return null;
  }
  if (message.type === 'CONTROL') {
    if (sender.tab && sender.frameId !== 0 && !trustedUI(sender)) throw new Error('재생을 제어할 수 없는 화면입니다.');
    if (!['previous', 'play', 'pause', 'next'].includes(message.action)) throw new Error('지원하지 않는 제어입니다.');
    const source = chooseSource();
    if (!source || !['previous', 'play', 'pause', 'next'].includes(message.action)) throw new Error('음악 플레이어를 먼저 연결해 주세요.');
    const tabId = representativeId, documentId = source.documentId, account = snapshot.self?.id;
    const key = `${tabId}:${documentId || source.platform}`;
    const capability = ['play', 'pause'].includes(message.action) ? 'play' : message.action;
    const skip = capability !== 'play';
    if (!source.capabilities[capability] && (skip || !controlQueue.has(key))) throw new Error('현재 사용할 수 없는 기능입니다.');
    const execute = async signal => {
      if (listenAlong.session) listenAlong.stop();
      await listenAlong.canceling;
      const current = sources.get(tabId);
      if (source.kind === 'app') {
        if (signal.aborted || account !== snapshot.self?.id || representativeId !== tabId || !current || current.documentId !== documentId) throw new Error('앱 연결이 변경됐어요. 다시 눌러 주세요.');
        return appPlayers.control(current, message.action, signal);
      }
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (signal.aborted || account !== snapshot.self?.id || representativeId !== tabId || !current || current.documentId !== documentId ||
        !musicTab(tab?.url) || platformOfUrl(tab.url) !== source.platform) throw new Error('음악 탭 연결이 변경됐어요. 다시 눌러 주세요.');
      const response = await chrome.tabs.sendMessage(tabId, { type: 'SOURCE_CONTROL', action: message.action, commandId: crypto.randomUUID() },
        documentId ? { documentId } : { frameId: 0 });
      if (!response?.ok) throw new Error(response?.error || '재생 제어에 실패했습니다.');
      return { state: response.state };
    };
    return skip ? controlQueue.skip(key, execute) : controlQueue.enqueue(key, execute);
  }
  if (!trustedUI(sender)) throw new Error('설정창에서 실행해 주세요.');
  if (message.type === 'OPEN_FLOATING') {
    const url = chrome.runtime.getURL('floating.html');
    const tab = (await chrome.tabs.query({})).find(tab => tab.url === url);
    if (tab) {
      await chrome.windows.update(tab.windowId, { focused: true });
      await chrome.tabs.update(tab.id, { active: true });
    } else await chrome.tabs.create({ url });
    return null;
  }
  if (['SPOTIFY_CONFIGURE', 'SPOTIFY_CONNECT', 'SPOTIFY_DISCONNECT', 'APPLE_APP_CONNECT', 'APPLE_APP_DISCONNECT', 'ATELIER_APP_CONNECT', 'ATELIER_APP_DISCONNECT'].includes(message.type)) {
    if (message.type === 'ATELIER_APP_CONNECT') {
      const health = await api('/health');
      if (health.atelierNativeProtocol !== 1) throw new Error('공유 서버에 atelier 지원 업데이트가 필요해요. 서버를 먼저 갱신해 주세요.');
    }
    await appPlayers.handle(message.type, message); return null;
  }
  if (message.type === 'GET_APP') return { ...overlayState(), appConnections: appPlayers.view(), source: songTitles.get(chooseSource()?.track || null, settings.songTitleLanguage) };
  if (message.type === 'CONNECT') {
    const url = serverAddress(message.serverUrl);
    const previous = { settings: { ...settings }, token, snapshot };
    disconnect(); settings.serverUrl = url; token = credentials[url] || null;
    try {
      if (token) await acceptSnapshot(await api('/v1/state'));
      else {
        const result = await api('/v1/session', { method: 'POST', body: { displayName: message.displayName || '나' } });
        token = result.token; credentials[url] = token;
        // Apply the local preference to a new account, including on older servers with sharing off by default.
        const initialState = result.state.self.sharePlayback === settings.sharePlayback ? result.state :
          await api('/v1/me', { method: 'PATCH', body: { sharePlayback: settings.sharePlayback } });
        await acceptSnapshot(initialState);
      }
      await chrome.storage.local.set({ credentials, settings }); connect(); schedulePublish(); return overlayState();
    } catch (error) {
      settings = previous.settings; token = previous.token; snapshot = previous.snapshot;
      await chrome.storage.local.set({ settings, snapshot }); connect(); throw error;
    }
  }
  if (message.type === 'UPDATE_SETTINGS') {
    const patch = {};
    for (const key of ['overlayEnabled', 'hideOfflineUsers', 'hideInactiveUsers', 'overlayMinimized', 'sharePlayback', 'shareLastActive']) if (typeof message.patch?.[key] === 'boolean') patch[key] = message.patch[key];
    if (Number.isInteger(message.patch?.maxVisibleFriends) && message.patch.maxVisibleFriends >= 0 && message.patch.maxVisibleFriends <= 50) patch.maxVisibleFriends = message.patch.maxVisibleFriends;
    if (['auto', 'web', 'spotify-app', 'apple-music-app', 'atelier-app'].includes(message.patch?.preferredSource)) patch.preferredSource = message.patch.preferredSource;
    if (['auto', 'light', 'dark'].includes(message.patch?.theme)) patch.theme = message.patch.theme;
    if (SharflowerI18n.languages.includes(message.patch?.uiLanguage)) patch.uiLanguage = message.patch.uiLanguage;
    if (Object.hasOwn(SONG_TITLE_LANGUAGES, message.patch?.songTitleLanguage)) patch.songTitleLanguage = message.patch.songTitleLanguage;
    if (Array.isArray(message.patch?.hiddenSites)) patch.hiddenSites = message.patch.hiddenSites.filter(site => /^[a-z0-9.-]+$/i.test(site)).slice(0, 100);
    if ('sharePlayback' in patch || 'shareLastActive' in patch) {
      if (!token) throw new Error('먼저 서버에 연결해 주세요.');
      await acceptSnapshot(await api('/v1/me', { method: 'PATCH', body: patch }));
    }
    settings = { ...settings, ...patch }; await chrome.storage.local.set({ settings });
    if ('uiLanguage' in patch) applyLanguage();
    const selected = chooseSource();
    if ((selected?.state === 'playing' || selected?.provider === 'atelier') && selected.track) await rememberTrack(selected.track);
    else if (lastOwnTrack?.platform === 'atelier') { lastOwnTrack = null; await chrome.storage.local.set({ lastOwnTrack }); }
    listenAlong.update(); await broadcast({ languageChanged: 'uiLanguage' in patch }); schedulePublish(); return overlayState();
  }
  if (message.type === 'REFRESH_PERMISSION') { await registerOverlay(); await broadcast(); return null; }
  if (message.type === 'API') {
    const receivedRead = /^\/v1\/reactions\/received(?:\?before=\d{1,15})?$/.test(message.path) && (!message.method || message.method === 'GET');
    if (!receivedRead && !/^\/v1\/(rooms(?:\/join|\/leave|\/current|\/transfer|\/kick)?|recommendations(?:\/[\w-]+)?|profiles\/[\w-]+|me)$/.test(message.path)) throw new Error('허용되지 않은 요청입니다.');
    const result = await api(message.path, { method: message.method || 'GET', body: message.body });
    // Reading a profile must not announce a state change and trigger another read.
    if (!message.method || message.method === 'GET') return result;
    if (message.path === '/v1/me' && message.method === 'DELETE') {
      disconnect(); delete credentials[settings.serverUrl]; token = null; snapshot = { self: null, room: null, members: [] };
      listenAlong.stop();
      await chrome.storage.local.set({ credentials, snapshot });
      await broadcast();
    } else if (result?.self) await acceptSnapshot(result);
    else if (/^\/v1\/recommendations(?:\/[\w-]+)?$/.test(message.path) && ['POST', 'DELETE'].includes(message.method)) {
      // A successful write must update our own UI even while WebSocket reconnects.
      await acceptSnapshot(await api('/v1/state'));
    } else await broadcast();
    return result;
  }
  throw new Error('지원하지 않는 요청입니다.');
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === 'APP_STATE_CHANGED' || message.type === 'OVERLAY_STATE' || message.type === 'REACTION_EVENTS') return;
  handle(message, sender).then(data => respond({ ok: true, data })).catch(error => respond({ ok: false, error: error.message }));
  return true;
});
chrome.tabs.onActivated.addListener(() => { ready.then(broadcast).catch(() => {}); });
chrome.windows.onFocusChanged.addListener(() => { ready.then(broadcast).catch(() => {}); });
chrome.tabs.onRemoved.addListener(id => { if (listenAlong.session?.sourceTabId === id) listenAlong.stop('음악 탭이 닫혀 동기화를 중지했어요.'); sources.delete(id); chooseSource(); schedulePublish(); ready.then(broadcast).catch(() => {}); });
chrome.action?.onClicked.addListener(async tab => {
  if (await togglePanel(tab.id).catch(() => false)) return;
  await chrome.action.setPopup({ tabId: tab.id, popup: 'popup.html' });
  try { await chrome.action.openPopup(); } catch { await chrome.runtime.openOptionsPage(); }
});
chrome.tabs.onRemoved.addListener(id => chrome.storage.session?.remove('panel:' + id));
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status === 'loading') chrome.action?.setPopup({ tabId: id, popup: 'popup.html' }).catch(() => {});
  if (change.url && listenAlong.session?.sourceTabId === id && platformOfUrl(change.url) !== listenAlong.session.platform) listenAlong.stop('음악 플랫폼이 변경되어 동기화를 중지했어요.');
  if (change.url && !musicTab(change.url) && sources.has(id)) {
    sources.delete(id); chooseSource(); schedulePublish(); ready.then(broadcast).catch(() => {});
  } else if (change.status === 'complete') ready.then(broadcast).catch(() => {});
});
chrome.permissions.onAdded.addListener(() => { ready.then(registerOverlay).then(broadcast).catch(() => {}); });
chrome.permissions.onRemoved.addListener(() => { ready.then(registerOverlay).then(broadcast).catch(() => {}); });
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'sharflower-reconnect') ready.then(() => { connect(); appPlayers.poll('spotify').catch(() => {}); appPlayers.poll('apple').catch(() => {}); appPlayers.poll('atelier').catch(() => {}); broadcast().catch(() => {}); schedulePublish(); }); });
const attachOpenTabs = () => ready.then(() => restoreMusicSources(true)).then(registerOverlay).then(broadcast).catch(() => {});
chrome.runtime.onStartup.addListener(() => { ready.then(() => listenAlong.stop()).then(attachOpenTabs).catch(() => {}); });
chrome.runtime.onInstalled.addListener(({ reason }) => {
  attachOpenTabs();
  if (reason !== 'install') return;
  // Optional site access needs a button click in an extension page.
  chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] })
    .then(granted => granted ? undefined : chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') }))
    .catch(() => {}); // The same permission remains available in Settings.
});
