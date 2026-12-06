import { DEFAULT_SETTINGS, SONG_TITLE_LANGUAGES, musicItem, relativeTime, PLATFORM_NAMES, platformOfUrl } from './shared.js';

const app = document.querySelector('#app');
let state = { settings: { ...DEFAULT_SETTINGS }, members: [] };
let tab = new URL(location.href).hash.slice(1) || 'room';
let target = new URL(location.href).searchParams.get('profile');
if (target) tab = 'profile';
let roomFormsExpanded = false;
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
  copy.append(h('strong', '', item.title), h('small', '', `${item.artist || '아티스트 정보 없음'} · ${PLATFORM_NAMES[platformOfUrl(item.sourceUrl)] || ''} · ${item.type === 'album' ? '앨범' : '곡'}`)); e.append(artwork(item), copy); return e;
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
  if (!explicitRefresh && tab === 'profile' && profileView?.form.isConnected && profileView.context === profileContext(target || state.self?.id)) {
    profileView.update(); return;
  }
  if (force || !document.querySelector('form[data-dirty="true"]')) await renderPane();
}
function renderHeader() {
  const title = titles[tab] || titles.room;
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
    const choices = card(`참여 중인 방 (${rooms.length}/5)`); const list = h('div', 'room-list');
    for (const room of rooms) {
      const choose = button('', () => request('SWITCH_ROOM', { roomId: room.id }), 'room-choice secondary');
      choose.setAttribute('aria-label', `${room.name} 방 선택`); choose.setAttribute('aria-pressed', String(room.id === state.room?.id));
      const copy = h('span'); copy.append(h('strong', '', room.name), h('small', '', `${room.memberCount || 1}명${room.ownerId === state.self.id ? ' · 방장' : ''}`));
      choose.append(copy, h('span', 'room-selected', room.id === state.room?.id ? '선택됨' : '선택')); list.append(choose);
    }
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
  summary.append(h('p', 'muted', '이 코드를 공유하면 같은 방에서 음악을 볼 수 있어요.'), h('div', 'room-code', room.code));
  summary.append(button('방 코드 복사', async () => { await navigator.clipboard.writeText(room.code); notice('방 코드를 복사했어요.'); }, 'secondary'));
  pane.append(summary);
  const people = card('방 참여자'); const list = h('div', 'member-list');
  for (const member of state.members) {
    const item = button('', () => { tab = 'profile'; target = member.id; return render(); }, 'member', false);
    const copy = h('span', 'member-copy'); copy.append(h('span', 'member-name', `${member.displayName}${member.id === state.self.id ? ' (나)' : ''}${member.id === room.ownerId ? ' · 방장' : ''}`), h('small', '', member.playback?.track?.title || (member.online ? '음악을 고르는 중' : '오프라인')));
    item.append(face(member), copy, h('span', `dot${member.online ? ' online' : ''}`)); list.append(item);
  }
  people.append(list); pane.append(people);
  if (room.ownerId === state.self.id) {
    const security = h('form', 'card'); security.append(h('h3', '', '방 비밀번호 변경'), h('p', 'muted', '비워 두고 저장하면 비밀번호를 해제해요.'));
    const password = field(security, '새 비밀번호', { type: 'password', minLength: 8, maxLength: 64, autoComplete: 'new-password' });
    const save = button('변경하기', null, 'secondary'); save.type = 'submit'; const actions = h('div', 'actions'); actions.append(save); security.append(actions);
    security.addEventListener('submit', e => { e.preventDefault(); task(async () => { await api('/v1/rooms/current', 'PATCH', { roomId: room.id, password: password.value }); security.dataset.dirty = 'false'; notice('방 설정을 저장했어요.'); }, save); }); pane.append(security);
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
    }); pane.append(transfer);

  }
  const leaveForm = h('form'); leaveForm.addEventListener('submit', event => event.preventDefault());
  const leave = button(room.ownerId === state.self.id ? '방 종료하고 나가기' : '방 나가기', null, 'text'); leaveForm.append(leave);
  const leaving = inlineConfirmation(leaveForm, leave, {
    label: '방 나가기 확인', confirmText: room.ownerId === state.self.id ? '방 종료 확인' : '방 나가기 확인',
    message: room.ownerId === state.self.id ? '이 방을 종료하면 모든 참여자가 이 방에서 나가게 됩니다. 다른 방은 유지됩니다.' : '이 방에서 나갈까요? 다른 방의 참여는 유지됩니다.',
    action: async () => { await api('/v1/rooms/leave', 'POST', { roomId: room.id }); leaveForm.dataset.dirty = 'false'; notice('방에서 나왔어요.'); }
  });
  leave.addEventListener('click', () => leaving.show()); pane.append(leaveForm);
}
function recommendPane(pane) {
  if (!state.self) return connectForm(pane);
  if (!state.room) { pane.append(h('p', 'empty', '먼저 방을 만들거나 친구의 방에 참여해 주세요.')); return; }
  const intro = card('', true); intro.append(h('h3', '', '이 방의 모든 친구에게 보여요'), h('p', 'muted', '추천은 재생 중인 커버 옆에 살짝 겹쳐 보여요. 친구가 커버를 누르면 플랫폼을 확인하고 음악을 열거나 같은 플랫폼의 다음 곡으로 추가할 수 있어요.')); pane.append(intro);
  const solo = !(state.members || []).some(member => member.id !== state.self.id);
  if (solo) intro.append(h('p', 'muted', '혼자 있어도 추천곡을 저장할 수 있어요. 나중에 들어오는 친구에게도 보여요.'));
  const savedNotice = () => notice(solo ? '추천곡을 저장했어요. 친구가 들어오면 함께 볼 수 있어요.' : '방의 모든 친구에게 추천했어요.');
  const current = state.self.recommendation;
  if (current) {
    const active = card('지금 내가 추천하는 음악'); active.append(musicCard(current.item));
    active.append(button('추천 해제', async () => { await api(`/v1/recommendations/${current.id}`, 'DELETE'); notice('추천을 해제했어요.'); }, 'text')); pane.append(active);
  }
  const track = state.self.playback?.track;
  const now = card('내가 듣던 곡 추천하기');
  if (track) {
    now.append(musicCard(track)); now.append(button('이 곡을 방 전체에 추천', async () => { await api('/v1/recommendations', 'POST', { roomId: state.room.id, item: track, requestId: crypto.randomUUID() }); savedNotice(); }));
  } else now.append(h('p', 'muted', '지원하는 음악 웹 플레이어에서 곡을 재생하면 바로 추천할 수 있어요.'));
  pane.append(now);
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
  }, submit); }); pane.append(form);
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
  let editor, nameInput;
  if (own) {
    const form = h('form', 'card'); form.append(h('h3', '', '나의 프로필'));
    const name = field(form, '이름', { value: user.displayName, maxLength: 30, required: true });
    editor = form; nameInput = name;
    const photo = field(form, '프로필 사진', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
    const save = button('프로필 저장', null, 'secondary'); save.type = 'submit'; const actions = h('div', 'actions'); actions.append(save); form.append(actions);
    form.addEventListener('submit', event => { event.preventDefault(); task(async () => {
      const body = { displayName: name.value };
      if (photo.files[0]) {
        const file = photo.files[0];
        if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('5MB 이하 JPG, PNG, WebP 이미지를 선택해 주세요.');
        const image = await createImageBitmap(file); const size = Math.min(image.width, image.height);
        const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
        canvas.getContext('2d').drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 256, 256);
        image.close(); body.avatarUrl = canvas.toDataURL('image/webp', .85);
      }
      await api('/v1/me', 'PATCH', body); form.dataset.dirty = 'false'; notice('프로필을 저장했어요.');
    }, save); }); pane.append(form);
  }
  const history = card('추천 이력');
  const filters = h('div', 'filter');
  for (const [value, label] of [['all', '전체'], ['track', '곡'], ['album', '앨범']]) filters.append(button(label, () => {
    historyType = value;
    [...filters.children].forEach((item, index) => item.classList.toggle('active', ['all', 'track', 'album'][index] === value));
    return showHistory();
  }, value === historyType ? 'active' : '', false));
  history.append(filters);
  const contents = h('div'); history.append(contents);
  pane.append(history);
  let received, receivedContents, receivedMore, receivedTimer, receivedBusy = false;
  let receivedItems = [], receivedCursor = null, receivedVersion = -1;
  const reactionGlyphs = { heart: '❤️', exclamation: '❗', firework: '🎉', victory: '✌️', laugh: '😄' };
  if (own) {
    received = card('받은 반응'); received.classList.add('received-reactions');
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
      const link = h('a', 'history-row'); link.href = item.sourceUrl; link.target = '_blank'; link.rel = 'noopener noreferrer';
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
  let historyRevision = 0;
  async function showHistory(force = false) {
    const historyRequest = ++historyRevision;
    contents.replaceChildren(h('p', 'empty', '추천 이력을 불러오고 있어요.'));
    try {
      const profile = await loadProfile(userId, force);
      if (!current() || !contents.isConnected || historyRequest !== historyRevision) return;
      contents.replaceChildren();
      const items = profile.history.filter(item => historyType === 'all' || item.item.type === historyType);
      if (!items.length) contents.append(h('p', 'empty', '아직 추천한 음악이 없어요.'));
      for (const entry of items) {
        const link = h('a', 'history-row'); link.href = entry.item.sourceUrl; link.target = '_blank'; link.rel = 'noopener noreferrer';
        const copy = h('div', 'music-copy'); copy.append(h('strong', '', entry.item.title), h('small', '', entry.item.artist));
        const time = h('time', '', relativeTime(entry.createdAt)); time.title = new Date(entry.createdAt).toLocaleString(); link.append(artwork(entry.item), copy, time); contents.append(link);
      }
    } catch (error) {
      if (!current() || !contents.isConnected || historyRequest !== historyRevision) return;
      contents.replaceChildren(h('p', 'empty', `추천 이력을 불러오지 못했어요. ${error.message}`),
        button('추천 이력 다시 불러오기', () => showHistory(true), 'secondary', false));
    }
  }
  if (own) {
    let avatar = user.avatarUrl, recommendation = user.recommendation?.id;
    profileView = { context, form: editor, reloadHistory: () => showHistory(), update() {
      if (!current()) return;
      const latest = state.self;
      heading.textContent = latest.displayName; activity.textContent = activityText(latest);
      if (latest.avatarUrl !== avatar) { avatar = latest.avatarUrl; head.firstElementChild.replaceWith(face(latest)); }
      if (editor.dataset.dirty !== 'true' && document.activeElement !== nameInput) nameInput.value = latest.displayName;
      if (latest.recommendation?.id !== recommendation) { recommendation = latest.recommendation?.id; showHistory(); }
      if ((latest.receivedReactionVersion || 0) !== receivedVersion) scheduleReceived();
    } };
  }
  await Promise.all([showHistory(), own ? showReceived() : Promise.resolve()]);
}
function settingsPane(pane) {
  const display = card('화면 표시');
  toggle(display, '오버레이 표시', '브라우저 우하단에서 친구들의 음악을 봐요.', state.settings.overlayEnabled, value => request('UPDATE_SETTINGS', { patch: { overlayEnabled: value } }));
  toggle(display, '오프라인 사용자 숨기기', '오프라인인 친구는 회색으로 남기지 않고 숨겨요.', state.settings.hideOfflineUsers, value => request('UPDATE_SETTINGS', { patch: { hideOfflineUsers: value } }));
  pane.append(display);
  const floating = card('다른 앱 위에 표시');
  floating.append(h('p', 'muted', 'Chrome이 뒤에 있어도 작은 음악 창을 다른 앱 위에 띄워요. 연결 화면에서 열기 버튼을 누른 뒤 창을 우하단으로 옮겨 주세요.'),
    button('항상 위 창 설정', () => request('OPEN_FLOATING'), 'secondary', false));
  pane.append(floating);
  const music = card('곡명 언어');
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
  const help = h('p', 'muted', 'YouTube Music에서 듣는 곡을 이 언어로 가져와 친구들에게도 그대로 공유해요. 해당 언어의 제목이 없거나 불러오지 못하면 기존 곡명을 유지해요. 친구의 곡명은 그 친구가 선택한 언어로 보여요.');
  help.id = 'song-title-language-help';
  label.append(language); music.append(label, help); pane.append(music);
  const sharing = card('음악과 활동 공유');
  toggle(sharing, '내 재생 정보 공유', '같은 방 친구들에게 내가 듣는 음악을 보여줘요.', state.settings.sharePlayback, value => request('UPDATE_SETTINGS', { patch: { sharePlayback: value } }));
  toggle(sharing, '최근 활동 공개', '프로필에서 마지막 활동 시간을 보여줘요.', state.settings.shareLastActive, value => request('UPDATE_SETTINGS', { patch: { shareLastActive: value } })); pane.append(sharing);
  const access = card('웹사이트 표시 권한'); access.append(h('p', 'muted', '음악 사이트 외의 웹페이지에서도 음악을 보려면 표시 권한을 허용해 주세요. Chrome 내부 페이지에는 표시되지 않아요.'));
  access.append(button('웹사이트 표시 허용', async () => {
    const granted = await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
    if (!granted) throw new Error('허용된 웹사이트에서만 표시할 수 있어요.');
    await request('REFRESH_PERMISSION'); notice('일반 웹페이지에서도 표시해요.');
  }, 'secondary')); pane.append(access);
  const form = h('form', 'card'); form.append(h('h3', '', '표시하지 않을 사이트'));
  const sites = field(form, '사이트 주소를 한 줄에 하나씩 입력하세요', { multiline: true, value: state.settings.hiddenSites.join('\n'), rows: 3, placeholder: 'example.com' });
  const save = button('저장', null, 'secondary'); save.type = 'submit'; const actions = h('div', 'actions'); actions.append(save); form.append(actions);
  form.addEventListener('submit', event => { event.preventDefault(); task(async () => { await request('UPDATE_SETTINGS', { patch: { hiddenSites: sites.value.split('\n').map(value => value.trim()).filter(Boolean) } }); form.dataset.dirty = 'false'; notice('표시 설정을 저장했어요.'); }, save); }); pane.append(form);
  const connection = card('공유 서버'); connection.append(h('p', 'muted', state.settings.serverUrl));
  for (const [name, url] of [['YouTube Music', 'https://music.youtube.com/'], ['Spotify', 'https://open.spotify.com/'], ['Apple Music', 'https://music.apple.com/']]) connection.append(button(`${name} 열기`, () => chrome.tabs.create({ url }), 'text'));
  if (!state.self) connectForm(pane);
  else {
    if (state.settings.serverUrl !== DEFAULT_SETTINGS.serverUrl) connection.append(button('공용 서버로 연결', () => { pane.replaceChildren(); connectForm(pane, DEFAULT_SETTINGS.serverUrl); }, 'secondary', false));
    connection.append(button('다른 서버에 연결', () => { pane.replaceChildren(); connectForm(pane); }, 'text', false));
  }
  pane.append(connection);
}
async function renderPane() {
  const revision = ++renderRevision;
  profileView = null;
  const pane = document.querySelector('#pane'); pane.replaceChildren();
  try {
    if (tab === 'profile') await profilePane(pane, revision);
    else if (tab === 'recommend') recommendPane(pane);
    else if (tab === 'settings') settingsPane(pane);
    else roomPane(pane);
  } catch (error) { if (revision === renderRevision) pane.append(h('p', 'empty', error.message)); }
}
setup();
refresh().catch(error => notice(error.message, true));
chrome.runtime.onMessage.addListener(message => { if (message.type === 'APP_STATE_CHANGED') refresh().catch(() => {}); });
setInterval(() => {
  if (tab !== 'profile') return;
  if (profileView?.form.isConnected && profileView.context === profileContext(target || state.self?.id)) {
    profileView.update(); profileView.reloadHistory();
  } else if (!document.querySelector('form[data-dirty="true"]')) renderPane();
}, 30_000);
