(() => {
  if (globalThis.SharflowerOverlay) return;
  const icons = {
    previous: '<path d="M5 5v14M19 5 8 12l11 7Z"/>',
    next: '<path d="M19 5v14M5 5l11 7-11 7Z"/>',
    play: '<path d="m8 5 11 7-11 7Z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    music: '<path d="M9 18V5l11-2v13M9 8l11-2"/><ellipse cx="5.5" cy="18" rx="3.5" ry="3"/><ellipse cx="16.5" cy="16" rx="3.5" ry="3"/>'
  };
  const platformOf = item => {
    try { return ({ 'music.youtube.com': 'youtube-music', 'open.spotify.com': 'spotify', 'music.apple.com': 'apple-music' })[new URL(item?.sourceUrl).hostname] || null; } catch { return null; }
  };
  const platformName = platform => ({ 'youtube-music': 'YouTube Music', spotify: 'Spotify', 'apple-music': 'Apple Music' })[platform] || '지원하지 않는 플랫폼';
  const openLabel = platform => platform === 'youtube-music' ? '유튜브 뮤직에서 열기' : `${platformName(platform)}에서 열기`;
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.music}</svg>`;
  const css = `
    :host{all:initial!important;position:fixed!important;--sf-player-clearance:0px;inset:auto 24px calc(24px + var(--sf-player-clearance)) auto!important;z-index:2147483600!important;pointer-events:none!important;color-scheme:light dark;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","Apple SD Gothic Neo",sans-serif!important;font-size:13px!important;line-height:1.4!important;max-width:calc(100vw - 48px)!important}
    :host([data-site="youtube-music"]){--sf-player-clearance:80px}
    *,*::before,*::after{box-sizing:border-box}button,a{font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}button{border:0;cursor:pointer}a{text-decoration:none}button,a{pointer-events:auto}button:focus-visible,a:focus-visible{outline:2px solid #9a7900;outline-offset:4px}button:disabled{cursor:default;opacity:.35}.stack{display:flex;flex-direction:column;align-items:flex-end;gap:12px;pointer-events:none}.row{display:grid;grid-template-columns:64px minmax(32px,auto) 44px;align-items:center;column-gap:10px;min-height:56px;max-width:min(380px,calc(100vw - 48px));transform-origin:bottom right;pointer-events:none}.covers{position:relative;width:64px;height:56px;display:flex;align-items:center;justify-content:flex-end;pointer-events:none}.cover{position:relative;display:grid;place-items:center;width:44px;height:44px;border-radius:11px;overflow:hidden;background:linear-gradient(135deg,var(--art-a,#527a75),var(--art-b,#b8cab4));box-shadow:0 3px 10px #44351919;isolation:isolate}.cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cover img[hidden]{display:none}.art{position:absolute;inset:0;overflow:hidden}.art:before{content:"";position:absolute;width:38px;height:66px;left:8px;top:-4px;border:1px solid #ffffff50;border-radius:50%;transform:rotate(30deg)}.art:after{content:"";position:absolute;width:23px;height:23px;background:#ffffff25;filter:blur(4px);border-radius:50%;left:3px;bottom:0}.cover svg{width:18px;height:18px;color:#fff8;position:relative}.main-cover{z-index:2;transition:filter .2s,transform .25s}.recommended{position:absolute;left:0;top:0;z-index:1;width:44px;height:44px;transform:translate(-1px,-1px) rotate(-21deg) scale(.9);opacity:.42;transition:opacity .2s,transform .35s cubic-bezier(.2,.9,.25,1.3);box-shadow:0 2px 8px #59431520}.recommended:hover,.recommended:focus-visible{opacity:.9;transform:translate(-6px,-4px) rotate(-13deg) scale(.98)}.recommended[hidden]{display:none}.bubble{position:relative;display:block;max-width:220px;min-width:36px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:10px 15px;border:0;border-radius:22px;background:linear-gradient(135deg,#fffef5ba,#fff8de66);color:#332d1e;box-shadow:0 3px 14px #4234140b;backdrop-filter:blur(20px) saturate(1.35);-webkit-backdrop-filter:blur(20px) saturate(1.35);font-size:13px;letter-spacing:-.15px;transition:transform .25s,background .2s}.bubble:hover{background:#ffffffb8;transform:translateY(-1px)}.bubble[hidden]{display:none}.avatar{display:grid;place-items:center;width:44px;height:44px;padding:4px;background:none;border-radius:50%;color:#756328;transition:transform .25s}.avatar:hover{transform:scale(1.06)}.avatar-content{position:relative;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;overflow:hidden;background:linear-gradient(145deg,#fff9df,#ffeb9e);border:0;box-shadow:0 2px 8px #503c1414;font-size:12px;font-weight:650}.avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.avatar img[hidden]{display:none}.idle .main-cover,.idle .bubble{filter:grayscale(1)}.idle .bubble{color:#706d65}.offline .avatar-content,.offline .recommended{filter:grayscale(1)}.private .covers{visibility:hidden}.private .bubble{font-size:12px;color:#787160}.own .controls{grid-column:2;display:flex;align-items:center;justify-content:center;gap:1px;margin-top:0px;height:44px}.control{display:grid;place-items:center;width:44px;height:44px;background:none;border-radius:50%;color:#6f6448;transition:transform .22s,background .2s}.control svg{width:19px;height:19px}.control:hover:enabled{background:#ffe44770;transform:scale(1.07)}.control:active:enabled{transform:scale(.94)}.control[aria-busy="true"]{opacity:.4}.more{background:#fff6d2a8;border:1px solid #ffffffa8;border-radius:20px;backdrop-filter:blur(14px);padding:7px 12px;margin-right:5px;font-size:11px;color:#786535;box-shadow:0 2px 10px #57421508}.notice{position:absolute;bottom:110%;right:0;width:max-content;max-width:280px;padding:9px 13px;border:1px solid #ffffffb3;border-radius:13px;background:#fffae3e8;backdrop-filter:blur(12px);color:#62501f;font-size:12px;pointer-events:auto}.notice[hidden]{display:none}.row:active .main-cover{transition:transform .16s}.stack[hidden]{display:none!important}
    @media(prefers-color-scheme:dark){:host:not([data-theme="light"]) .bubble{background:linear-gradient(135deg,#353022b0,#30291f80);color:#faf5df;box-shadow:0 4px 16px #00000015}:host:not([data-theme="light"]) .control{color:#ffe447}:host:not([data-theme="light"]) .more{background:#3b321eab;color:#fff0b5;border-color:#ffffff20}:host:not([data-theme="light"]) .idle .bubble{color:#cec7b3}}
    :host([data-theme="dark"]) .bubble{background:#352d20b0;color:#faf5df}:host([data-theme="dark"]) .control{color:#ffe447}
    @media(max-width:480px){:host{inset:auto 12px calc(12px + var(--sf-player-clearance)) auto!important;max-width:calc(100vw - 24px)!important}.row{grid-template-columns:58px minmax(32px,auto) 44px;column-gap:6px;max-width:calc(100vw - 24px)}.covers{width:58px}.bubble{max-width:calc(100vw - 150px);padding:9px 12px}}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}.recommended:hover,.recommended:focus-visible{transform:translate(-1px,-1px) rotate(-21deg) scale(.9)}}
    .song-menu{position:fixed;width:260px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;padding:12px;border:1px solid #e9dfbdd9;border-radius:16px;background:#fffdf4f5;color:#332d1e;box-shadow:0 8px 30px #3a2f1826;backdrop-filter:blur(18px);pointer-events:auto;z-index:10}.song-menu-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}.song-menu strong{flex:1;min-width:0;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.song-menu button{display:block;width:100%;padding:11px 10px;border-radius:9px;text-align:left;background:transparent;font-size:12px}.song-menu button:hover:enabled{background:#ffe44750}.song-menu .queue-next{background:#ffe447;color:#302a1d;font-weight:600}.song-menu .queue-next:hover:enabled{background:#f2d432}.song-menu .menu-close{flex:0 0 32px;width:32px;height:32px;padding:0;text-align:center;font-size:20px}.song-menu p{margin:8px 2px 0;font-size:11px;line-height:1.5;color:#80745b}
    @supports not (backdrop-filter:blur(1px)){.bubble{background:#fffae9ed}}
  `;
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function art(node, item) {
    const palettes = [['#294c4c','#9bad8d'], ['#c77c5c','#efc99d'], ['#424f7c','#a6bbc6'], ['#a48b6e','#dad5bc']];
    const n = [...(item?.title || '')].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palettes.length;
    node.style.setProperty('--art-a', palettes[n][0]); node.style.setProperty('--art-b', palettes[n][1]);
    const img = node.querySelector('img');
    const url = item?.coverUrl || '';
    if (img.dataset.src !== url) { img.dataset.src = url; img.hidden = !url; if (url) img.src = url; else img.removeAttribute('src'); }
  }
  class SharflowerOverlay {
    constructor({ onAction = () => {} } = {}) {
      this.onAction = onAction; this.rows = new Map(); this.state = {};
      this.host = element('div'); this.host.id = 'sharflower-root';
      if (location.hostname === 'music.youtube.com') this.host.dataset.site = 'youtube-music';
      this.root = this.host.attachShadow({ mode: 'open' });
      const style = element('style'); style.textContent = css;
      this.stack = element('div', 'stack'); this.stack.setAttribute('aria-label', '방 친구들의 음악');
      this.notice = element('div', 'notice'); this.notice.hidden = true; this.notice.setAttribute('role', 'status');
      this.root.append(style, this.stack, this.notice);
      document.documentElement.append(this.host);
      this.resize = () => { this.closeSongMenu(false); this.setState(this.state); };
      window.addEventListener('resize', this.resize);
      this.dismissMenu = event => {
        if (this.songMenu && !event.composedPath().includes(this.songMenu) && !event.composedPath().includes(this.menuContext?.anchor)) this.closeSongMenu(false);
      };
      this.menuKeydown = event => {
        if (event.key === 'Escape' && this.songMenu) { event.preventDefault(); this.closeSongMenu(); }
      };
      document.addEventListener('pointerdown', this.dismissMenu);
      document.addEventListener('keydown', this.menuKeydown);
    }
    async action(type, payload = {}) {
      try { return await this.onAction(type, payload); }
      catch (error) { this.toast(error.message || '잠시 후 다시 시도해 주세요.'); }
    }
    toast(message) {
      this.notice.textContent = message; this.notice.hidden = false;
      clearTimeout(this.noticeTimer); this.noticeTimer = setTimeout(() => { this.notice.hidden = true; }, 3500);
    }
    closeSongMenu(restoreFocus = true) {
      const anchor = this.menuContext?.anchor;
      this.songMenu?.remove(); this.songMenu = null; this.menuContext = null;
      anchor?.setAttribute('aria-expanded', 'false');
      if (restoreFocus && anchor?.isConnected) anchor.focus({ preventScroll: true });
    }
    canQueue(item) {
      const platform = this.state.controls?.platform || platformOf(this.state.self?.playback?.track);
      return Boolean(this.state.controls?.connected && this.state.controls?.queue !== false && platform && platform === platformOf(item));
    }
    queueReason(item) {
      if (!this.state.controls?.connected) return '음악 웹 플레이어에서 음악을 먼저 재생해 주세요.';
      const platform = this.state.controls?.platform || platformOf(this.state.self?.playback?.track);
      if (platform !== platformOf(item)) return `같은 플랫폼에서만 다음 곡으로 추가할 수 있어요. 현재 내 플랫폼: ${platformName(platform)}`;
      if (this.state.controls?.queue === false) return '현재 웹 플레이어의 대기열 기능에 연결할 수 없어요.';
      if (platform === 'spotify') return 'Spotify에 이미 추가한 곡이 있으면 기존 대기열 순서를 따라요.';
      return '';
    }
    showSongMenu(userId, anchor, recommendation = false) {
      if (this.menuContext?.anchor === anchor) { this.closeSongMenu(); return; }
      this.closeSongMenu(false);
      const user = userId === this.state.self?.id ? this.state.self : this.state.members?.find(member => member.id === userId);
      const track = recommendation ? user?.recommendation?.item : user?.playback?.track;
      if (!track) return;
      const menu = element('div', 'song-menu'); menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', '곡 선택');
      this.songMenu = menu; this.menuContext = { userId, anchor, recommendation, url: track.sourceUrl, item: track };
      anchor.setAttribute('aria-expanded', 'true');
      const header = element('div', 'song-menu-head');
      const close = element('button', 'menu-close', '×'); close.type = 'button'; close.setAttribute('aria-label', '곡 메뉴 닫기');
      close.addEventListener('click', () => this.closeSongMenu()); header.append(element('strong', '', track.title), close);
      const add = element('button', 'queue-next', track.type === 'album' ? '앨범을 다음 순서로 추가' : '내 다음 곡으로 추가'); add.type = 'button';
      add.disabled = this.queuePending || !this.canQueue(track);
      add.addEventListener('click', async () => {
        if (this.queuePending) return;
        this.queuePending = true; add.disabled = true; add.setAttribute('aria-busy', 'true');
        try {
          await this.onAction('queue-next', { url: track.sourceUrl, itemType: track.type, title: track.title, artist: track.artist });
          if (this.songMenu === menu) this.closeSongMenu();
          this.toast('내 다음 곡으로 추가했어요.');
        } catch (error) { this.toast(error.message || '다음 곡으로 추가하지 못했어요.'); }
        finally {
          this.queuePending = false; add.removeAttribute('aria-busy');
          add.disabled = !this.canQueue(track);
          const current = this.songMenu?.querySelector('.queue-next');
          if (current) current.disabled = !this.canQueue(this.menuContext.item);
        }
      });
      const open = element('button', '', openLabel(platformOf(track))); open.type = 'button';
      open.addEventListener('click', () => { this.closeSongMenu(); this.action('music', { url: track.sourceUrl }); });
      const reason = element('p', 'queue-reason', this.queueReason(track)); reason.hidden = !reason.textContent;
      menu.append(header, element('p', 'song-platform', `플랫폼: ${platformName(platformOf(track))} · ${track.type === 'album' ? '앨범' : '곡'}`), add, open, reason);
      this.root.append(menu);
      const rect = anchor.getBoundingClientRect(); const bounds = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(12, Math.min(innerWidth - bounds.width - 12, rect.right - bounds.width))}px`;
      menu.style.top = `${Math.max(12, Math.min(innerHeight - bounds.height - 12, rect.top - bounds.height - 8))}px`;
      (add.disabled ? open : add).focus({ preventScroll: true });
    }
    makeRow(id) {
      const row = element('div', 'row'); row.dataset.userId = id;
      const covers = element('div', 'covers');
      const cover = className => {
        const node = element('a', `cover ${className}`); node.target = '_blank'; node.rel = 'noopener noreferrer';
        const pattern = element('span', 'art'); pattern.innerHTML = icon('music');
        const image = element('img'); image.alt = ''; image.referrerPolicy = 'no-referrer'; image.hidden = true;
        image.addEventListener('error', () => { image.hidden = true; }); node.append(pattern, image); return node;
      };
      const rec = cover('recommended'); rec.hidden = true;
      const main = cover('main-cover'); covers.append(rec, main);
      const bubble = element('a', 'bubble'); bubble.target = '_blank'; bubble.rel = 'noopener noreferrer';
      const avatar = element('button', 'avatar'); avatar.type = 'button';
      const face = element('span', 'avatar-content'); const initial = element('span'); const photo = element('img'); photo.alt = ''; photo.referrerPolicy = 'no-referrer'; photo.hidden = true;
      photo.addEventListener('error', () => { photo.hidden = true; }); face.append(initial, photo); avatar.append(face);
      const controls = element('div', 'controls'); controls.hidden = true;
      for (const [action, label] of [['previous', '이전 곡'], ['play', '재생'], ['next', '다음 곡']]) {
        const button = element('button', 'control'); button.type = 'button'; button.dataset.action = action;
        button.innerHTML = icon(action); button.setAttribute('aria-label', label); button.title = label;
        button.addEventListener('click', async () => {
          if (this.commandPending) return;
          this.commandPending = true; button.setAttribute('aria-busy', 'true'); this.setState(this.state);
          try { await this.action('control', { action: button.dataset.action }); }
          finally { this.commandPending = false; button.removeAttribute('aria-busy'); this.setState(this.state); }
        });
        controls.append(button);
      }
      for (const anchor of [main, bubble, rec]) anchor.addEventListener('click', event => {
        event.preventDefault();
        if (!anchor.hasAttribute('href')) return;
        if (anchor === rec) this.showSongMenu(id, anchor, true);
        else if (id === this.state.self?.id) { this.closeSongMenu(false); this.action('focus-source'); }
        else this.showSongMenu(id, anchor);
      });
      avatar.addEventListener('click', () => this.action('profile', { userId: id }));
      row.append(covers, bubble, avatar, controls);
      const parts = { row, covers, main, rec, bubble, avatar, initial, photo, controls };
      this.rows.set(id, parts); return parts;
    }
    updateRow(user, own) {
      const p = this.rows.get(user.id) || this.makeRow(user.id);
      const playback = user.playback || {}; const track = playback.track;
      const playing = playback.state === 'playing' && (own || (this.state.connected && user.online));
      const isPrivate = !track;
      for (const anchor of [p.main, p.bubble]) {
        if (!own && track) { anchor.setAttribute('aria-haspopup', 'dialog'); anchor.setAttribute('aria-expanded', String(this.menuContext?.anchor === anchor)); }
        else { anchor.removeAttribute('aria-haspopup'); anchor.removeAttribute('aria-expanded'); }
      }
      p.row.className = `row${own ? ' own' : ''}${playing ? '' : ' idle'}${user.online ? '' : ' offline'}${isPrivate ? ' private' : ''}`;
      p.avatar.title = `${user.displayName}${own ? ' (나)' : ''} · 프로필 보기`;
      p.avatar.setAttribute('aria-label', p.avatar.title);
      p.initial.textContent = [...user.displayName].slice(0, 2).join('');
      if (p.photo.dataset.src !== user.avatarUrl) {
        p.photo.dataset.src = user.avatarUrl || ''; p.photo.hidden = !user.avatarUrl;
        if (user.avatarUrl) p.photo.src = user.avatarUrl; else p.photo.removeAttribute('src');
      }
      if (track) {
        const changed = p.main.dataset.track && p.main.dataset.track !== track.sourceUrl;
        p.main.dataset.track = track.sourceUrl;
        const description = `${track.title}${track.artist ? ` · ${track.artist}` : ''} · ${playing ? '지금 듣는 중' : user.online ? '마지막으로 들은 곡' : '오프라인'}${own ? ` · 연결된 ${platformName(platformOf(track))} 탭으로 이동` : ''}`;
        p.main.href = track.sourceUrl; p.main.title = description; p.main.setAttribute('aria-label', description);
        p.bubble.href = track.sourceUrl; p.bubble.textContent = track.title; p.bubble.title = description; p.bubble.setAttribute('aria-label', description);
        art(p.main, track);
        if (changed && !matchMedia('(prefers-reduced-motion: reduce)').matches) p.main.animate([{ opacity: .5, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 240 });
      } else {
        p.main.removeAttribute('href'); p.bubble.removeAttribute('href');
        p.bubble.textContent = user.sharePlayback === false && !own ? '재생 정보 비공개' : '아직 들은 곡이 없어요';
        p.bubble.title = p.bubble.textContent;
      }
      const recommended = user.recommendation?.item;
      p.rec.hidden = !recommended;
      // A recommendation is independent of playback and stays available even when sharing is private.
      p.covers.style.visibility = !track && !recommended ? 'hidden' : 'visible';
      p.main.style.visibility = track ? 'visible' : 'hidden';
      if (recommended) {
        const changed = p.rec.dataset.item !== user.recommendation.id;
        p.rec.dataset.item = user.recommendation.id;
        p.rec.href = recommended.sourceUrl;
        p.rec.title = `${user.displayName}의 추천 ${recommended.type === 'album' ? '앨범' : '곡'} · ${recommended.title}`;
        p.rec.setAttribute('aria-label', p.rec.title); p.rec.setAttribute('aria-haspopup', 'dialog'); p.rec.setAttribute('aria-expanded', String(this.menuContext?.anchor === p.rec)); art(p.rec, recommended);
        if (changed && !matchMedia('(prefers-reduced-motion: reduce)').matches) p.rec.animate([{ opacity: 0, scale: '.8' }, { opacity: .56, scale: '1.04' }, { opacity: .42, scale: '1' }], { duration: 380, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
      } else p.rec.removeAttribute('href');
      p.controls.hidden = !own;
      if (own) {
        const capabilities = this.state.controls || {};
        const buttons = p.controls.querySelectorAll('button');
        for (const button of buttons) {
          if (['play', 'pause'].includes(button.dataset.action)) {
            const action = playing ? 'pause' : 'play'; button.dataset.action = action;
            button.innerHTML = icon(action); button.title = playing ? '일시정지' : '재생'; button.setAttribute('aria-label', button.title);
            button.disabled = this.commandPending || !capabilities.connected || !capabilities.play;
          } else button.disabled = this.commandPending || !capabilities.connected || !capabilities[button.dataset.action];
          if (this.commandPending) button.title = '재생 명령을 확인하고 있어요';
          else if (button.disabled) button.title = '음악 웹 플레이어 연결 필요 또는 사용할 수 없는 기능';
        }
      }
      return p.row;
    }
    setState(state) {
      this.state = state || {}; const settings = state.settings || {};
      this.host.dataset.theme = settings.theme || 'auto';
      const active = state.active !== false && settings.overlayEnabled !== false && !document.fullscreenElement;
      this.stack.hidden = !active;
      if (!active) { this.closeSongMenu(false); return; }
      const before = new Map([...this.rows].map(([id, p]) => [id, p.row.getBoundingClientRect()]));
      const own = state.self?.playback?.track ? state.self : null;
      const candidates = (state.members || []).filter(u => u.id !== state.self?.id &&
        (!settings.hideOfflineUsers || (state.connected && u.online)))
        .sort((a, b) => (a.joinedAt - b.joinedAt) || a.id.localeCompare(b.id));
      const limit = Math.max(0, Math.min(5, Math.floor((innerHeight * .4 - (own ? 112 : 0) - 36) / 68)));
      const members = candidates.slice(0, limit).reverse();
      const keep = new Set(members.map(u => u.id)); if (own) keep.add(own.id);
      if (this.menuContext) {
        const user = this.menuContext.userId === state.self?.id ? state.self : members.find(member => member.id === this.menuContext.userId);
        const item = this.menuContext.recommendation ? user?.recommendation?.item : user?.playback?.track;
        if (!item || item.sourceUrl !== this.menuContext.url) this.closeSongMenu(false);
        else {
          this.songMenu.querySelector('.queue-next').disabled = this.queuePending || !this.canQueue(item);
          const reason = this.songMenu.querySelector('.queue-reason');
          reason.textContent = this.queueReason(item); reason.hidden = !reason.textContent;
        }
      }
      for (const [id, p] of this.rows) if (!keep.has(id)) { p.row.remove(); this.rows.delete(id); }
      if (candidates.length > members.length) {
        if (!this.more) { this.more = element('button', 'more'); this.more.type = 'button'; this.more.addEventListener('click', () => this.action('settings', { tab: 'room' })); }
        this.more.textContent = `+${candidates.length - members.length}`; this.more.title = '방 참여자 모두 보기';
      } else this.more?.remove();
      const ordered = members.map(user => this.updateRow(user, false));
      if (own) ordered.push(this.updateRow(own, true));
      if (candidates.length > members.length) ordered.unshift(this.more);
      ordered.forEach((node, index) => {
        if (this.stack.children[index] !== node) this.stack.insertBefore(node, this.stack.children[index] || null);
      });
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        for (const [id, p] of this.rows) {
          const previous = before.get(id); const next = p.row.getBoundingClientRect();
          p.row.getAnimations().forEach(animation => animation.cancel());
          if (!previous || !previous.height) p.row.animate([{ opacity: 0, transform: 'translateY(12px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
          else if (previous.y !== next.y || previous.x !== next.x) p.row.animate([{ transform: `translate(${previous.x - next.x}px,${previous.y - next.y}px)` }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
        }
      }
    }
    destroy() {
      window.removeEventListener('resize', this.resize); document.removeEventListener('pointerdown', this.dismissMenu);
      document.removeEventListener('keydown', this.menuKeydown); clearTimeout(this.noticeTimer); this.host.remove();
    }
  }
  globalThis.SharflowerOverlay = SharflowerOverlay;
  if (globalThis.chrome?.runtime?.id) {
    const request = async (type, payload = {}) => {
      const response = await chrome.runtime.sendMessage({ type, ...payload });
      if (!response?.ok) throw new Error(response?.error || '익스텐션에 다시 연결해 주세요.');
      return response.data;
    };
    const overlay = new SharflowerOverlay({ onAction: async (type, payload) => {
      if (type === 'music') return request('OPEN_MUSIC', payload);
      if (type === 'focus-source') return request('FOCUS_MUSIC_SOURCE');
      if (type === 'queue-next') return request('QUEUE_NEXT', payload);
      if (type === 'profile') return request('OPEN_SETTINGS', { profile: payload.userId });
      if (type === 'settings') return request('OPEN_SETTINGS', payload);
      if (type === 'control') return request('CONTROL', payload);
    } });
    chrome.runtime.onMessage.addListener(message => { if (message.type === 'OVERLAY_STATE') overlay.setState(message.data); });
    const refresh = () => request('GET_OVERLAY').then(state => overlay.setState(state)).catch(() => { overlay.stack.hidden = true; });
    document.addEventListener('visibilitychange', refresh); document.addEventListener('fullscreenchange', refresh);
    refresh();
  }
})();
