import './i18n.js';
import { DEFAULT_SETTINGS, SONG_TITLE_LANGUAGES, musicItem, relativeTime, PLATFORM_NAMES, platformOfUrl } from './shared.js';

import { ProfileAutosave } from './profile-autosave.js';

const ui = SharflowerI18n.create();
const { t, status: translateStatus } = ui;
const app = document.querySelector('#app');
let state = { settings: { ...DEFAULT_SETTINGS }, members: [] };
let tab = new URL(location.href).hash.slice(1) || 'room';
let target = new URL(location.href).searchParams.get('profile');
if (target) tab = 'profile';
let roomFormsExpanded = false;
let roomManagementExpanded = false;
let profileDraft;
let linkRecommendationExpanded = false;
let advancedSettingsExpanded = false;
let historyType = 'all';
let statusTimer;
let renderRevision = 0;
let refreshRevision = 0;
let appliedRevision = 0;
let paneKey;
function viewKey() {
  const { room, rooms, members = [], self, controls, following } = state;
  if (tab === 'room') return JSON.stringify([room?.id, room?.name, room?.code, room?.hasPassword, room?.ownerId,
    rooms?.map(r => [r.id, r.name, r.memberCount, r.ownerId]),
    members.map(m => [m.id, m.displayName, m.joinedAt])]);
  if (tab === 'recommend') return JSON.stringify([room?.id, room?.name, self?.recommendation?.id]);
  if (tab === 'profile' && target && target !== self?.id) {
    const user = members.find(m => m.id === target);
    return JSON.stringify([room?.id, target, user?.displayName, user?.avatarUrl, user?.online,
      user?.recommendation?.id, user?.playback?.track?.sourceUrl, state.connected, controls?.sync,
      controls?.crossPlatformSync, controls?.platform, following?.userId, following?.active,
      following?.status, following?.match?.requestId, following?.match && controls?.currentTrack?.sourceUrl]);
  }
  return null;
}
let profileCache;
let profileLoad;
let profileView;
let updateSettingsView;
const titles = () => ({ room: t('나의 방'), recommend: t('곡 추천'), profile: target && target !== state.self?.id ? t('친구 프로필') : t('내 프로필'), settings: t('설정') });
const h = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
async function request(type, values = {}) {
  const response = await chrome.runtime.sendMessage({ type, ...values });
  if (!response?.ok) throw new Error(response?.error || t('익스텐션을 다시 열어 주세요.'));
  return response.data;
}
async function api(path, method = 'GET', body) {
  const result = await request('API', { path, method, body });
  if (method !== 'GET') profileCache = null;
  return result;
}
function profileContext(userId) {
  return JSON.stringify([state.settings.serverUrl, state.self?.id, userId === state.self?.id ? null : state.room?.id, userId]);
}
async function loadProfile(userId, force = false) {
  const user = userId === state.self?.id ? state.self : state.members.find(member => member.id === userId);
  const key = `${profileContext(userId)}:${user?.recommendation?.id || ''}`;
  if (!force && profileCache?.key === key && profileCache.expiresAt > Date.now()) {
    if (profileCache.error) throw profileCache.error;
    return profileCache.data;
  }
  if (profileLoad?.key === key) return profileLoad.promise;
  const pending = { key };
  pending.promise = api(`/v1/profiles/${userId}`).then(data => {
    profileCache = { key, data, expiresAt: Date.now() + 30_000 }; return data;
  }).catch(error => {
    profileCache = { key, error, expiresAt: Date.now() + 30_000 }; throw error;
  }).finally(() => { if (profileLoad === pending) profileLoad = null; });
  profileLoad = pending;
  return pending.promise;
}
function notice(text, error = false) {
  const e = document.querySelector('#status'); e.textContent = text; e.className = error ? 'error' : ''; e.hidden = false;
  clearTimeout(statusTimer); statusTimer = setTimeout(() => { e.hidden = true; }, 4500);
}
async function task(action, button, refreshAfter = true) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try { await action(); if (refreshAfter) await refresh(); }
  catch (error) { notice(translateStatus(error.message), true); }
  finally { if (button?.isConnected) button.disabled = false; }
}
function button(text, action, className = '', refreshAfter = true) {
  const e = h('button', className, text); e.type = 'button';
  if (action) e.addEventListener('click', () => task(() => action(e), e, refreshAfter)); return e;
}
function inlineConfirmation(container, trigger, { label, message, confirmText, action, onClose = () => {} }) {
  const panel = h('div', 'inline-confirmation'); panel.hidden = true;
  panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', label);
  const copy = h('p'); copy.id = `confirm-${crypto.randomUUID()}`;
  let value;
  const confirmButton = button(confirmText, async () => {
    cancel.disabled = true; confirmButton.setAttribute('aria-busy', 'true');
    try { await action(value); }
    finally { cancel.disabled = false; confirmButton.removeAttribute('aria-busy'); }
  });
  confirmButton.setAttribute('aria-describedby', copy.id);
  const hide = () => {
    if (confirmButton.disabled) return;
    panel.hidden = true; trigger.hidden = false; container.dataset.dirty = 'false'; value = null;
    onClose(); if (trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  const cancel = button(t('취소'), hide, 'secondary', false);
  const actions = h('div', 'actions'); actions.append(confirmButton, cancel); panel.append(copy, actions); container.append(panel);
  panel.addEventListener('keydown', event => { if (event.key === 'Escape' && !confirmButton.disabled) { event.preventDefault(); hide(); } });
  return { panel, show(next) {
    value = next; copy.textContent = typeof message === 'function' ? message(next) : message;
    container.dataset.dirty = 'true'; trigger.hidden = true; panel.hidden = false;
    confirmButton.focus();
  } };
}
function field(form, label, options = {}) {
  const wrapper = h('label', 'field'); wrapper.append(h('span', '', label));
  const input = h(options.multiline ? 'textarea' : 'input');
  for (const [key, value] of Object.entries(options)) if (key !== 'multiline') input[key] = value;
  const markDirty = () => { (input.closest('form') || form).dataset.dirty = 'true'; };
  input.addEventListener('input', markDirty);
  // Keep the original file input alive while the native picker is open.
  if (input.type === 'file') input.addEventListener('click', markDirty);
  wrapper.append(input); form.append(wrapper); return input;
}
function toggle(container, title, description, checked, onChange, refreshOnChange = true) {
  const row = h('label', 'toggle-row'); const copy = h('span'); copy.append(h('strong', '', title), h('small', '', description));
  const input = h('input', 'switch'); input.type = 'checkbox'; input.checked = checked;
  input.addEventListener('change', async () => {
    const next = input.checked; input.disabled = true;
    try { await onChange(next); if (refreshOnChange) await refresh(); }
    catch (error) { input.checked = !next; notice(translateStatus(error.message), true); }
    finally { input.disabled = false; }
  }); row.append(copy, input); container.append(row); return input;
}
function card(title, soft = false) {
  const e = h('section', `card${soft ? ' soft' : ''}`); if (title) e.append(h('h3', '', title)); return e;
}
function face(user) {
  const e = h('span', 'face', [...(user.displayName || t('나'))].slice(0, 2).join(''));
  e.avatarUrl = user.avatarUrl;
  if (user.avatarUrl) { const img = h('img'); img.src = user.avatarUrl; img.alt = ''; img.referrerPolicy = 'no-referrer'; img.addEventListener('error', () => img.remove()); e.append(img); }
  return e;
}
function artwork(item) {
  if (!item?.coverUrl) return h('span', 'artwork', '♫');
  const img = h('img', 'artwork'); img.src = item.coverUrl; img.alt = ''; img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => img.replaceWith(h('span', 'artwork', '♫'))); return img;
}
function musicCard(item) {
  const e = h('div', 'music-card'); const copy = h('div', 'music-copy');
  copy.append(h('strong', '', item.title), h('small', '', `${item.artist || t('아티스트 정보 없음')}${item.album ? ` · ${item.album}` : ''}${item.albumArtist ? t` · 앨범 아티스트: ${item.albumArtist}` : ''} · ${PLATFORM_NAMES[platformOfUrl(item.sourceUrl)] || ''} · ${item.type === 'album' ? t('앨범') : t('곡')}`)); e.append(artwork(item), copy); return e;
}
function followMatchPanel(pane, userId) {
  const following = state.following, match = following?.userId === userId && following.status === 'needs-match' ? following.match : null;
  if (!match) return;
  const panel = card(t`${PLATFORM_NAMES[match.targetPlatform]}에서 같은 곡 선택`); panel.classList.add('follow-match-panel');
  panel.append(h('p', 'muted', translateStatus(match.message)));
  for (const item of match.candidates) {
    const choice = button('', () => request('SELECT_FOLLOW_MATCH', { requestId: match.requestId, sourceUrl: item.sourceUrl }), 'match-choice secondary');
    const length = item.durationMs ? `${Math.floor(item.durationMs / 60000)}:${String(Math.floor(item.durationMs / 1000) % 60).padStart(2, '0')}` : t('길이 정보 없음');
    choice.append(h('strong', '', item.title), h('small', '', `${item.artist || t('아티스트 정보 없음')} · ${item.album || t('앨범 정보 없음')} · ${length}`), h('small', '', translateStatus(item.reason))); panel.append(choice);
  }
  const current = state.controls?.currentTrack;
  if (current && platformOfUrl(current.sourceUrl) === match.targetPlatform) panel.append(button(t`내 현재 곡과 연결 · ${current.title}`, () => request('SELECT_FOLLOW_MATCH', { requestId: match.requestId, sourceUrl: current.sourceUrl, useCurrent: true }), 'text'));
  panel.append(button(t('다시 찾기'), () => request('RETRY_FOLLOW_MATCH', { requestId: match.requestId }), 'text')); pane.append(panel);
}
function setup() {
  app.innerHTML = '<div class="shell"><aside><div class="brand"><img class="brand-mark" src="icons/icon-128.png" alt=""><span>Sharflower</span></div><nav class="nav"></nav></aside><main><header class="header"><h1></h1><span class="connection"></span></header><div id="pane"></div></main></div><div id="status" role="status" hidden></div>';
  document.title = t('Sharflower 설정');
  document.documentElement.lang = ui.language;
  app.querySelector('.nav').setAttribute('aria-label', t('설정 메뉴'));
  if (document.body.hasAttribute('data-panel')) {
    const close = h('button', 'panel-close', '×');
    close.setAttribute('aria-label', t('설정 닫기'));
    close.onclick = () => document.dispatchEvent(new Event('dismiss-panel'));
    app.querySelector('.brand').append(close);
  }
  for (const [key, label, symbol] of [['room', t('나의 방'), '◌'], ['recommend', t('곡 추천'), '♫'], ['profile', t('프로필'), '○'], ['settings', t('설정'), '☷']]) {
    const navButton = button('', () => { tab = key; if (key === 'profile') target = null; return render(); }, '', false);
    const navIcon = h('span', 'nav-icon', symbol); navIcon.setAttribute('aria-hidden', 'true');
    navButton.dataset.tab = key; navButton.append(navIcon, document.createTextNode(label));
    document.querySelector('.nav').append(navButton);
  }
}
function rememberSettingsForm() {
  const scroll = document.body.scrollTop;
  const expanded = [...app.querySelectorAll('details')].map(node => node.open);
  const edits = [...app.querySelectorAll('input,textarea')].map(input =>
    input.form?.dataset.dirty === 'true' && !input.readOnly && ['text', 'url', 'textarea'].includes(input.type) ? input.value : null);
  return () => {
    app.querySelectorAll('details').forEach((node, i) => { if (expanded[i] != null) node.open = expanded[i]; });
    app.querySelectorAll('input,textarea').forEach((input, i) => {
      if (edits[i] == null || !input.form) return;
      input.value = edits[i];
      input.form.dataset.dirty = 'true';
    });
    document.body.scrollTop = scroll;
  };
}
async function refresh() {
  const revision = ++refreshRevision;
  const next = await request('GET_APP');
  // Accept useful responses during a burst, but never roll back to older state.
  if (revision <= appliedRevision) return;
  const initial = !appliedRevision;
  appliedRevision = revision;
  const previous = state;
  const accountChanged = state.self?.id !== next.self?.id || state.settings.serverUrl !== next.settings.serverUrl;
  const roomChanged = state.room?.id !== next.room?.id || state.room?.ownerId !== next.room?.ownerId;
  state = next;
  const languageChanged = ui.use(state.settings.uiLanguage) !== document.documentElement.lang;
  if (languageChanged) {
    // Retain pending edits in the settings panel when its labels change.
    const restore = !accountChanged && tab === 'settings' ? rememberSettingsForm() : null;
    setup();
    document.documentElement.dataset.theme = state.settings?.theme || 'auto';
    renderHeader();
    await renderPane();
    restore?.();
    return;
  }
  document.documentElement.dataset.theme = state.settings?.theme || 'auto';
  renderHeader();
  if (initial || accountChanged) return renderPane();
  if (tab === 'settings' && updateSettingsView) return updateSettingsView();
  if (tab === 'profile' && profileView?.form.isConnected && profileView.context === profileContext(target || state.self?.id)) {
    profileView.update(); return;
  }
  // A native select has focus before its first change event. A late response
  // from another action must not detach it or discard an unrelated draft.
  const contextChanged = tab === 'room' ? roomChanged : tab === 'recommend' && previous.room?.id !== state.room?.id;
  const pane = document.querySelector('#pane');
  const editing = pane.contains(document.activeElement) && document.activeElement.closest('input, textarea, select');
  const stable = paneKey !== null && paneKey === viewKey();
  if (!contextChanged && (stable || editing || pane.querySelector('form[data-dirty="true"], .inline-confirmation:not([hidden])'))) {
    if (tab === 'profile' && target) {
      const member = state.members.find(m => m.id === target);
      const activity = pane.querySelector('.profile-head .muted');
      if (activity && member) setText(activity, activityText(member));
    }
    const list = pane.querySelector('.member-list');
    if (list && state.room) renderMembers(list, state.room);
    const now = pane.querySelector('.recommend-now');
    if (now && (JSON.stringify(previous.self?.playback?.track) !== JSON.stringify(state.self?.playback?.track) || JSON.stringify(previous.self?.playback?.appleDisplay) !== JSON.stringify(state.self?.playback?.appleDisplay))) now.replaceWith(currentSongCard());
    return;
  }
  await renderPane();
}
function renderHeader() {
  const labels = titles();
  const title = labels[tab] || labels.room;
  setText(document.querySelector('h1'), title);
  const status = document.querySelector('.connection'); status.className = `connection${state.connected ? ' online' : ''}`;
  setText(status, state.connected ? t('연결됨') : state.self ? t('재연결 중') : t('연결 전'));
  document.querySelectorAll('.nav button').forEach(b => { b.classList.toggle('active', b.dataset.tab === tab); b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'); });
}
async function render() { renderHeader(); await renderPane(); }
function connectForm(pane, serverUrl = state.settings.serverUrl) {
  const form = h('form', 'card'); form.append(h('h3', '', t('서버 연결')), h('p', 'muted', t('이름을 입력해 공유 서버에 연결하세요.')));
  const name = field(form, t('내 이름'), { value: state.self?.displayName || '', placeholder: t('친구들에게 보여줄 이름'), maxLength: 30, required: true, autoComplete: 'nickname' });
  const advanced = h('details'); advanced.append(h('summary', '', t('서버 설정 (선택)')));
  const server = field(advanced, t('공유 서버'), { type: 'url', value: serverUrl, placeholder: 'https://music.example.com', required: true }); form.append(advanced);
  const actions = h('div', 'actions'); const submit = button(t('연결하기')); submit.type = 'submit'; actions.append(submit); form.append(actions);
  form.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const url = new URL(server.value);
    const allowed = await chrome.permissions.request({ origins: [`${url.origin}/*`] });
    if (!allowed) throw new Error(t('선택한 공유 서버의 접근 권한이 필요합니다.'));
    await request('CONNECT', { serverUrl: url.origin, displayName: name.value }); form.dataset.dirty = 'false'; notice(t('서버에 연결했어요.'));
  }, submit); }); pane.append(form);
  pane.append(h('p', 'muted', t('친구에게 받은 방 코드로 참여하세요. 별도의 서버 실행은 필요하지 않아요.')));
}
function roomForms(pane) {
    const create = h('form', 'card soft'); create.append(h('h2', '', t('방 만들기')), h('p', 'muted', t('방을 만들고 코드를 친구에게 건네세요.')));
    const name = field(create, t('방 이름'), { placeholder: t('예: 오후의 작업실'), maxLength: 30, required: true });
    const passwordFields = h('div'); passwordFields.hidden = true;
    const password = field(passwordFields, t('방 비밀번호'), { type: 'password', minLength: 8, maxLength: 64, autoComplete: 'new-password', placeholder: t('8~64자') });
    const localToggle = toggle(create, t('비밀번호 사용'), t('비밀번호를 아는 친구만 들어올 수 있어요.'), false, value => {
      passwordFields.hidden = !value; password.required = value; create.dataset.dirty = 'true';
    }, false);
    create.append(passwordFields); const actions = h('div', 'actions'); const submit = button(t('방 만들기')); submit.type = 'submit'; actions.append(submit); create.append(actions);
    create.addEventListener('submit', e => { e.preventDefault(); task(async () => { await api('/v1/rooms', 'POST', { name: name.value, password: localToggle.checked ? password.value : '', requestId: crypto.randomUUID() }); create.dataset.dirty = 'false'; roomFormsExpanded = false; notice(t('방이 만들어졌어요. 코드를 친구에게 공유해 보세요.')); }, submit); });
    const join = h('form', 'card'); join.append(h('h3', '', t('친구의 방에 들어가기')));
    const code = field(join, t('방 코드'), { value: new URL(location.href).searchParams.get('room') || '', placeholder: t('친구에게 받은 코드'), required: true, maxLength: 20 });
    const secret = field(join, t('비밀번호 (설정된 방만)'), { type: 'password', maxLength: 64, autoComplete: 'off' });
    const joinActions = h('div', 'actions'); const joinButton = button(t('참여하기'), null, 'secondary'); joinButton.type = 'submit'; joinActions.append(joinButton); join.append(joinActions);
    join.addEventListener('submit', e => { e.preventDefault(); task(async () => { await api('/v1/rooms/join', 'POST', { code: code.value, password: secret.value }); join.dataset.dirty = 'false'; roomFormsExpanded = false; notice(t('방에 들어왔어요.')); }, joinButton); });
    pane.append(create, join);
}
function renderMembers(list, room) {
  const existing = new Map([...list.children].map(row => [row.dataset.memberId, row]));
  state.members.forEach((member, index) => {
    const id = member.id;
    let entry = existing.get(id);
    if (entry && entry.dataset.joinedAt !== String(member.joinedAt)) { entry.remove(); entry = null; }
    let row = entry?.querySelector('.member');
    if (!row) {
      entry = h('div', 'member-entry');
      entry.dataset.memberId = id;
      entry.dataset.joinedAt = member.joinedAt;
      row = button('', () => { tab = 'profile'; target = id; return render(); }, 'member', false);
      const copy = h('span', 'member-copy');
      copy.append(h('span', 'member-name'), h('small'));
      row.append(face(member), copy, h('span', 'dot'));
      entry.append(row);
      if (room.ownerId === state.self.id && id !== state.self.id) {
        const kick = button(t('강퇴'), null, 'kick-member');
        entry.append(kick);
        const confirmation = inlineConfirmation(entry, kick, {
          label: t('참여자 강퇴 확인'), confirmText: t('강퇴 확인'),
          message: name => t`${name}님을 이 방에서 강퇴할까요? 방 코드로 다시 참여할 수 있어요. 비밀번호가 있는 방은 비밀번호도 필요해요.`,
          action: async () => {
            await api('/v1/rooms/kick', 'POST', { roomId: room.id, userId: id, joinedAt: member.joinedAt });
            entry.remove();
            notice(t('참여자를 강퇴했어요.'));
          }
        });
        kick.onclick = () => confirmation.show(row.querySelector('.member-name').textContent);
      }
    }
    existing.delete(id);
    const kick = entry.querySelector('.kick-member');
    if (kick) kick.setAttribute('aria-label', t`${member.displayName}님 강퇴`);
    const name = member.displayName + (id === state.self.id ? t(' (나)') : '') + (id === room.ownerId ? t(' · 방장') : '');
    const avatar = row.firstElementChild;
    if (avatar.avatarUrl !== member.avatarUrl ||
        avatar.firstChild?.textContent !== [...(member.displayName || t('나'))].slice(0, 2).join('')) avatar.replaceWith(face(member));
    setText(row.querySelector('.member-name'), name);
    setText(row.querySelector('small'), member.playback?.track?.title || (member.online ? t('음악을 고르는 중') : t('오프라인')));
    row.lastElementChild.classList.toggle('online', Boolean(member.online));
    if (list.children[index] !== entry) list.insertBefore(entry, list.children[index] || null);
  });
  for (const row of existing.values()) row.remove();
}
function roomPane(pane) {
  if (!state.self) return connectForm(pane);
  const rooms = state.rooms || (state.room ? [state.room] : []);
  if (rooms.length) {
    const choices = card(t`참여 중인 방 (${rooms.length}/5)`); choices.classList.add('flat-section', 'room-switching'); const list = h('div', 'room-list');
    for (const room of rooms) {
      const choose = button('', () => request('SWITCH_ROOM', { roomId: room.id }), 'room-choice secondary');
      choose.setAttribute('aria-label', t`${room.name} 방 선택`); choose.setAttribute('aria-pressed', String(room.id === state.room?.id));
      const copy = h('span'); copy.append(h('strong', '', room.name), h('small', '', t`${room.memberCount || 1}명${room.ownerId === state.self.id ? t(' · 방장') : ''}`));
      choose.append(copy, h('span', 'room-selected', room.id === state.room?.id ? '●' : '')); list.append(choose);
    }
    if (rooms.length === 1) { choices.querySelector('h3').hidden = true; list.hidden = true; choices.classList.add('single-room'); }
    choices.append(list);
    if (rooms.length < 5) {
      const details = h('details', 'add-room'); details.open = roomFormsExpanded; details.addEventListener('toggle', () => { if (details.isConnected) roomFormsExpanded = details.open; }); details.append(h('summary', '', t('방 추가로 만들기 또는 참여하기'))); roomForms(details); choices.append(details);
    } else choices.append(h('p', 'muted', t('최대 5개 방에 참여 중이에요. 다른 방을 추가하려면 한 방에서 나와 주세요.')));
    pane.append(choices);
  }
  if (!state.room) { roomForms(pane); return; }
  const room = state.room;
  const summary = card('', true);
  const heading = h('div', 'card-head'); heading.append(h('h2', '', room.name), h('span', 'pill', room.hasPassword ? t('비밀번호 있음') : t('열린 방'))); summary.append(heading);
  const share = h('div', 'room-share'); share.append(h('div', 'room-code', room.code), button(t('방 코드 복사'), async () => { await navigator.clipboard.writeText(room.code); notice(t('복사했어요.')); }, 'secondary'));
  summary.append(share); pane.prepend(summary);
  const people = card(t('방 참여자')); people.classList.add('flat-section'); const list = h('div', 'member-list');
  renderMembers(list, room);
  people.append(list); pane.append(people);
  if (room.ownerId === state.self.id) {
    const management = h('details', 'room-management'); management.open = roomManagementExpanded; management.append(h('summary', '', t('방 관리')));
    management.addEventListener('toggle', () => { if (management.isConnected) roomManagementExpanded = management.open; });
    pane.append(management);
    const security = h('form', 'card'); security.append(h('h3', '', t('방 비밀번호 변경')), h('p', 'muted', t('비워 두고 저장하면 비밀번호를 해제해요.')));
    const password = field(security, t('새 비밀번호'), { type: 'password', minLength: 8, maxLength: 64, autoComplete: 'new-password' });
    const save = button(t('변경하기'), null, 'secondary'); save.type = 'submit'; const actions = h('div', 'actions'); actions.append(save); security.append(actions);
    security.addEventListener('submit', e => { e.preventDefault(); task(async () => { await api('/v1/rooms/current', 'PATCH', { roomId: room.id, password: password.value }); security.dataset.dirty = 'false'; notice(t('방 설정을 저장했어요.')); }, save); }); management.append(security);
    const transfer = h('form', 'card'); transfer.append(h('h3', '', t('방장 권한 넘기기')));
    const label = h('label', 'field'); label.append(h('span', '', t('새 방장'))); const select = h('select'); select.required = true; select.setAttribute('aria-label', t('새 방장'));
    const placeholder = h('option', '', t('참여자를 선택하세요')); placeholder.value = ''; select.append(placeholder);
    for (const member of state.members.filter(member => member.id !== state.self.id)) { const option = h('option', '', member.displayName); option.value = member.id; select.append(option); }
    select.addEventListener('change', () => { transfer.dataset.dirty = 'true'; });
    label.append(select); transfer.append(label);
    const handover = button(t('방장 권한 넘기기'), null, 'secondary'); handover.type = 'submit'; handover.disabled = select.options.length <= 1;
    transfer.append(h('p', 'muted', t('선택한 참여자가 비밀번호 변경, 참여자 강퇴, 방 종료 권한을 갖게 됩니다. 나는 이 방에 일반 참여자로 남아요.')), handover);
    const confirmation = inlineConfirmation(transfer, handover, {
      label: t('방장 권한 양도 확인'), confirmText: t('권한 넘기기 확인'),
      message: member => t`${member.displayName}님에게 이 방의 방장 권한을 넘길까요? 나는 일반 참여자로 남습니다.`,
      onClose: () => { select.disabled = false; },
      action: async member => {
        await api('/v1/rooms/transfer', 'POST', { roomId: room.id, userId: member.id });
        transfer.dataset.dirty = 'false'; notice(t('방장 권한을 넘겼어요.'));
      }
    });
    confirmation.panel.dataset.transferConfirmation = '';
    transfer.addEventListener('submit', event => {
      event.preventDefault();
      const member = state.members.find(member => member.id === select.value && member.id !== state.self.id);
      if (!member) { notice(t('권한을 넘길 참여자를 선택해 주세요.'), true); return; }
      select.disabled = true; confirmation.show({ id: member.id, displayName: member.displayName });
    }); management.append(transfer);

  }
  const leaveForm = h('form', 'room-leave'); leaveForm.addEventListener('submit', event => event.preventDefault());
  const leave = button(room.ownerId === state.self.id ? t('방 종료하고 나가기') : t('방 나가기'), null, 'text'); leaveForm.append(leave);
  const leaving = inlineConfirmation(leaveForm, leave, {
    label: t('방 나가기 확인'), confirmText: room.ownerId === state.self.id ? t('방 종료 확인') : t('방 나가기 확인'),
    message: room.ownerId === state.self.id ? t('이 방을 종료하면 모든 참여자가 이 방에서 나가게 됩니다. 다른 방은 유지됩니다.') : t('이 방에서 나갈까요? 다른 방의 참여는 유지됩니다.'),
    action: async () => { await api('/v1/rooms/leave', 'POST', { roomId: room.id }); leaveForm.dataset.dirty = 'false'; notice(t('방에서 나왔어요.')); }
  });
  leave.addEventListener('click', () => leaving.show()); pane.append(leaveForm);
}
function currentSongCard() {
  const track = state.self.playback?.track, apple = state.self.playback?.appleDisplay;
  const now = card(t('지금 듣는 곡')); now.classList.add('recommend-now');
  if (track) {
    now.append(musicCard(apple?.coverUrl ? { ...track, coverUrl: apple.coverUrl } : track));
    const recommend = button(t('지금 곡 추천'), async () => { await api('/v1/recommendations', 'POST', { roomId: state.room.id, item: track, requestId: crypto.randomUUID() }); notice(t('추천했어요.')); });
    recommend.disabled = platformOfUrl(track.sourceUrl) === 'atelier'; now.append(recommend);
    if (recommend.disabled) now.append(h('p','muted',t('atelier 로컬 곡은 현재 정보와 커버를 공유하며 재생 가능한 추천 링크는 제공하지 않아요.')));
  } else if (apple) {
    now.append(musicCard(apple), h('p', 'muted', t('화면 오른쪽 아래 곡명을 눌러 추천할 음원을 확인하거나 Apple Music 곡 링크를 입력해 주세요.')));
  } else now.append(h('p', 'muted', t('연결한 음악 플레이어에서 곡을 재생하면 바로 추천할 수 있어요.')));
  return now;
}
async function recommendPane(pane) {
  if (!state.self) return connectForm(pane);
  if (!state.room) { pane.append(h('p', 'empty', t('추천할 방을 선택해 주세요.'))); return recommendationHistory(pane, state.self.id, () => pane.isConnected && tab === 'recommend', t('내 추천 이력')).reload(); }
  pane.append(h('p', 'pane-context', t`${state.room.name}에 공유`));
  const savedNotice = () => notice(t('추천했어요.'));
  const current = state.self.recommendation;
  if (current) {
    const active = card(t('추천 중')); active.classList.add('flat-section'); active.append(musicCard(current.item));
    active.append(button(t('추천 해제'), async () => { await api(`/v1/recommendations/${current.id}`, 'DELETE'); notice(t('추천을 해제했어요.')); }, 'text')); pane.append(active);
  }
  pane.insertBefore(currentSongCard(), pane.querySelector('.card'));
  const form = h('form', 'card'); form.append(h('h3', '', t('다른 곡이나 앨범 추천하기')));
  const link = field(form, t('음악 링크'), { type: 'url', required: true, placeholder: t('YouTube Music, Spotify, Apple Music 링크') });
  const title = field(form, t('곡·앨범 이름'), { required: true, maxLength: 200 });
  const artist = field(form, t('아티스트'), { maxLength: 200 });
  const typeLabel = h('label', 'field'); typeLabel.append(h('span', '', t('종류')));
  const type = h('select'); for (const [value, label] of [['track', t('곡')], ['album', t('앨범')]]) { const option = h('option', '', label); option.value = value; type.append(option); } typeLabel.append(type); form.append(typeLabel);
  type.addEventListener('change', () => { form.dataset.dirty = 'true'; });
  const details = h('details'); details.append(h('summary', '', t('커버 이미지 추가 (선택)')));
  const cover = field(details, t('커버 이미지 주소'), { type: 'url', placeholder: t('커버가 없으면 기본 이미지를 사용해요.') }); form.append(details);
  const actions = h('div', 'actions'); const submit = button(t('방 전체에 추천하기')); submit.type = 'submit'; actions.append(submit); form.append(actions);
  form.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const item = musicItem({ type: type.value, title: title.value, artist: artist.value, sourceUrl: link.value, coverUrl: cover.value });
    await api('/v1/recommendations', 'POST', { roomId: state.room.id, item, requestId: crypto.randomUUID() }); form.dataset.dirty = 'false'; savedNotice();
  }, submit); });
  const other = h('details', 'link-recommendation'); other.open = linkRecommendationExpanded; other.addEventListener('toggle', () => { if (other.isConnected) linkRecommendationExpanded = other.open; }); other.append(h('summary', '', t('링크로 추천')), form); pane.append(other);
  await recommendationHistory(pane, state.self.id, () => pane.isConnected && tab === 'recommend', t('내 추천 이력')).reload();
}
function recommendationHistory(pane, userId, current, title) {
  const history = card(title); history.classList.add('recommendation-history', 'flat-section');
  const filters = h('div', 'filter');
  for (const [value, label] of [['all', t('전체')], ['track', t('곡')], ['album', t('앨범')]]) filters.append(button(label, () => {
    historyType = value;
    [...filters.children].forEach((item, index) => item.classList.toggle('active', ['all', 'track', 'album'][index] === value));
    return reload();
  }, value === historyType ? 'active' : '', false));
  const contents = h('div'); history.append(filters, contents); pane.append(history);
  let revision = 0;
  async function reload(force = false) {
    const requestRevision = ++revision;
    if (!contents.childElementCount) contents.append(h('p', 'empty', t('불러오는 중…')));
    try {
      const profile = await loadProfile(userId, force);
      if (!current() || !contents.isConnected || requestRevision !== revision) return;
      contents.replaceChildren();
      const items = profile.history.filter(entry => historyType === 'all' || entry.item.type === historyType);
      if (!items.length) contents.append(h('p', 'empty', t('아직 추천한 음악이 없어요.')));
      for (const entry of items) {
        const link = h('a', 'history-row'); link.href = entry.item.sourceUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; if (platformOfUrl(entry.item.sourceUrl) === 'atelier') { link.removeAttribute('href'); link.removeAttribute('target'); link.title=t('로컬 곡 · 웹에서 열 수 없음'); }
        const copy = h('div', 'music-copy'); copy.append(h('strong', '', entry.item.title), h('small', '', entry.item.artist));
        const time = h('time', '', relativeTime(entry.createdAt, Date.now(), ui.language)); time.title = new Date(entry.createdAt).toLocaleString(ui.language);
        link.append(artwork(entry.item), copy, time); contents.append(link);
      }
    } catch {
      if (!current() || !contents.isConnected || requestRevision !== revision) return;
      contents.replaceChildren(h('p', 'empty', t('추천 이력을 불러오지 못했어요.')), button(t('추천 이력 다시 불러오기'), () => reload(true), 'secondary', false));
    }
  }
  return { reload };
}
function profileEditor(pane, user, context) {
  if (profileDraft?.context !== context) {
    profileDraft = new ProfileAutosave({ values: { displayName: user.displayName, avatarUrl: user.avatarUrl || '' },
      isCurrent: () => profileContext(user.id) === context,
      save: body => api('/v1/me', 'PATCH', body), onSaved: () => refresh() });
    profileDraft.context = context;
  }
  const draft = profileDraft;
  const form = h('form', 'profile-head profile-editor');
  const avatar = h('button', 'avatar-editor'); avatar.type = 'button'; avatar.setAttribute('aria-label', t('프로필 사진 변경'));
  const edit = h('span', 'avatar-edit-icon', '✎'); edit.setAttribute('aria-hidden', 'true');
  avatar.append(face({ ...user, avatarUrl: draft.values.avatarUrl }), edit);
  const photo = h('input', 'photo-input'); photo.type = 'file'; photo.accept = 'image/png,image/jpeg,image/webp';
  photo.tabIndex = -1; photo.setAttribute('aria-label', t('프로필 사진'));
  avatar.addEventListener('click', () => photo.click());
  photo.addEventListener('click', () => { form.dataset.dirty = 'true'; });
  photo.addEventListener('cancel', () => { form.dataset.dirty = String(draft.pending.size > 0 || draft.saving); });
  const copy = h('div', 'profile-copy');
  const heading = h('h2', 'sr-only', user.displayName);
  const label = h('label', 'profile-name-field'); label.append(h('span', 'sr-only', t('이름')));
  const name = h('input'); name.value = draft.values.displayName; name.maxLength = 30; name.required = true;
  name.autoComplete = 'nickname'; label.append(name);
  const status = h('span', 'save-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const retry = h('button', 'text save-retry', t('다시 저장')); retry.type = 'button'; retry.hidden = true;
  retry.addEventListener('click', () => draft.flush());
  copy.append(heading, label, status, retry); form.append(avatar, copy, photo); pane.append(form);
  let preview = draft.values.avatarUrl, avatarName = draft.values.displayName;
  draft.onChange = () => {
    if (!form.isConnected) return;
    const dirty = draft.pending.size > 0 || draft.saving;
    form.dataset.dirty = String(dirty);
    if (!draft.pending.has('displayName') && document.activeElement !== name) name.value = draft.values.displayName;
    heading.textContent = draft.values.displayName;
    if (preview !== draft.values.avatarUrl || !preview && avatarName !== draft.values.displayName) { preview = draft.values.avatarUrl; avatarName = draft.values.displayName; avatar.querySelector('.face').replaceWith(face({ displayName: draft.values.displayName, avatarUrl: preview })); }
    status.textContent = translateStatus(draft.error) || (dirty ? t('저장 중…') : draft.saved ? t('저장됨') : t('변경하면 자동 저장'));
    status.classList.toggle('error', Boolean(draft.error)); retry.hidden = !draft.error || !name.value.trim();
  };
  name.addEventListener('input', () => draft.set('displayName', name.value));
  name.addEventListener('blur', () => draft.flush());
  form.addEventListener('submit', event => { event.preventDefault(); draft.flush(); });
  photo.addEventListener('change', async () => {
    const file = photo.files[0]; if (!file) return;
    const selection = draft.photoSelection = (draft.photoSelection || 0) + 1;
    status.textContent = t('사진 저장 중…');
    try {
      if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error(t('5MB 이하 JPG, PNG, WebP 이미지를 선택해 주세요.'));
      const image = await createImageBitmap(file), size = Math.min(image.width, image.height);
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
      canvas.getContext('2d').drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 256, 256);
      image.close();
      if (draft.photoSelection === selection && profileContext(user.id) === context) await draft.set('avatarUrl', canvas.toDataURL('image/webp', .85), true);
    } catch (error) { draft.error = translateStatus(error.message); draft.notify(); }
  });
  draft.notify(); return form;
}
const activityText = value => value.lastActiveAt ? t`최근 활동 ${relativeTime(value.lastActiveAt, Date.now(), ui.language)}` : value.shareLastActive ? t('활동 기록 없음') : t('최근 활동 비공개');
async function profilePane(pane, revision) {
  if (!state.self) return connectForm(pane);
  const userId = target || state.self.id; const own = userId === state.self.id;
  const context = profileContext(userId);
  const current = () => revision === renderRevision && tab === 'profile' && pane.isConnected && profileContext(userId) === context;
  let user = own ? state.self : state.members.find(member => member.id === userId);
  if (!user) {
    const profile = await loadProfile(userId);
    if (!current()) return;
    user = profile.user;
  }
  // The latest room snapshot is enough to open the editor while history loads.
  const head = h('div', 'profile-head'); const info = h('div');
  const heading = h('h2', '', user.displayName);
  const activity = h('p', 'muted', activityText(user)); info.append(heading, activity);
  head.append(face(user), info); pane.append(head);
  if (!own && (state.following?.active && state.following.userId === userId || state.connected && state.room && user.online && user.playback?.track && state.controls?.sync &&
    (state.controls.platform === platformOfUrl(user.playback.track.sourceUrl) || state.controls.crossPlatformSync && ['youtube-music', 'spotify', 'apple-music'].includes(platformOfUrl(user.playback.track.sourceUrl))))) {
    const active = state.following?.active && state.following.userId === userId;
    info.append(button(active ? t('동기화 중지') : t('동기화'), () => request(active ? 'STOP_FOLLOW' : 'START_FOLLOW', { userId, roomId: state.room.id }), 'secondary'));
    if (!active && state.controls.platform !== platformOfUrl(user.playback?.track?.sourceUrl)) info.append(h('p', 'muted', t`${PLATFORM_NAMES[state.controls.platform]}에서 같은 음원을 찾아 연결해요. 버전이 불확실하면 후보를 선택해 주세요.`));
  }
  if (!own) followMatchPanel(pane, userId);
  let editor;
  if (own) {
    head.remove();
    editor = profileEditor(pane, user, context);
  } else {
    const history = recommendationHistory(pane, userId, current, t('추천 이력'));
    await history.reload();
  }
  let received, receivedContents, receivedMore, receivedTimer, receivedBusy = false;
  let receivedItems = [], receivedCursor = null, receivedVersion = -1;
  const reactionGlyphs = { heart: '❤️', exclamation: '❗', firework: '🎉', thumbsup: '👍', victory: '✌️', laugh: '😄' };
  if (own) {
    received = card(t('받은 반응')); received.classList.add('received-reactions', 'flat-section');
    receivedContents = h('div'); receivedMore = button(t('이전 반응 더 보기'), () => showReceived(true), 'secondary', false); receivedMore.hidden = true;
    received.append(receivedContents, receivedMore); pane.append(received);
  }
  function renderReceived() {
    receivedContents.replaceChildren();
    if (!receivedItems.length) { receivedContents.append(h('p', 'empty', t('아직 받은 반응이 없어요.'))); return; }
    const groups = new Map();
    for (const entry of receivedItems) {
      if (!reactionGlyphs[entry.emoji]) continue;
      let item; try { item = musicItem(entry.item); } catch { continue; }
      if (!groups.has(item.sourceUrl)) groups.set(item.sourceUrl, { item, people: new Map() });
      const group = groups.get(item.sourceUrl), key = JSON.stringify([entry.sender.id, entry.sender.displayName, entry.emoji]);
      const person = group.people.get(key) || { name: !entry.sender.id && entry.sender.displayName === '탈퇴한 사용자' ? t('탈퇴한 사용자') : entry.sender.displayName, emoji: entry.emoji, count: 0, latest: entry.createdAt };
      person.count++; group.people.set(key, person);
    }
    receivedContents.append(h('p', 'muted', t`불러온 반응 ${receivedItems.length}개 · 곡별로 모아 보여요.`));
    for (const { item, people } of groups.values()) {
      const group = h('div', 'reaction-history-group');
      const link = h('a', 'history-row'); link.href = item.sourceUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; if (platformOfUrl(item.sourceUrl) === 'atelier') { link.removeAttribute('href'); link.removeAttribute('target'); link.title=t('로컬 곡 · 웹에서 열 수 없음'); }
      const copy = h('div', 'music-copy'); copy.append(h('strong', '', item.title), h('small', '', item.artist));
      link.append(artwork(item), copy); group.append(link);
      const list = h('ul', 'reaction-people');
      for (const person of people.values()) {
        const row = h('li'); row.append(h('span', '', t`${reactionGlyphs[person.emoji]} ${person.name} · ${person.count}회`));
        const time = h('time', '', relativeTime(person.latest, Date.now(), ui.language)); time.title = new Date(person.latest).toLocaleString(ui.language); row.append(time); list.append(row);
      }
      group.append(list); receivedContents.append(group);
    }
    receivedMore.hidden = !receivedCursor;
  }
  async function showReceived(more = false) {
    if (!own || !current() || receivedBusy) return;
    receivedBusy = true; receivedMore.disabled = true;
    const version = state.self?.receivedReactionVersion || 0;
    if (!receivedItems.length) receivedContents.replaceChildren(h('p', 'empty', t('받은 반응을 불러오고 있어요.')));
    try {
      const page = await api(`/v1/reactions/received${more && receivedCursor ? `?before=${receivedCursor}` : ''}`);
      if (!current()) return;
      const existing = new Map(receivedItems.map(item => [item.id, item]));
      for (const item of page.items) existing.set(item.id, item);
      if (more || !receivedItems.length) receivedCursor = page.nextCursor;
      receivedItems = [...existing.values()].sort((a, b) => b.sequence - a.sequence);
      receivedVersion = version; renderReceived();
    } catch (error) {
      if (!current()) return;
      receivedContents.replaceChildren(h('p', 'empty', t`받은 반응을 불러오지 못했어요. ${translateStatus(error.message)}`), button(t('받은 반응 다시 불러오기'), () => showReceived(), 'secondary', false));
    } finally {
      receivedBusy = false; receivedMore.disabled = false;
      if (current() && receivedVersion >= 0 && receivedVersion !== (state.self?.receivedReactionVersion || 0)) scheduleReceived();
    }
  }
  function scheduleReceived() {
    if (receivedTimer || receivedBusy) return;
    receivedTimer = setTimeout(() => { receivedTimer = null; if (current()) showReceived(); }, 1500);
  }
  if (own) {
    profileView = { context, form: editor, reloadHistory() {}, update() {
      if (!current()) return;
      profileDraft?.sync({ displayName: state.self.displayName, avatarUrl: state.self.avatarUrl || '' });
      if ((state.self?.receivedReactionVersion || 0) !== receivedVersion) scheduleReceived();
    } };
    await showReceived();
  }
}

