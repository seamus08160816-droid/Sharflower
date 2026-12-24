const ui = SharflowerI18n.create();
const { t } = ui;
const staticLabels = [...document.querySelectorAll('title,h1,.setup>p:not([id]),li,#close,#settings')]
  .map(node => [node, node.textContent]);
function localize() {
  document.documentElement.lang = ui.use(state?.settings?.uiLanguage);
  for (const [node, key] of staticLabels) if (node.textContent !== t(key)) node.textContent = t(key);
  if (floatingWindow && !floatingWindow.closed && empty) {
    const doc = floatingWindow.document;
    doc.documentElement.lang = ui.language;
    if (doc.title !== t('Sharflower · 항상 위')) doc.title = t('Sharflower · 항상 위');
    const close = doc.querySelector('button');
    close.textContent = t('닫기');
    close.setAttribute('aria-label', t('항상 위 창 닫기'));
    empty.textContent = t('음악을 재생하거나 친구를 방에 초대해 보세요.');
  }
}
const openButton = document.querySelector('#open');
const closeButton = document.querySelector('#close');
const status = document.querySelector('#window-status');
const errorBox = document.querySelector('#error');
let state;
let floatingWindow;
let overlay;
let caption;
let empty;
let opening = false;
let refreshPending;
let refreshAgain = false;

