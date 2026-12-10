import { DEFAULT_SETTINGS, SONG_TITLE_LANGUAGES, musicItem, relativeTime, PLATFORM_NAMES, platformOfUrl } from './shared.js';

import { ProfileAutosave } from './profile-autosave.js';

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
let forceRefreshPending = false;
let profileCache;
let profileLoad;
let profileView;
const titles = { room: '나의 방', recommend: '곡 추천', profile: '프로필', settings: '설정' };
const h = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
async function request(type, values = {}) {
  const response = await chrome.runtime.sendMessage({ type, ...values });
  if (!response?.ok) throw new Error(response?.error || '익스텐션을 다시 열어 주세요.');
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
  try { await action(); if (refreshAfter) await refresh(true); }
  catch (error) { notice(error.message, true); }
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
  const cancel = button('취소', hide, 'secondary', false);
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
    try { await onChange(next); if (refreshOnChange) await refresh(true); }
    catch (error) { input.checked = !next; notice(error.message, true); }
    finally { input.disabled = false; }
  }); row.append(copy, input); container.append(row); return input;
}
function card(title, soft = false) {
  const e = h('section', `card${soft ? ' soft' : ''}`); if (title) e.append(h('h3', '', title)); return e;
}
function face(user) {
  const e = h('span', 'face', [...(user.displayName || '나')].slice(0, 2).join(''));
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
  copy.append(h('strong', '', item.title), h('small', '', `${item.artist || '아티스트 정보 없음'}${item.album ? ` · ${item.album}` : ''}${item.albumArtist ? ` · 앨범 아티스트: ${item.albumArtist}` : ''} · ${PLATFORM_NAMES[platformOfUrl(item.sourceUrl)] || ''} · ${item.type === 'album' ? '앨범' : '곡'}`)); e.append(artwork(item), copy); return e;
}
function followMatchPanel(pane, userId) {
  const following = state.following, match = following?.userId === userId && following.status === 'needs-match' ? following.match : null;
  if (!match) return;
  const panel = card(`${PLATFORM_NAMES[match.targetPlatform]}에서 같은 곡 선택`); panel.classList.add('follow-match-panel');
  panel.append(h('p', 'muted', match.message));
  for (const item of match.candidates) {
    const choice = button('', () => request('SELECT_FOLLOW_MATCH', { requestId: match.requestId, sourceUrl: item.sourceUrl }), 'match-choice secondary');
    const length = item.durationMs ? `${Math.floor(item.durationMs / 60000)}:${String(Math.floor(item.durationMs / 1000) % 60).padStart(2, '0')}` : '길이 정보 없음';
    choice.append(h('strong', '', item.title), h('small', '', `${item.artist || '아티스트 정보 없음'} · ${item.album || '앨범 정보 없음'} · ${length}`), h('small', '', item.reason)); panel.append(choice);
  }
  const current = state.controls?.currentTrack;
  if (current && platformOfUrl(current.sourceUrl) === match.targetPlatform) panel.append(button(`내 현재 곡과 연결 · ${current.title}`, () => request('SELECT_FOLLOW_MATCH', { requestId: match.requestId, sourceUrl: current.sourceUrl, useCurrent: true }), 'text'));
  panel.append(button('다시 찾기', () => request('RETRY_FOLLOW_MATCH', { requestId: match.requestId }), 'text')); pane.append(panel);
}
function setup() {
  app.innerHTML = '<div class="shell"><aside><div class="brand"><span class="brand-mark" aria-hidden="true">✳</span>sharflower</div><nav class="nav" aria-label="설정 메뉴"></nav></aside><main><header class="header"><h1></h1><span class="connection"></span></header><div id="pane"></div></main></div><div id="status" role="status" hidden></div>';
  for (const [key, label, symbol] of [['room', '나의 방', '◌'], ['recommend', '곡 추천', '♫'], ['profile', '프로필', '○'], ['settings', '설정', '☷']]) {
    const navButton = button('', () => { tab = key; if (key === 'profile') target = null; return render(); }, '', false);
    const navIcon = h('span', 'nav-icon', symbol); navIcon.setAttribute('aria-hidden', 'true');
    navButton.dataset.tab = key; navButton.append(navIcon, document.createTextNode(label));
    document.querySelector('.nav').append(navButton);
  }
}
async function refresh(force = false) {
  forceRefreshPending ||= force;
  const revision = ++refreshRevision;
  const next = await request('GET_APP');
  if (revision !== refreshRevision) return;
  const roomChanged = state.room?.id !== next.room?.id || state.room?.ownerId !== next.room?.ownerId;
  const explicitRefresh = forceRefreshPending;
  state = next;
  document.documentElement.dataset.theme = state.settings?.theme || 'auto';
  force = forceRefreshPending || roomChanged; forceRefreshPending = false;
  renderHeader();
  // Finishing an earlier action must not dismiss a confirmation opened since.
  if (!roomChanged && document.querySelector('.inline-confirmation:not([hidden])')) return;
  if (!explicitRefresh && tab === 'profile' && profileView?.form.isConnected && profileView.context === profileContext(target || state.self?.id)) {
    profileView.update(); return;
  }
  if (force || !document.querySelector('form[data-dirty="true"]')) await renderPane();
}
function renderHeader() {
  const title = tab === 'profile' ? target && target !== state.self?.id ? '친구 프로필' : '내 프로필' : titles[tab] || titles.room;
  document.querySelector('h1').textContent = title;
  const status = document.querySelector('.connection'); status.className = `connection${state.connected ? ' online' : ''}`;
  status.textContent = state.connected ? '연결됨' : state.self ? '재연결 중' : '연결 전';
  document.querySelectorAll('.nav button').forEach(b => { b.classList.toggle('active', b.dataset.tab === tab); b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'); });
}
async function render() { renderHeader(); await renderPane(); }
function connectForm(pane, serverUrl = state.settings.serverUrl) {
  const form = h('form', 'card'); form.append(h('h3', '', '서버 연결'), h('p', 'muted', '이름을 입력해 공유 서버에 연결하세요.'));
  const name = field(form, '내 이름', { value: state.self?.displayName || '', placeholder: '친구들에게 보여줄 이름', maxLength: 30, required: true, autoComplete: 'nickname' });
  const advanced = h('details'); advanced.append(h('summary', '', '서버 설정 (선택)'));
  const server = field(advanced, '공유 서버', { type: 'url', value: serverUrl, placeholder: 'https://music.example.com', required: true }); form.append(advanced);
  const actions = h('div', 'actions'); const submit = button('연결하기'); submit.type = 'submit'; actions.append(submit); form.append(actions);
  form.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const url = new URL(server.value);
    const allowed = await chrome.permissions.request({ origins: [`${url.origin}/*`] });
    if (!allowed) throw new Error('선택한 공유 서버의 접근 권한이 필요합니다.');
    await request('CONNECT', { serverUrl: url.origin, displayName: name.value }); form.dataset.dirty = 'false'; notice('서버에 연결했어요.');
  }, submit); }); pane.append(form);
  pane.append(h('p', 'muted', '친구에게 받은 방 코드로 참여하세요. 별도의 서버 실행은 필요하지 않아요.'));
}
function roomForms(pane) {
    const create = h('form', 'card soft'); create.append(h('h2', '', '방 만들기'), h('p', 'muted', '방을 만들고 코드를 친구에게 건네세요.'));
    const name = field(create, '방 이름', { placeholder: '예: 오후의 작업실', maxLength: 30, required: true });
    const passwordFields = h('div'); passwordFields.hidden = true;
    const password = field(passwordFields, '방 비밀번호', { type: 'password', minLength: 8, maxLength: 64, autoComplete: 'new-password', placeholder: '8~64자' });
    const localToggle = toggle(create, '비밀번호 사용', '비밀번호를 아는 친구만 들어올 수 있어요.', false, value => {
      passwordFields.hidden = !value; password.required = value; create.dataset.dirty = 'true';
    }, false);
    create.append(passwordFields); const actions = h('div', 'actions'); const submit = button('방 만들기'); submit.type = 'submit'; actions.append(submit); create.append(actions);
    create.addEventListener('submit', e => { e.preventDefault(); task(async () => { await api('/v1/rooms', 'POST', { name: name.value, password: localToggle.checked ? password.value : '', requestId: crypto.randomUUID() }); create.dataset.dirty = 'false'; roomFormsExpanded = false; notice('방이 만들어졌어요. 코드를 친구에게 공유해 보세요.'); }, submit); });
    const join = h('form', 'card'); join.append(h('h3', '', '친구의 방에 들어가기'));
    const code = field(join, '방 코드', { value: new URL(location.href).searchParams.get('room') || '', placeholder: '친구에게 받은 코드', required: true, maxLength: 20 });
    const secret = field(join, '비밀번호 (설정된 방만)', { type: 'password', maxLength: 64, autoComplete: 'off' });
    const joinActions = h('div', 'actions'); const joinButton = button('참여하기', null, 'secondary'); joinButton.type = 'submit'; joinActions.append(joinButton); join.append(joinActions);
    join.addEventListener('submit', e => { e.preventDefault(); task(async () => { await api('/v1/rooms/join', 'POST', { code: code.value, password: secret.value }); join.dataset.dirty = 'false'; roomFormsExpanded = false; notice('방에 들어왔어요.'); }, joinButton); });
    pane.append(create, join);
}
function roomPane(pane) {
  if (!state.self) return connectForm(pane);
  const rooms = state.rooms || (state.room ? [state.room] : []);
  if (rooms.length) {
    const choices = card(`참여 중인 방 (${rooms.length}/5)`); choices.classList.add('flat-section', 'room-switching'); const list = h('div', 'room-list');
    for (const room of rooms) {
      const choose = button('', () => request('SWITCH_ROOM', { roomId: room.id }), 'room-choice secondary');
      choose.setAttribute('aria-label', `${room.name} 방 선택`); choose.setAttribute('aria-pressed', String(room.id === state.room?.id));
      const copy = h('span'); copy.append(h('strong', '', room.name), h('small', '', `${room.memberCount || 1}명${room.ownerId === state.self.id ? ' · 방장' : ''}`));
      choose.append(copy, h('span', 'room-selected', room.id === state.room?.id ? '●' : '')); list.append(choose);
    }
    if (rooms.length === 1) { choices.querySelector('h3').hidden = true; list.hidden = true; choices.classList.add('single-room'); }
    choices.append(list);
    if (rooms.length < 5) {
      const details = h('details', 'add-room'); details.open = roomFormsExpanded; details.addEventListener('toggle', () => { if (details.isConnected) roomFormsExpanded = details.open; }); details.append(h('summary', '', '방 추가로 만들기 또는 참여하기')); roomForms(details); choices.append(details);
    } else choices.append(h('p', 'muted', '최대 5개 방에 참여 중이에요. 다른 방을 추가하려면 한 방에서 나와 주세요.'));
    pane.append(choices);
  }
  if (!state.room) { roomForms(pane); return; }
  const room = state.room;
  const summary = card('', true);
  const heading = h('div', 'card-head'); heading.append(h('h2', '', room.name), h('span', 'pill', room.hasPassword ? '비밀번호 있음' : '열린 방')); summary.append(heading);
  const share = h('div', 'room-share'); share.append(h('div', 'room-code', room.code), button('방 코드 복사', async () => { await navigator.clipboard.writeText(room.code); notice('복사했어요.'); }, 'secondary'));
  summary.append(share); pane.prepend(summary);
  const people = card('방 참여자'); people.classList.add('flat-section'); const list = h('div', 'member-list');
  for (const member of state.members) {
    const item = button('', () => { tab = 'profile'; target = member.id; return render(); }, 'member', false);
    const copy = h('span', 'member-copy'); copy.append(h('span', 'member-name', `${member.displayName}${member.id === state.self.id ? ' (나)' : ''}${member.id === room.ownerId ? ' · 방장' : ''}`), h('small', '', member.playback?.track?.title || (member.online ? '음악을 고르는 중' : '오프라인')));
    item.append(face(member), copy, h('span', `dot${member.online ? ' online' : ''}`)); list.append(item);
  }
  people.append(list); pane.append(people);
  if (room.ownerId === state.self.id) {
    const management = h('details', 'room-management'); management.open = roomManagementExpanded; management.append(h('summary', '', '방 관리'));
    management.addEventListener('toggle', () => { if (management.isConnected) roomManagementExpanded = management.open; });
    pane.append(management);
    const security = h('form', 'card'); security.append(h('h3', '', '방 비밀번호 변경'), h('p', 'muted', '비워 두고 저장하면 비밀번호를 해제해요.'));
    const password = field(security, '새 비밀번호', { type: 'password', minLength: 8, maxLength: 64, autoComplete: 'new-password' });
    const save = button('변경하기', null, 'secondary'); save.type = 'submit'; const actions = h('div', 'actions'); actions.append(save); security.append(actions);
    security.addEventListener('submit', e => { e.preventDefault(); task(async () => { await api('/v1/rooms/current', 'PATCH', { roomId: room.id, password: password.value }); security.dataset.dirty = 'false'; notice('방 설정을 저장했어요.'); }, save); }); management.append(security);
    const transfer = h('form', 'card'); transfer.append(h('h3', '', '방장 권한 넘기기'));
    const label = h('label', 'field'); label.append(h('span', '', '새 방장')); const select = h('select'); select.required = true; select.setAttribute('aria-label', '새 방장');
    const placeholder = h('option', '', '참여자를 선택하세요'); placeholder.value = ''; select.append(placeholder);
    for (const member of state.members.filter(member => member.id !== state.self.id)) { const option = h('option', '', member.displayName); option.value = member.id; select.append(option); }
    select.addEventListener('change', () => { transfer.dataset.dirty = 'true'; });
    label.append(select); transfer.append(label);
    const handover = button('방장 권한 넘기기', null, 'secondary'); handover.type = 'submit'; handover.disabled = select.options.length <= 1;
    transfer.append(h('p', 'muted', '선택한 참여자가 비밀번호 변경과 방 종료 권한을 갖게 됩니다. 나는 이 방에 일반 참여자로 남아요.'), handover);
    const confirmation = inlineConfirmation(transfer, handover, {
      label: '방장 권한 양도 확인', confirmText: '권한 넘기기 확인',
      message: member => `${member.displayName}님에게 이 방의 방장 권한을 넘길까요? 나는 일반 참여자로 남습니다.`,
      onClose: () => { select.disabled = false; },
      action: async member => {
        await api('/v1/rooms/transfer', 'POST', { roomId: room.id, userId: member.id });
        transfer.dataset.dirty = 'false'; notice('방장 권한을 넘겼어요.');
      }
    });
    confirmation.panel.dataset.transferConfirmation = '';
    transfer.addEventListener('submit', event => {
      event.preventDefault();
      const member = state.members.find(member => member.id === select.value && member.id !== state.self.id);
      if (!member) { notice('권한을 넘길 참여자를 선택해 주세요.', true); return; }
      select.disabled = true; confirmation.show({ id: member.id, displayName: member.displayName });
    }); management.append(transfer);

  }
  const leaveForm = h('form', 'room-leave'); leaveForm.addEventListener('submit', event => event.preventDefault());
  const leave = button(room.ownerId === state.self.id ? '방 종료하고 나가기' : '방 나가기', null, 'text'); leaveForm.append(leave);
  const leaving = inlineConfirmation(leaveForm, leave, {
    label: '방 나가기 확인', confirmText: room.ownerId === state.self.id ? '방 종료 확인' : '방 나가기 확인',
    message: room.ownerId === state.self.id ? '이 방을 종료하면 모든 참여자가 이 방에서 나가게 됩니다. 다른 방은 유지됩니다.' : '이 방에서 나갈까요? 다른 방의 참여는 유지됩니다.',
    action: async () => { await api('/v1/rooms/leave', 'POST', { roomId: room.id }); leaveForm.dataset.dirty = 'false'; notice('방에서 나왔어요.'); }
  });
  leave.addEventListener('click', () => leaving.show()); pane.append(leaveForm);
}
async function recommendPane(pane) {
  if (!state.self) return connectForm(pane);
  if (!state.room) { pane.append(h('p', 'empty', '추천할 방을 선택해 주세요.')); return recommendationHistory(pane, state.self.id, () => pane.isConnected && tab === 'recommend', '내 추천 이력').reload(); }
  pane.append(h('p', 'pane-context', state.room.name + '에 공유'));
  const savedNotice = () => notice('추천했어요.');
  const current = state.self.recommendation;
  if (current) {
    const active = card('추천 중'); active.classList.add('flat-section'); active.append(musicCard(current.item));
    active.append(button('추천 해제', async () => { await api(`/v1/recommendations/${current.id}`, 'DELETE'); notice('추천을 해제했어요.'); }, 'text')); pane.append(active);
  }
  const track = state.self.playback?.track;
  const now = card('지금 듣는 곡'); now.classList.add('recommend-now');
  if (track) {
    now.append(musicCard(track));
    const recommend = button('지금 곡 추천', async () => { await api('/v1/recommendations', 'POST', { roomId: state.room.id, item: track, requestId: crypto.randomUUID() }); savedNotice(); });
    recommend.disabled = platformOfUrl(track.sourceUrl) === 'atelier'; now.append(recommend);
    if (recommend.disabled) now.append(h('p','muted','atelier 로컬 곡은 현재 정보와 커버를 공유하며 재생 가능한 추천 링크는 제공하지 않아요.'));
  } else now.append(h('p', 'muted', '연결한 음악 플레이어에서 곡을 재생하면 바로 추천할 수 있어요.'));
  pane.insertBefore(now, pane.querySelector('.card'));
  const form = h('form', 'card'); form.append(h('h3', '', '다른 곡이나 앨범 추천하기'));
  const link = field(form, '음악 링크', { type: 'url', required: true, placeholder: 'YouTube Music, Spotify, Apple Music 링크' });
  const title = field(form, '곡·앨범 이름', { required: true, maxLength: 200 });
  const artist = field(form, '아티스트', { maxLength: 200 });
  const typeLabel = h('label', 'field'); typeLabel.append(h('span', '', '종류'));
  const type = h('select'); for (const [value, label] of [['track', '곡'], ['album', '앨범']]) { const option = h('option', '', label); option.value = value; type.append(option); } typeLabel.append(type); form.append(typeLabel);
  const details = h('details'); details.append(h('summary', '', '커버 이미지 추가 (선택)'));
  const cover = field(details, '커버 이미지 주소', { type: 'url', placeholder: '커버가 없으면 기본 이미지를 사용해요.' }); form.append(details);
  const actions = h('div', 'actions'); const submit = button('방 전체에 추천하기'); submit.type = 'submit'; actions.append(submit); form.append(actions);
  form.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const item = musicItem({ type: type.value, title: title.value, artist: artist.value, sourceUrl: link.value, coverUrl: cover.value });
    await api('/v1/recommendations', 'POST', { roomId: state.room.id, item, requestId: crypto.randomUUID() }); form.dataset.dirty = 'false'; savedNotice();
  }, submit); });
  const other = h('details', 'link-recommendation'); other.open = linkRecommendationExpanded; other.addEventListener('toggle', () => { if (other.isConnected) linkRecommendationExpanded = other.open; }); other.append(h('summary', '', '링크로 추천'), form); pane.append(other);
  await recommendationHistory(pane, state.self.id, () => pane.isConnected && tab === 'recommend', '내 추천 이력').reload();
}
function recommendationHistory(pane, userId, current, title) {
  const history = card(title); history.classList.add('recommendation-history', 'flat-section');
  const filters = h('div', 'filter');
  for (const [value, label] of [['all', '전체'], ['track', '곡'], ['album', '앨범']]) filters.append(button(label, () => {
    historyType = value;
    [...filters.children].forEach((item, index) => item.classList.toggle('active', ['all', 'track', 'album'][index] === value));
    return reload();
  }, value === historyType ? 'active' : '', false));
  const contents = h('div'); history.append(filters, contents); pane.append(history);
  let revision = 0;
  async function reload(force = false) {
    const requestRevision = ++revision;
    contents.replaceChildren(h('p', 'empty', '불러오는 중…'));
    try {
      const profile = await loadProfile(userId, force);
      if (!current() || !contents.isConnected || requestRevision !== revision) return;
      contents.replaceChildren();
      const items = profile.history.filter(entry => historyType === 'all' || entry.item.type === historyType);
      if (!items.length) contents.append(h('p', 'empty', '아직 추천한 음악이 없어요.'));
      for (const entry of items) {
        const link = h('a', 'history-row'); link.href = entry.item.sourceUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; if (platformOfUrl(entry.item.sourceUrl) === 'atelier') { link.removeAttribute('href'); link.removeAttribute('target'); link.title='로컬 곡 · 웹에서 열 수 없음'; }
        const copy = h('div', 'music-copy'); copy.append(h('strong', '', entry.item.title), h('small', '', entry.item.artist));
        const time = h('time', '', relativeTime(entry.createdAt)); time.title = new Date(entry.createdAt).toLocaleString();
        link.append(artwork(entry.item), copy, time); contents.append(link);
      }
    } catch {
      if (!current() || !contents.isConnected || requestRevision !== revision) return;
      contents.replaceChildren(h('p', 'empty', '추천 이력을 불러오지 못했어요.'), button('추천 이력 다시 불러오기', () => reload(true), 'secondary', false));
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
  const avatar = h('button', 'avatar-editor'); avatar.type = 'button'; avatar.setAttribute('aria-label', '프로필 사진 변경');
  const edit = h('span', 'avatar-edit-icon', '✎'); edit.setAttribute('aria-hidden', 'true');
  avatar.append(face({ ...user, avatarUrl: draft.values.avatarUrl }), edit);
  const photo = h('input', 'photo-input'); photo.type = 'file'; photo.accept = 'image/png,image/jpeg,image/webp';
  photo.tabIndex = -1; photo.setAttribute('aria-label', '프로필 사진');
  avatar.addEventListener('click', () => photo.click());
  photo.addEventListener('click', () => { form.dataset.dirty = 'true'; });
  photo.addEventListener('cancel', () => { form.dataset.dirty = String(draft.pending.size > 0 || draft.saving); });
  const copy = h('div', 'profile-copy');
  const heading = h('h2', 'sr-only', user.displayName);
  const label = h('label', 'profile-name-field'); label.append(h('span', 'sr-only', '이름'));
  const name = h('input'); name.value = draft.values.displayName; name.maxLength = 30; name.required = true;
  name.autoComplete = 'nickname'; label.append(name);
  const status = h('span', 'save-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const retry = h('button', 'text save-retry', '다시 저장'); retry.type = 'button'; retry.hidden = true;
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
    status.textContent = draft.error || (dirty ? '저장 중…' : draft.saved ? '저장됨' : '변경하면 자동 저장');
    status.classList.toggle('error', Boolean(draft.error)); retry.hidden = !draft.error || !name.value.trim();
  };
  name.addEventListener('input', () => draft.set('displayName', name.value));
  name.addEventListener('blur', () => draft.flush());
  form.addEventListener('submit', event => { event.preventDefault(); draft.flush(); });
  photo.addEventListener('change', async () => {
    const file = photo.files[0]; if (!file) return;
    const selection = draft.photoSelection = (draft.photoSelection || 0) + 1;
    status.textContent = '사진 저장 중…';
    try {
      if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('5MB 이하 JPG, PNG, WebP 이미지를 선택해 주세요.');
      const image = await createImageBitmap(file), size = Math.min(image.width, image.height);
      const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
      canvas.getContext('2d').drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 256, 256);
      image.close();
      if (draft.photoSelection === selection && profileContext(user.id) === context) await draft.set('avatarUrl', canvas.toDataURL('image/webp', .85), true);
    } catch (error) { draft.error = error.message; draft.notify(); }
  });
  draft.notify(); return form;
}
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
  const activityText = value => value.lastActiveAt ? `최근 활동 ${relativeTime(value.lastActiveAt)}` : value.shareLastActive ? '활동 기록 없음' : '최근 활동 비공개';
  const activity = h('p', 'muted', activityText(user)); info.append(heading, activity);
  head.append(face(user), info); pane.append(head);
  if (!own && (state.following?.active && state.following.userId === userId || state.connected && state.room && user.online && user.playback?.track && state.controls?.sync &&
    (state.controls.platform === platformOfUrl(user.playback.track.sourceUrl) || state.controls.crossPlatformSync && ['youtube-music', 'spotify', 'apple-music'].includes(platformOfUrl(user.playback.track.sourceUrl))))) {
    const active = state.following?.active && state.following.userId === userId;
    info.append(button(active ? '동기화 중지' : '동기화', () => request(active ? 'STOP_FOLLOW' : 'START_FOLLOW', { userId, roomId: state.room.id }), 'secondary'));
    if (!active && state.controls.platform !== platformOfUrl(user.playback?.track?.sourceUrl)) info.append(h('p', 'muted', `${PLATFORM_NAMES[state.controls.platform]}에서 같은 음원을 찾아 연결해요. 버전이 불확실하면 후보를 선택해 주세요.`));
  }
  if (!own) followMatchPanel(pane, userId);
  let editor;
  if (own) {
    head.remove();
    editor = profileEditor(pane, user, context);
  } else {
    const history = recommendationHistory(pane, userId, current, '추천 이력');
    await history.reload();
  }
  let received, receivedContents, receivedMore, receivedTimer, receivedBusy = false;
  let receivedItems = [], receivedCursor = null, receivedVersion = -1;
  const reactionGlyphs = { heart: '❤️', exclamation: '❗', firework: '🎉', thumbsup: '👍', victory: '✌️', laugh: '😄' };
  if (own) {
    received = card('받은 반응'); received.classList.add('received-reactions', 'flat-section');
    receivedContents = h('div'); receivedMore = button('이전 반응 더 보기', () => showReceived(true), 'secondary', false); receivedMore.hidden = true;
    received.append(receivedContents, receivedMore); pane.append(received);
  }
  function renderReceived() {
    receivedContents.replaceChildren();
    if (!receivedItems.length) { receivedContents.append(h('p', 'empty', '아직 받은 반응이 없어요.')); return; }
    const groups = new Map();
    for (const entry of receivedItems) {
      if (!reactionGlyphs[entry.emoji]) continue;
      let item; try { item = musicItem(entry.item); } catch { continue; }
      if (!groups.has(item.sourceUrl)) groups.set(item.sourceUrl, { item, people: new Map() });
      const group = groups.get(item.sourceUrl), key = JSON.stringify([entry.sender.id, entry.sender.displayName, entry.emoji]);
      const person = group.people.get(key) || { name: entry.sender.displayName, emoji: entry.emoji, count: 0, latest: entry.createdAt };
      person.count++; group.people.set(key, person);
    }
    receivedContents.append(h('p', 'muted', `불러온 반응 ${receivedItems.length}개 · 곡별로 모아 보여요.`));
    for (const { item, people } of groups.values()) {
      const group = h('div', 'reaction-history-group');
      const link = h('a', 'history-row'); link.href = item.sourceUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; if (platformOfUrl(item.sourceUrl) === 'atelier') { link.removeAttribute('href'); link.removeAttribute('target'); link.title='로컬 곡 · 웹에서 열 수 없음'; }
      const copy = h('div', 'music-copy'); copy.append(h('strong', '', item.title), h('small', '', item.artist));
      link.append(artwork(item), copy); group.append(link);
      const list = h('ul', 'reaction-people');
      for (const person of people.values()) {
        const row = h('li'); row.append(h('span', '', `${reactionGlyphs[person.emoji]} ${person.name} · ${person.count}회`));
        const time = h('time', '', relativeTime(person.latest)); time.title = new Date(person.latest).toLocaleString(); row.append(time); list.append(row);
      }
      group.append(list); receivedContents.append(group);
    }
    receivedMore.hidden = !receivedCursor;
  }
  async function showReceived(more = false) {
    if (!own || !current() || receivedBusy) return;
    receivedBusy = true; receivedMore.disabled = true;
    const version = state.self?.receivedReactionVersion || 0;
    if (!receivedItems.length) receivedContents.replaceChildren(h('p', 'empty', '받은 반응을 불러오고 있어요.'));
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
      receivedContents.replaceChildren(h('p', 'empty', `받은 반응을 불러오지 못했어요. ${error.message}`), button('받은 반응 다시 불러오기', () => showReceived(), 'secondary', false));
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

function appConnectionsPane(pane) {
  const connections = state.appConnections || {}, spotify = connections.spotify || {}, apple = connections.apple || {}, atelier = connections.atelier || {};
  const section = card('앱 연동'); section.classList.add('flat-section', 'settings-section'); pane.append(section);
  const preference = h('label', 'field'); preference.append(h('span', '', '내 음악을 가져올 곳'));
  const select = h('select'); select.setAttribute('aria-label', '내 음악을 가져올 곳');
  for (const [value, text] of [['auto', '자동 · 가장 최근 재생'], ['web', '웹 플레이어만'], ['spotify-app', 'Spotify 계정의 재생 기기'], ['apple-music-app', 'Mac Apple Music 앱'], ['atelier-app', 'atelier (Windows)']]) {
    const option = h('option', '', text); option.value = value; select.append(option);
  }
  select.value = state.settings.preferredSource || 'auto';
  select.addEventListener('change', () => task(() => request('UPDATE_SETTINGS', { patch: { preferredSource: select.value } }), select));
  preference.append(select); section.append(preference);
  section.append(h('p', 'muted', '웹 플레이어는 기존처럼 바로 연결돼요. 앱 연동은 아래에서 별도로 설정해 주세요.'));
  const atelierForm = h('form', 'app-connection'); atelierForm.dataset.provider = 'atelier'; atelierForm.append(h('h3', '', 'atelier (Windows)'));
  atelierForm.append(h('p', 'muted', atelier.detail || 'Windows atelier 0.9.14 이상에서 현재 곡의 제목·아티스트·앨범명·실제 커버를 직접 읽어요. 외부 카탈로그 검색은 하지 않아요.'));
  const atelierId = field(atelierForm, 'atelier 설정에 등록할 확장 프로그램 ID', { value: atelier.extensionId || chrome.runtime.id || '', readOnly: true });
  atelierId.addEventListener('focus', () => atelierId.select());
  const atelierActions = h('div', 'actions'); atelierActions.append(button('atelier용 확장 ID 복사', () => navigator.clipboard.writeText(atelierId.value), 'secondary', false));
  const connectAtelier = button(atelier.enabled ? 'atelier 다시 연결' : 'atelier 연결', null); connectAtelier.type = 'submit';
  atelierForm.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const granted = await chrome.permissions.request({ permissions: ['nativeMessaging'] });
    if (!granted) throw new Error('atelier 연결 권한을 허용해 주세요.');
    await request('ATELIER_APP_CONNECT'); notice('atelier 연결 상태를 확인했어요.');
  }, connectAtelier); });
  atelierActions.append(connectAtelier);
  if (atelier.enabled) atelierActions.append(button('atelier 연결 해제', () => request('ATELIER_APP_DISCONNECT'), 'text'));
  if (atelier.reloadRequired) atelierActions.append(button('확장 다시 시작', () => chrome.runtime.reload(), 'secondary', false));
  const atelierDownload = h('a', '', 'atelier 설치 및 연결 안내'); atelierDownload.href = 'https://atelier-local-player.halehen14.chatgpt.site'; atelierDownload.target = '_blank'; atelierDownload.rel = 'noopener noreferrer';
  atelierForm.append(atelierActions, atelierDownload, h('p', 'muted', 'atelier 설정 → Sharflower에 위 ID를 등록한 뒤 atelier 연결을 켜세요. 태그와 실제 커버를 공유하며 원본 음원·파일 경로는 보내지 않아요. 친구 곡 재생·대기열 추가·동기화는 지원하지 않아요. 처음 권한 승인 뒤 오류가 나면 확장을 새로고침하거나 Chrome을 다시 시작하세요. 서버와 친구 확장에도 atelier 지원 버전이 필요해요.'));
  section.append(atelierForm);
  const spotifyForm = h('form', 'app-connection'); spotifyForm.dataset.provider = 'spotify'; spotifyForm.append(h('h3', '', 'Spotify 앱 · Spotify Connect'));
  spotifyForm.append(h('p', 'muted', spotify.authorized ? `계정 연결됨 · ${spotify.detail || '재생 기기를 확인하고 있어요.'}` : spotify.detail || 'Client ID를 저장한 뒤 Spotify 계정으로 로그인해 주세요. Client Secret은 사용하지 않아요.'));
  const clientId = field(spotifyForm, 'Spotify Client ID', { value: spotify.clientId || '', placeholder: '나중에 입력 가능', maxLength: 32, autocomplete: 'off', spellcheck: false });
  const save = button('Client ID 저장', null, 'secondary'); save.type = 'submit';
  spotifyForm.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    await request('SPOTIFY_CONFIGURE', { clientId: clientId.value }); spotifyForm.dataset.dirty = 'false'; notice('Client ID를 저장했어요.');
  }, save); });
  const redirect = field(spotifyForm, 'Spotify 앱에 등록할 Redirect URI', { value: spotify.redirectUrl || '', readOnly: true });
  redirect.addEventListener('focus', () => redirect.select());
  const actions = h('div', 'actions'); actions.append(save, button('URI 복사', () => navigator.clipboard.writeText(redirect.value), 'text', false));
  const login = button(spotify.authorized ? 'Spotify 다시 연결' : 'Spotify 로그인', async () => {
    const granted = await chrome.permissions.request({ permissions: ['identity'], origins: ['https://accounts.spotify.com/*', 'https://api.spotify.com/*'] });
    if (!granted) throw new Error('Spotify 연동 권한을 허용해 주세요.');
    await request('SPOTIFY_CONFIGURE', { clientId: clientId.value }); spotifyForm.dataset.dirty = 'false';
    await request('SPOTIFY_CONNECT'); notice('Spotify 계정을 연결했어요.');
  });
  actions.append(login);
  if (spotify.authorized) actions.append(button('계정 연결 해제', () => request('SPOTIFY_DISCONNECT'), 'text'));
  spotifyForm.append(actions, h('p', 'muted', 'Spotify Developer Dashboard에서 앱을 만들고 위 URI를 그대로 등록해 주세요. 개발 모드는 허용 사용자 등록이 필요하고 재생 제어·대기열 추가에는 Premium이 필요해요. 현재 재생 기기는 휴대폰이나 다른 컴퓨터일 수도 있어요.'));
  const docs = h('a', '', 'Spotify 앱 등록 안내'); docs.href = 'https://developer.spotify.com/dashboard'; docs.target = '_blank'; docs.rel = 'noopener noreferrer'; spotifyForm.append(docs);
  section.append(spotifyForm);
  const appleForm = h('form', 'app-connection'); appleForm.dataset.provider = 'apple-music'; appleForm.append(h('h3', '', 'Mac Apple Music 앱'));
  appleForm.append(h('p', 'muted', apple.detail || 'macOS 14 이상에서 보조 프로그램 설치 후 연결해 주세요. iPhone·iPad 앱 연동은 지원하지 않아요.'));
  const extensionId = field(appleForm, '보조 프로그램 설치 시 입력할 확장 프로그램 ID', { value: apple.extensionId || chrome.runtime.id || '', readOnly: true });
  extensionId.addEventListener('focus', () => extensionId.select());
  const country = field(appleForm, 'Apple Music 국가 코드', { value: apple.country || 'kr', maxLength: 2, placeholder: 'kr 또는 us', spellcheck: false });
  appleForm.append(h('p', 'muted', '정확한 곡 링크와 커버를 찾기 위해 곡명·아티스트를 Apple 카탈로그에서 검색해요. 일치하는 곡만 방에 공유하며, 로컬 파일은 공유되지 않을 수 있어요.'));
  const appleActions = h('div', 'actions'); appleActions.append(button('확장 ID 복사', () => navigator.clipboard.writeText(extensionId.value), 'secondary', false));
  const connectApple = button(apple.enabled ? 'Apple Music 다시 연결' : 'Apple Music 앱 연결', null); connectApple.type = 'submit';
  appleForm.addEventListener('submit', event => { event.preventDefault(); task(async () => {
    const granted = await chrome.permissions.request({ permissions: ['nativeMessaging'], origins: ['https://itunes.apple.com/*'] });
    if (!granted) throw new Error('Apple Music 연동 권한을 허용해 주세요.');
    await request('APPLE_APP_CONNECT', { country: country.value }); appleForm.dataset.dirty = 'false'; notice('연결 상태를 확인했어요.');
  }, connectApple); });
  appleActions.append(connectApple);
  if (apple.enabled) appleActions.append(button('앱 연결 해제', () => request('APPLE_APP_DISCONNECT'), 'text'));
  const download = h('a', '', 'Mac 보조 프로그램 다운로드 · 설치 안내'); download.href = `https://github.com/seamus08160816-droid/Sharflower/releases/tag/v${chrome.runtime.getManifest?.()?.version || '0.8.0'}`; download.target = '_blank'; download.rel = 'noopener noreferrer';
  appleForm.append(appleActions, download, h('p', 'muted', 'ZIP 압축 해제 → install.command 실행 → 위 확장 ID 입력 → 앱 연결 → Mac 자동화 권한 허용 순서로 설정해 주세요. 앱 재생 정보·이전/일시정지/다음·앱 열기를 지원해요. 대기열 추가와 친구 곡 동기화는 Apple Music 웹 플레이어에서 이용해 주세요.'));
  section.append(appleForm);
}
function settingsPane(pane) {
  const display = card('화면 표시'); display.classList.add('flat-section', 'settings-section');
  toggle(display, '오버레이 표시', '브라우저 우하단에서 친구들의 음악을 봐요.', state.settings.overlayEnabled, value => request('UPDATE_SETTINGS', { patch: { overlayEnabled: value } }));
  toggle(display, '오프라인 사용자 숨기기', '서버 연결이 끊긴 친구를 숨겨요. 연결 상태 반영에는 최대 약 65초가 걸릴 수 있어요.', state.settings.hideOfflineUsers, value => request('UPDATE_SETTINGS', { patch: { hideOfflineUsers: value } }));
  toggle(display, '재생하지 않는 사용자 숨기기', '일시정지·정지했거나 공개된 재생 정보가 없는 친구를 숨겨요. 내 재생 버튼은 계속 표시해요.', state.settings.hideInactiveUsers, value => request('UPDATE_SETTINGS', { patch: { hideInactiveUsers: value } }));
  const countField = h('div', 'setting-field'), countLabel = h('label', 'field');
  countLabel.append(h('span', '', '최대 표시 친구 수'));
  const count = h('select'); count.setAttribute('aria-label', '최대 표시 친구 수');
  for (let value = 0; value <= 50; value++) { const option = h('option', '', value ? `${value}명` : '전체 표시 (기본)'); option.value = String(value); count.append(option); }
  count.value = String(state.settings.maxVisibleFriends || 0);
  count.addEventListener('change', () => task(async () => {
    try { await request('UPDATE_SETTINGS', { patch: { maxVisibleFriends: Number(count.value) } }); }
    catch (error) { count.value = String(state.settings.maxVisibleFriends || 0); throw error; }
  }, count));
  countLabel.append(count); countField.append(countLabel, h('p', 'muted', '나를 제외한 친구 수예요. 전체 표시에서는 모든 친구를 스크롤해 볼 수 있어요.')); display.append(countField);
  pane.append(display);
  const floating = card('다른 앱 위에 표시');
  floating.className = 'setting-action';
  floating.append(
    button('항상 위 창 설정', () => request('OPEN_FLOATING'), 'secondary', false));
  display.append(floating);
  const music = h('div', 'setting-field');
  const label = h('label', 'field'); label.append(h('span', '', '내 곡명 공유 언어'));
  const language = h('select');
  for (const [value, text] of Object.entries(SONG_TITLE_LANGUAGES)) {
    const option = h('option', '', text); option.value = value; language.append(option);
  }
  language.value = state.settings.songTitleLanguage;
  language.setAttribute('aria-label', '내 곡명 공유 언어');
  language.setAttribute('aria-describedby', 'song-title-language-help');
  language.addEventListener('change', () => task(async () => {
    try { await request('UPDATE_SETTINGS', { patch: { songTitleLanguage: language.value } }); }
    catch (error) { language.value = state.settings.songTitleLanguage; throw error; }
    notice('내 곡명 공유 언어를 저장했어요.');
  }, language));
  const help = h('p', 'muted', 'YouTube Music에 적용돼요. 해당 언어 제목이 없으면 원래 제목을 사용해요.');
  help.id = 'song-title-language-help';
  label.append(language); music.append(label, help); display.append(music);
  const sharing = card('음악과 활동 공유'); sharing.classList.add('flat-section', 'settings-section');
  toggle(sharing, '내 재생 정보 공유', '같은 방 친구들에게 내가 듣는 음악을 보여줘요.', state.settings.sharePlayback, value => request('UPDATE_SETTINGS', { patch: { sharePlayback: value } }));
  toggle(sharing, '최근 활동 공개', '프로필에서 마지막 활동 시간을 보여줘요.', state.settings.shareLastActive, value => request('UPDATE_SETTINGS', { patch: { shareLastActive: value } })); pane.append(sharing);
  const access = h('div', 'setting-action'); access.append(h('strong', '', '다른 웹사이트에도 표시'));
  access.append(button('웹사이트 표시 허용', async () => {
    const granted = await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
    if (!granted) throw new Error('허용된 웹사이트에서만 표시할 수 있어요.');
    await request('REFRESH_PERMISSION'); notice('일반 웹페이지에서도 표시해요.');
  }, 'secondary')); display.append(access);
  appConnectionsPane(pane);
  const advanced = h('details', 'advanced-settings'); advanced.open = advancedSettingsExpanded; advanced.addEventListener('toggle', () => { if (advanced.isConnected) advancedSettingsExpanded = advanced.open; }); advanced.append(h('summary', '', '고급 설정')); pane.append(advanced);
  const form = h('form', 'card flat-section'); form.append(h('h3', '', '표시하지 않을 사이트'));
  const sites = field(form, '사이트 주소를 한 줄에 하나씩 입력하세요', { multiline: true, value: state.settings.hiddenSites.join('\n'), rows: 3, placeholder: 'example.com' });
  const save = button('저장', null, 'secondary'); save.type = 'submit'; const actions = h('div', 'actions'); actions.append(save); form.append(actions);
  form.addEventListener('submit', event => { event.preventDefault(); task(async () => { await request('UPDATE_SETTINGS', { patch: { hiddenSites: sites.value.split('\n').map(value => value.trim()).filter(Boolean) } }); form.dataset.dirty = 'false'; notice('저장했어요.'); }, save); }); advanced.append(form);
  const connection = card('공유 서버'); connection.classList.add('flat-section'); connection.append(h('p', 'muted', state.settings.serverUrl));
  for (const [name, url] of [['YouTube Music', 'https://music.youtube.com/'], ['Spotify', 'https://open.spotify.com/'], ['Apple Music', 'https://music.apple.com/']]) connection.append(button(`${name} 열기`, () => chrome.tabs.create({ url }), 'text'));
  if (!state.self) connectForm(pane);
  else {
    if (state.settings.serverUrl !== DEFAULT_SETTINGS.serverUrl) connection.append(button('공용 서버로 연결', () => { pane.replaceChildren(); connectForm(pane, DEFAULT_SETTINGS.serverUrl); }, 'secondary', false));
    connection.append(button('다른 서버에 연결', () => { pane.replaceChildren(); connectForm(pane); }, 'text', false));
  }
  advanced.append(connection);
}
async function renderPane() {
  const revision = ++renderRevision;
  profileView = null;
  const pane = document.querySelector('#pane'); pane.replaceChildren(); pane.dataset.pane = tab;
  try {
    if (tab === 'profile') await profilePane(pane, revision);
    else if (tab === 'recommend') await recommendPane(pane);
    else if (tab === 'settings') settingsPane(pane);
    else roomPane(pane);
  } catch (error) { if (revision === renderRevision) pane.append(h('p', 'empty', error.message)); }
}
window.addEventListener('pagehide', () => { profileDraft?.flush(); });
setup();
refresh().catch(error => notice(error.message, true));
chrome.runtime.onMessage.addListener(message => { if (message.type === 'APP_STATE_CHANGED') refresh().catch(() => {}); });
setInterval(() => {
  if (tab !== 'profile') return;
  if (profileView?.form.isConnected && profileView.context === profileContext(target || state.self?.id)) {
    profileView.update(); profileView.reloadHistory();
  } else if (!document.querySelector('form[data-dirty="true"]')) renderPane();
}, 30_000);