function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}
function syncField(input, value) {
  if (input.disabled || input.contains(document.activeElement) || input.form?.dataset.dirty === 'true') return;
  if (input.value !== String(value)) input.value = value;
}
async function saveField(input, save) {
  const value = input.value;
  await save(value);
  // The user may have started a new edit while the previous save was pending.
  if (input.value === value && input.form) input.form.dataset.dirty = 'false';
}
function appConnectionsPane(pane, music) {
  const connections = state.appConnections || {}, spotify = connections.spotify || {}, apple = connections.apple || {}, atelier = connections.atelier || {};
  const section = card(t('음악 설정')); section.classList.add('connections'); pane.append(section);
  const preference = h('label', 'field'); preference.append(h('span', '', t('내 음악을 가져올 곳')));
  const select = h('select'); select.setAttribute('aria-label', t('내 음악을 가져올 곳'));
  for (const [value, text] of [['auto', t('자동 · 가장 최근 재생')], ['web', t('웹 플레이어만')], ['spotify-app', t('Spotify 계정의 재생 기기')], ['apple-music-app', t('Mac Apple Music 앱')], ['atelier-app', 'atelier (Windows)']]) {
    const option = h('option', '', text); option.value = value; select.append(option);
  }
  select.value = state.settings.preferredSource || 'auto';
  select.addEventListener('change', () => task(async () => {
    try { await request('UPDATE_SETTINGS', { patch: { preferredSource: select.value } }); }
    catch (error) { select.value = state.settings.preferredSource || 'auto'; throw error; }
  }, select));
  preference.append(select); section.append(preference, music, h('h3','',t('앱 연동')));
  section.append(h('p', 'muted', t('웹 플레이어는 기존처럼 바로 연결돼요. 앱 연동은 아래에서 별도로 설정해 주세요.')));
  const atelierForm = h('form', 'app-connection'); atelierForm.dataset.provider = 'atelier'; atelierForm.append(h('h3', '', 'atelier (Windows)'));
  const atelierStatus = h('p', 'muted'); atelierForm.append(atelierStatus);
  const atelierId = field(atelierForm, t('atelier 설정에 등록할 확장 프로그램 ID'), { value: atelier.extensionId || chrome.runtime.id || '', readOnly: true });
  atelierId.addEventListener('focus', () => atelierId.select());
  const atelierActions = h('div', 'actions'); atelierActions.append(button(t('atelier용 확장 ID 복사'), () => navigator.clipboard.writeText(atelierId.value), 'secondary', false));
  const connectAtelier = button('', null); connectAtelier.type = 'submit';
  atelierForm.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const granted = await chrome.permissions.request({ permissions: ['nativeMessaging'] });
    if (!granted) throw new Error(t('atelier 연결 권한을 허용해 주세요.'));
    await request('ATELIER_APP_CONNECT'); notice(t('atelier 연결 상태를 확인했어요.'));
  }, connectAtelier); });
  atelierActions.append(connectAtelier);
  const disconnectAtelier = button(t('atelier 연결 해제'), () => request('ATELIER_APP_DISCONNECT'), 'text'); atelierActions.append(disconnectAtelier);
  const restart = button(t('확장 다시 시작'), () => chrome.runtime.reload(), 'secondary', false); atelierActions.append(restart);
  const atelierDownload = h('a', '', t('atelier 설치 및 연결 안내')); atelierDownload.href = 'https://atelier-local-player.halehen14.chatgpt.site'; atelierDownload.target = '_blank'; atelierDownload.rel = 'noopener noreferrer';
  atelierForm.append(atelierActions, atelierDownload, h('p', 'muted', t('atelier 설정 → Sharflower에 위 ID를 등록한 뒤 atelier 연결을 켜세요. 태그와 실제 커버를 공유하며 원본 음원·파일 경로는 보내지 않아요. 친구 곡 재생·대기열 추가·동기화는 지원하지 않아요. 처음 권한 승인 뒤 오류가 나면 확장을 새로고침하거나 Chrome을 다시 시작하세요. 서버와 친구 확장에도 atelier 지원 버전이 필요해요.')));

  const spotifyForm = h('form', 'app-connection'); spotifyForm.dataset.provider = 'spotify'; spotifyForm.append(h('h3', '', t('Spotify 앱 · Spotify Connect')));
  const spotifyStatus = h('p', 'muted'); spotifyForm.append(spotifyStatus);
  const clientId = field(spotifyForm, 'Spotify Client ID', { value: spotify.clientId || '', placeholder: t('나중에 입력 가능'), maxLength: 32, autocomplete: 'off', spellcheck: false });
  const save = button(t('Client ID 저장'), null, 'secondary'); save.type = 'submit';
  spotifyForm.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    await saveField(clientId, value => request('SPOTIFY_CONFIGURE', { clientId: value })); notice(t('Client ID를 저장했어요.'));
  }, save); });
  const redirect = field(spotifyForm, t('Spotify 앱에 등록할 Redirect URI'), { value: spotify.redirectUrl || '', readOnly: true });
  redirect.addEventListener('focus', () => redirect.select());
  const actions = h('div', 'actions'); actions.append(save, button(t('URI 복사'), () => navigator.clipboard.writeText(redirect.value), 'text', false));
  const login = button('', async () => {
    const granted = await chrome.permissions.request({ permissions: ['identity'], origins: ['https://accounts.spotify.com/*', 'https://api.spotify.com/*'] });
    if (!granted) throw new Error(t('Spotify 연동 권한을 허용해 주세요.'));
    await saveField(clientId, value => request('SPOTIFY_CONFIGURE', { clientId: value }));
    await request('SPOTIFY_CONNECT'); notice(t('Spotify 계정을 연결했어요.'));
  });
  actions.append(login);
  const disconnectSpotify = button(t('계정 연결 해제'), () => request('SPOTIFY_DISCONNECT'), 'text'); actions.append(disconnectSpotify);
  spotifyForm.append(actions, h('p', 'muted', t('Spotify Developer Dashboard에서 앱을 만들고 위 URI를 그대로 등록해 주세요. 개발 모드는 허용 사용자 등록이 필요하고 재생 제어·대기열 추가에는 Premium이 필요해요. 현재 재생 기기는 휴대폰이나 다른 컴퓨터일 수도 있어요.')));
  const docs = h('a', '', t('Spotify 앱 등록 안내')); docs.href = 'https://developer.spotify.com/dashboard'; docs.target = '_blank'; docs.rel = 'noopener noreferrer'; spotifyForm.append(docs);

  const appleForm = h('form', 'app-connection'); appleForm.dataset.provider = 'apple-music'; appleForm.append(h('h3', '', t('Mac Apple Music 앱')));
  const appleStatus = h('p', 'muted'); appleForm.append(appleStatus);
  const extensionId = field(appleForm, t('보조 프로그램 설치 시 입력할 확장 프로그램 ID'), { value: apple.extensionId || chrome.runtime.id || '', readOnly: true });
  extensionId.addEventListener('focus', () => extensionId.select());
  const country = field(appleForm, t('Apple Music 국가 코드'), { value: apple.country || 'kr', maxLength: 2, placeholder: t('kr 또는 us'), spellcheck: false });
  appleForm.append(h('p', 'muted', t('정확한 곡 링크와 커버를 찾기 위해 곡명·아티스트를 Apple 카탈로그에서 검색해요. 일치하는 곡만 방에 공유하며, 로컬 파일은 공유되지 않을 수 있어요.')));
  const appleActions = h('div', 'actions'); appleActions.append(button(t('확장 ID 복사'), () => navigator.clipboard.writeText(extensionId.value), 'secondary', false));
  const connectApple = button('', null); connectApple.type = 'submit';
  appleForm.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const granted = await chrome.permissions.request({ permissions: ['nativeMessaging'], origins: ['https://itunes.apple.com/*'] });
    if (!granted) throw new Error(t('Apple Music 연동 권한을 허용해 주세요.'));
    await saveField(country, value => request('APPLE_APP_CONNECT', { country: value })); notice(t('연결 상태를 확인했어요.'));
  }, connectApple); });
  appleActions.append(connectApple);
  const disconnectApple = button(t('앱 연결 해제'), () => request('APPLE_APP_DISCONNECT'), 'text'); appleActions.append(disconnectApple);
  const download = h('a', '', t('Mac 보조 프로그램 다운로드 · 설치 안내')); download.href = `https://github.com/seamus08160816-droid/Sharflower/releases/tag/v${chrome.runtime.getManifest?.()?.version || '0.9.0'}`; download.target = '_blank'; download.rel = 'noopener noreferrer';
  appleForm.append(appleActions, download, h('p', 'muted', t('ZIP 압축 해제 → install.command 실행 → 위 확장 ID 입력 → 앱 연결 → Mac 자동화 권한 허용 순서로 설정해 주세요. 앱 재생 정보·이전/일시정지/다음·앱 열기를 지원해요. 대기열 추가와 친구 곡 동기화는 Apple Music 웹 플레이어에서 이용해 주세요.')));
  const panels = new Map();
  for (const form of [appleForm,spotifyForm,atelierForm]) {
    const panel = h('details','provider-panel');
    const summary = h('summary','',form.querySelector('h3').textContent);
    form.querySelector('h3').remove();
    const status = h('span','provider-status');
    summary.append(status); panel.append(summary,form); section.append(panel);
    panels.set(form.dataset.provider, { panel,status });
  }
  select.addEventListener('change', () => {
    const key = select.value === 'apple-music-app' ? 'apple-music' : select.value.replace('-app','');
    if (panels.has(key)) panels.get(key).panel.open = true;
  });
  return () => {
    const { atelier = {}, spotify = {}, apple = {} } = state.appConnections || {};
    for (const [key,enabled] of [['apple-music',apple.enabled],['spotify',spotify.authorized],['atelier',atelier.enabled]]) {
      setText(panels.get(key).status,enabled ? t('사용 중') : t('연결 설정'));
    }
    syncField(select, state.settings.preferredSource || 'auto');
    syncField(clientId, spotify.clientId || '');
    syncField(country, apple.country || 'kr');
    setText(atelierStatus, translateStatus(atelier.detail) || t('Windows atelier 0.9.14 이상에서 현재 곡의 제목·아티스트·앨범명·실제 커버를 직접 읽어요. 외부 카탈로그 검색은 하지 않아요.'));
    setText(spotifyStatus, spotify.authorized ? t`계정 연결됨 · ${translateStatus(spotify.detail) || t('재생 기기를 확인하고 있어요.')}` : translateStatus(spotify.detail) || t('Client ID를 저장한 뒤 Spotify 계정으로 로그인해 주세요. Client Secret은 사용하지 않아요.'));
    setText(appleStatus, translateStatus(apple.detail) || t('macOS 14 이상에서 보조 프로그램 설치 후 연결해 주세요. iPhone·iPad 앱 연동은 지원하지 않아요.'));
    setText(connectAtelier, atelier.enabled ? t('atelier 다시 연결') : t('atelier 연결'));
    setText(login, spotify.authorized ? t('Spotify 다시 연결') : t('Spotify 로그인'));
    setText(connectApple, apple.enabled ? t('Apple Music 다시 연결') : t('Apple Music 앱 연결'));
    disconnectAtelier.hidden = !atelier.enabled;
    restart.hidden = !atelier.reloadRequired;
    disconnectSpotify.hidden = !spotify.authorized;
    disconnectApple.hidden = !apple.enabled;
  };
}
function settingsPane(pane) {
  // Keep native controls mounted for the lifetime of this settings page.
  const switches = new Map();
  const display = h('section','control-grid');
  const guide = h('details','control-guide');
  guide.append(h('summary','',t('표시 및 공유 도움말')));
  pane.append(display);
  const glyph = path => {
    const node = h('span','control-glyph');
    node.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
    return node;
  };
  function settingToggle(key, short, title, description, path) {
    const input = toggle(display, short, '', state.settings[key], value => request('UPDATE_SETTINGS', { patch: { [key]: value } }));
    input.setAttribute('aria-label',title);
    const row = input.closest('label'); row.title = description;
    row.prepend(glyph(path)); row.querySelector('small').remove();
    const info = h('p','muted',description); info.id = 'help-'+key;
    input.setAttribute('aria-describedby',info.id);
    guide.append(h('strong','',title),info);
    switches.set(key,input);
  }
  settingToggle('overlayEnabled',t('오버레이'),t('오버레이 표시'),t('브라우저 우하단에서 친구들의 음악을 봐요.'),'M3 5h18v14H3z M11 11h7v5h-7z');
  settingToggle('sharePlayback',t('음악 공유'),t('내 재생 정보 공유'),t('같은 방 친구들에게 내가 듣는 음악을 보여줘요.'),'M9 17V5l11-2v12M9 9l11-2M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0');
  const counter = h('div','friend-count');
  const count = h('input','count-number');
  Object.assign(count,{ type:'number', min:1, max:50, step:1, inputMode:'numeric', placeholder:'50' });
  count.setAttribute('aria-label',t('최대 표시 친구 수'));
  const slider = h('input','count-slider');
  Object.assign(slider,{ type:'range', min:1, max:50, step:1 });
  slider.setAttribute('aria-label',t('친구 수 조절'));
  const all = h('button','all-friends',t('전체')); all.type = 'button';
  const head = h('div','count-heading');
  head.append(glyph('M16 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a3.5 3.5 0 0 1 0 7M18 14q4 1 4 6'), h('strong','',t('표시할 친구 수')),count,h('span','',t('명')),all);
  const rail = h('div','count-rail');
  rail.append(h('span','','1'),slider,h('span','','50'));
  counter.append(head,rail); display.append(counter);
  let editing = false, saving = false;
  function showLimit(n) {
    count.value = n ? String(n) : '';
    slider.value = String(n || 50);
    slider.style.setProperty('--amount', ((Number(slider.value)-1)/49*100)+'%');
    slider.setAttribute('aria-valuetext', n ? ui.language === 'en' ? String(n) : n + t('명') : t('전체'));
    all.setAttribute('aria-pressed',String(!n));
  }
  async function commit(n) {
    if (saving) return;
    editing = false;
    if (!Number.isInteger(n) || n < 0 || n > 50) { showLimit(state.settings.maxVisibleFriends); return; }
    showLimit(n);
    if (n === (state.settings.maxVisibleFriends || 0)) return;
    saving = true; count.disabled = slider.disabled = all.disabled = true;
    try { await request('UPDATE_SETTINGS',{ patch:{ maxVisibleFriends:n } }); state.settings.maxVisibleFriends = n; }
    catch (error) { showLimit(state.settings.maxVisibleFriends); notice(translateStatus(error.message),true); }
    finally { saving = false; count.disabled = slider.disabled = all.disabled = false; }
  }
  count.onfocus = () => count.select();
  count.oninput = () => { editing = true; if (count.validity.valid && count.value) showLimit(count.valueAsNumber); };
  count.onchange = () => commit(count.valueAsNumber);
  count.onblur = () => { if (editing) commit(count.valueAsNumber); };
  count.onkeydown = event => { if (event.key === 'Enter') count.blur(); };
  slider.oninput = () => { editing = true; showLimit(slider.valueAsNumber); };
  slider.onchange = () => commit(slider.valueAsNumber);
  all.onpointerdown = event => event.preventDefault();
  all.onclick = () => commit(0);
  settingToggle('hideOfflineUsers',t('오프라인 숨김'),t('오프라인 사용자 숨기기'),t('서버 연결이 끊긴 친구를 숨겨요. 반영에는 최대 약 65초가 걸릴 수 있어요.'),'M2 2l20 20M8 5a17 17 0 0 1 14 3M2 8l2-1M5 12q2-2 4-2M14 10q3 0 5 2M8 16q4-3 8 0M12 20h.1');
  settingToggle('hideInactiveUsers',t('미재생 숨김'),t('재생하지 않는 사용자 숨기기'),t('일시정지·정지했거나 재생 정보를 공개하지 않은 친구를 숨겨요.'),'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9.5 8v8M14.5 8v8');
  settingToggle('shareLastActive',t('활동 공개'),t('최근 활동 공개'),t('프로필에서 마지막 활동 시간을 보여줘요.'),'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2');
  const floating = button('', () => request('OPEN_FLOATING'), 'float-link', false);
  floating.setAttribute('aria-label',t('항상 위 창 설정'));
  floating.append(glyph('M9 3h12v12H9zM15 18v3H3V9h3'),h('strong','',t('항상 위 창')),h('span','chevron','›'));
  display.append(floating);
  const localeField = h('label', 'field language-choice');
  const locale = h('select');
  locale.id = 'ui-language';
  for (const [value, label] of [['auto', t('자동 · Chrome 언어')], ['ko', '한국어'], ['en', 'English'], ['ja', '日本語']]) {
    const option = h('option', '', label); option.value = value; locale.append(option);
  }
  locale.value = state.settings.uiLanguage || 'auto';
  locale.addEventListener('change', () => task(async () => {
    try {
      await request('UPDATE_SETTINGS', { patch: { uiLanguage: locale.value } });
      await refresh();
      notice(t('표시 언어를 저장했어요.'));
    } catch (error) { locale.value = state.settings.uiLanguage || 'auto'; throw error; }
  }, locale, false));
  localeField.append(h('span', '', t('표시 언어')), locale);
  display.after(localeField);
  const music = h('div', 'setting-field');
  const label = h('label', 'field'); label.append(h('span', '', t('내 곡명 공유 언어')));
  const language = h('select');
  for (const [value, text] of Object.entries(SONG_TITLE_LANGUAGES)) {
    const option = h('option', '', t(text)); option.value = value; language.append(option);
  }
  language.value = state.settings.songTitleLanguage;
  language.setAttribute('aria-label', t('내 곡명 공유 언어'));
  language.setAttribute('aria-describedby', 'song-title-language-help');
  language.addEventListener('change', () => task(async () => {
    try { await request('UPDATE_SETTINGS', { patch: { songTitleLanguage: language.value } }); }
    catch (error) { language.value = state.settings.songTitleLanguage; throw error; }
    notice(t('내 곡명 공유 언어를 저장했어요.'));
  }, language));
  const help = h('p', 'muted', t('YouTube Music에 적용돼요. 해당 언어 제목이 없으면 원래 제목을 사용해요.'));
  help.id = 'song-title-language-help';
  label.append(language); music.append(label); guide.append(help);
  const access = h('div', 'setting-action'); access.append(h('strong', '', t('다른 웹사이트에도 표시')));
  access.append(button(t('웹사이트 표시 허용'), async () => {
    const granted = await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
    if (!granted) throw new Error(t('허용된 웹사이트에서만 표시할 수 있어요.'));
    await request('REFRESH_PERMISSION'); notice(t('일반 웹페이지에서도 표시해요.'));
  }, 'secondary')); pane.append(access,guide);
  const updateConnections = appConnectionsPane(pane, music);
  const advanced = h('details', 'advanced-settings'); advanced.open = advancedSettingsExpanded; advanced.addEventListener('toggle', () => { if (advanced.isConnected) advancedSettingsExpanded = advanced.open; }); advanced.append(h('summary', '', t('고급 설정'))); pane.append(advanced);
  const form = h('form', 'card flat-section'); form.append(h('h3', '', t('표시하지 않을 사이트')));
  const sites = field(form, t('사이트 주소를 한 줄에 하나씩 입력하세요'), { multiline: true, value: state.settings.hiddenSites.join('\n'), rows: 3, placeholder: 'example.com' });
  const save = button(t('저장'), null, 'secondary'); save.type = 'submit'; const actions = h('div', 'actions'); actions.append(save); form.append(actions);
  form.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    await saveField(sites, text => request('UPDATE_SETTINGS', { patch: { hiddenSites: text.split('\n').map(value => value.trim()).filter(Boolean) } }));
    notice(t('저장했어요.'));
  }, save); }); advanced.append(form);
  const connection = card(t('공유 서버')); connection.classList.add('flat-section'); connection.append(h('p', 'muted', state.settings.serverUrl));
  for (const [name, url] of [['YouTube Music', 'https://music.youtube.com/'], ['Spotify', 'https://open.spotify.com/'], ['Apple Music', 'https://music.apple.com/']]) connection.append(button(t`${name} 열기`, () => chrome.tabs.create({ url }), 'text'));
  if (!state.self) connectForm(pane);
  else {
    if (state.settings.serverUrl !== DEFAULT_SETTINGS.serverUrl) connection.append(button(t('공용 서버로 연결'), () => { pane.replaceChildren(); connectForm(pane, DEFAULT_SETTINGS.serverUrl); }, 'secondary', false));
    connection.append(button(t('다른 서버에 연결'), () => { pane.replaceChildren(); connectForm(pane); }, 'text', false));
  }
  advanced.append(connection);
  updateSettingsView = () => {
    for (const [key, input] of switches) if (!input.disabled) input.checked = state.settings[key];
    if (!editing && !saving) showLimit(state.settings.maxVisibleFriends || 0);
    syncField(locale, state.settings.uiLanguage || 'auto');
    syncField(language, state.settings.songTitleLanguage);
    syncField(sites, state.settings.hiddenSites.join('\n'));
    updateConnections();
  };
  updateSettingsView();
}
async function renderPane() {
  const revision = ++renderRevision;
  paneKey = viewKey();
  profileView = null;
  updateSettingsView = null;
  const pane = document.querySelector('#pane'); pane.replaceChildren(); pane.dataset.pane = tab;
  try {
    if (tab === 'profile') await profilePane(pane, revision);
    else if (tab === 'recommend') await recommendPane(pane);
    else if (tab === 'settings') settingsPane(pane);
    else roomPane(pane);
  } catch (error) { if (revision === renderRevision) pane.append(h('p', 'empty', translateStatus(error.message))); }
}
window.addEventListener('pagehide', () => { profileDraft?.flush(); });
ui.use((await globalThis.chrome?.storage?.local?.get('settings'))?.settings?.uiLanguage);
setup();
renderHeader();
const initialPane = document.querySelector('#pane');
const retry = button(t('다시 불러오기'), refresh, 'secondary', false);
retry.hidden = true;
initialPane.append(h('p', 'empty', t('설정을 불러오는 중…')), retry);
const slowLoad = setTimeout(() => { if (!appliedRevision) retry.hidden = false; }, 3500);
refresh().catch(error => {
  if (!appliedRevision) { retry.hidden = false; notice(translateStatus(error.message), true); }
}).finally(() => clearTimeout(slowLoad));
chrome.runtime.onMessage.addListener(message => { if (message.type === 'APP_STATE_CHANGED') refresh().catch(() => {}); });
setInterval(() => {
  if (tab !== 'profile') return;
  if (profileView?.form.isConnected && profileView.context === profileContext(target || state.self?.id)) {
    profileView.update(); profileView.reloadHistory();
  } else if (!document.querySelector('form[data-dirty="true"]')) refresh().catch(() => {});
}, 30_000);