async function request(type, payload = {}) {
  const result = await chrome.runtime.sendMessage({ type, ...payload });
  if (!result?.ok) throw new Error(result?.error || t('확장 프로그램에 다시 연결해 주세요.'));
  return result.data;
}
function showError(error) { errorBox.textContent = ui.status(error.message) || String(error); errorBox.hidden = false; }
function update() {
  localize();
  document.documentElement.dataset.theme = state?.settings?.theme || 'auto';
  if (floatingWindow && !floatingWindow.closed) floatingWindow.document.documentElement.dataset.theme = state?.settings?.theme || 'auto';
  const supported = Boolean(window.documentPictureInPicture?.requestWindow);
  const isOpen = Boolean(floatingWindow && !floatingWindow.closed);
  openButton.disabled = opening || !supported || !state?.self;
  openButton.textContent = isOpen ? t('항상 위 창으로 이동') : t('항상 위 창 열기');
  closeButton.hidden = !isOpen;
  status.textContent = isOpen ? t('다른 앱 위에 음악 창을 표시하고 있어요.') : t('창이 닫혀 있어요.');
  document.querySelector('#summary').textContent = !state?.self ? t('먼저 Sharflower 설정에서 이름을 입력하고 연결해 주세요.') :
    `${state.room?.name || t('참여한 방 없음')} · ${state.self.playback?.track?.title || t('음악을 먼저 재생해 주세요.')}`;
  if (!supported) showError(new Error(t('이 환경에서는 항상 위 창을 지원하지 않아요. 데스크톱 Chrome에서 열어 주세요.')));
  if (!isOpen || !overlay || !state) return;
  caption.textContent = state.connected ? state.room?.name || t('연결됨') : t('재연결 중');
  overlay.setState({ ...state, active: true, settings: { ...state.settings, overlayEnabled: true } });
  empty.hidden = Boolean(overlay.rows.size || state.settings?.overlayMinimized);
}
function refresh() {
  if (refreshPending) { refreshAgain = true; return refreshPending; }
  refreshPending = request('GET_APP').then(value => { state = value; update(); }).catch(showError).finally(() => {
    refreshPending = null;
    if (refreshAgain) { refreshAgain = false; refresh(); }
  });
  return refreshPending;
}
async function action(type, payload = {}) {
  const commands = { music: 'OPEN_MUSIC', 'focus-source': 'FOCUS_MUSIC_SOURCE', 'queue-next': 'QUEUE_NEXT', 'start-follow': 'START_FOLLOW', 'stop-follow': 'STOP_FOLLOW', 'select-follow-match': 'SELECT_FOLLOW_MATCH', 'retry-follow-match': 'RETRY_FOLLOW_MATCH', 'recommend-current': 'RECOMMEND_CURRENT', reaction: 'SEND_REACTION', 'switch-room': 'SWITCH_ROOM', control: 'CONTROL', minimize: 'SET_OVERLAY_MINIMIZED' };
  if (commands[type]) return request(commands[type], payload);
  if (type === 'profile') return request('OPEN_SETTINGS', { profile: payload.userId });
  if (type === 'settings') return request('OPEN_SETTINGS', payload);
}
async function openFloating() {
  if (opening) return;
  if (floatingWindow && !floatingWindow.closed) { floatingWindow.focus(); return; }
  errorBox.hidden = true;
  opening = true; update();
  let target;
  try {
    // Request directly in the click handler, before any messaging or network await.
    const friends = (state.members || []).filter(member => member.id !== state.self?.id &&
      (!state.settings?.hideOfflineUsers || state.connected && member.online) &&
      (!state.settings?.hideInactiveUsers || member.playback?.state === 'playing')).length;
    const visible = state.settings?.maxVisibleFriends > 0 ? Math.min(friends, state.settings.maxVisibleFriends) : friends;
    const height = Math.max(200, Math.min(screen.availHeight - 100, 128 + (state.self?.playback?.track || state.rooms?.length || state.room ? 136 : 0) + visible * 68));
    target = await documentPictureInPicture.requestWindow({ width: 420, height, preferInitialWindowPlacement: true });
    floatingWindow = target;
    const keepUsableWidth = () => {
      if (target.closed || target.innerWidth >= 320) return;
      try { target.resizeTo(320 + Math.max(0, target.outerWidth - target.innerWidth), target.outerHeight); } catch { /* Responsive controls remain available if the browser limits resizing. */ }
    };
    target.addEventListener('resize', keepUsableWidth);
    target.document.title = t('Sharflower · 항상 위');
    target.document.documentElement.lang = ui.language;
    target.document.documentElement.dataset.floating = 'true';
    const style = target.document.createElement('style');
    const stylesheetText = sheet => [...sheet.cssRules].map(rule => rule.styleSheet ? stylesheetText(rule.styleSheet) : rule.cssText).join('\n');
    style.textContent = [...document.styleSheets].map(stylesheetText).join('\n');
    target.document.head.append(style);
    const header = target.document.createElement('header'); header.className = 'pip-header';
    const label = target.document.createElement('span'); label.className = 'pip-caption';
    const brand = target.document.createElement('strong'); const logo = target.document.createElement('img');
    logo.src = chrome.runtime.getURL('icons/icon-48.png');
    logo.width = logo.height = 18;
    logo.alt = 'Sharflower'; brand.append(logo);
    caption = target.document.createElement('span'); caption.className = 'pip-status';
    const close = target.document.createElement('button'); close.type = 'button'; close.textContent = t('닫기'); close.setAttribute('aria-label', t('항상 위 창 닫기'));
    close.addEventListener('click', () => target.close());
    label.append(brand, caption); header.append(label, close);
    empty = target.document.createElement('p'); empty.className = 'pip-empty'; empty.textContent = t('음악을 재생하거나 친구를 방에 초대해 보세요.');
    target.document.body.append(header, empty);
    target.addEventListener('pagehide', () => {
      if (floatingWindow !== target) return;
      overlay?.destroy(); overlay = null; floatingWindow = null; caption = null; empty = null; update();
    }, { once: true });
    if (target.closed || floatingWindow !== target) return;
    overlay = new SharflowerOverlay({ onAction: action, surfaceWindow: target, floating: true });
    update();
  } catch (error) {
    target?.close();
    showError(new Error(error.name === 'NotAllowedError' ? t('항상 위 창 열기 버튼을 직접 눌러 주세요.') : error.message || t('항상 위 창을 열지 못했어요.')));
  } finally { opening = false; update(); }
}
openButton.addEventListener('click', openFloating);
closeButton.addEventListener('click', () => floatingWindow?.close());
document.querySelector('#settings').addEventListener('click', () => request('OPEN_SETTINGS', { tab: 'settings' }).catch(showError));
chrome.runtime.onMessage.addListener(message => {
  if (message.type === 'APP_STATE_CHANGED') refresh();
  if (message.type === 'REACTION_EVENTS') overlay?.receiveReactions(message.events);
});
window.addEventListener('pagehide', () => floatingWindow?.close());
update();
setInterval(refresh, 15_000);
refresh();
