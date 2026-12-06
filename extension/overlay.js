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
  const reactions = [['heart', '❤️', '하트'], ['exclamation', '❗', '느낌표'], ['firework', '🎉', '폭죽'], ['victory', '✌️', '브이'], ['laugh', '😄', '웃음']];
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.music}</svg>`;
  const css = `
    :host{all:initial!important;position:fixed!important;--sf-player-clearance:0px;inset:auto 24px calc(24px + var(--sf-player-clearance)) auto!important;z-index:2147483600!important;pointer-events:none!important;color-scheme:light dark;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","Apple SD Gothic Neo",sans-serif!important;font-size:13px!important;line-height:1.4!important;max-width:calc(100vw - 48px)!important}
    :host([data-site="youtube-music"]){--sf-player-clearance:80px}
    :host([data-site="spotify"]){--sf-player-clearance:96px}
    :host([data-surface="floating"]){--sf-player-clearance:0px;inset:auto 12px 12px auto!important;max-width:calc(100vw - 24px)!important}
    *,*::before,*::after{box-sizing:border-box}button,a{font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}button{border:0;cursor:pointer}a{text-decoration:none}button,a{pointer-events:auto}button:focus-visible,a:focus-visible{outline:2px solid #9a7900;outline-offset:4px}button:disabled{cursor:default;opacity:.35}.stack{display:flex;flex-direction:column;align-items:flex-end;gap:12px;pointer-events:none}.row{display:grid;grid-template-columns:64px minmax(32px,auto) 44px;align-items:center;column-gap:10px;min-height:56px;max-width:min(380px,calc(100vw - 48px));transform-origin:bottom right;pointer-events:none}.covers{position:relative;width:64px;height:56px;display:flex;align-items:center;justify-content:flex-end;pointer-events:none}.cover{position:relative;display:grid;place-items:center;width:44px;height:44px;border-radius:11px;overflow:hidden;background:linear-gradient(135deg,var(--art-a,#527a75),var(--art-b,#b8cab4));box-shadow:0 3px 10px #44351919;isolation:isolate}.cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cover img[hidden]{display:none}.art{position:absolute;inset:0;overflow:hidden}.art:before{content:"";position:absolute;width:38px;height:66px;left:8px;top:-4px;border:1px solid #ffffff50;border-radius:50%;transform:rotate(30deg)}.art:after{content:"";position:absolute;width:23px;height:23px;background:#ffffff25;filter:blur(4px);border-radius:50%;left:3px;bottom:0}.cover svg{width:18px;height:18px;color:#fff8;position:relative}.main-cover{z-index:2;transition:filter .2s,transform .25s}.recommended{position:absolute;left:0;top:0;z-index:1;width:44px;height:44px;transform:translate(-1px,-1px) rotate(-21deg) scale(.9);opacity:.42;transition:opacity .2s,transform .35s cubic-bezier(.2,.9,.25,1.3);box-shadow:0 2px 8px #59431520}.recommended:hover,.recommended:focus-visible{opacity:.9;transform:translate(-6px,-4px) rotate(-13deg) scale(.98)}.recommended[hidden]{display:none}.bubble{position:relative;display:block;max-width:220px;min-width:36px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:10px 15px;border:0;border-radius:22px;font-size:13px;letter-spacing:-.15px;transition:transform .25s,background .2s}.bubble:hover{background:var(--sf-surface-hover,#ffffffb8);transform:translateY(-1px)}.bubble[hidden]{display:none}.avatar{display:grid;place-items:center;width:44px;height:44px;padding:4px;background:none;border-radius:50%;color:#756328;transition:transform .25s}.avatar:hover{transform:scale(1.06)}.avatar-content{position:relative;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;overflow:hidden;background:linear-gradient(145deg,#fff9df,#ffeb9e);border:0;box-shadow:0 2px 8px #503c1414;font-size:12px;font-weight:650}.avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.avatar img[hidden]{display:none}.idle .main-cover,.idle .bubble{filter:grayscale(1)}.idle .bubble{color:#706d65}.offline .avatar-content,.offline .recommended{filter:grayscale(1)}.private .covers{visibility:hidden}.private .bubble{font-size:12px;color:#787160}.own .controls{grid-column:2;justify-self:center;display:flex;align-items:center;justify-content:center;gap:0;width:max-content;height:50px;margin-top:6px;padding:3px;border:0;border-radius:999px;pointer-events:auto}
    .bubble,.own .controls{background:var(--sf-surface-background,linear-gradient(135deg,#fffef5ba,#fff8de66));color:var(--sf-surface-ink,#332d1e);box-shadow:var(--sf-surface-shadow,0 3px 14px #4234140b);backdrop-filter:blur(20px) saturate(1.35);-webkit-backdrop-filter:blur(20px) saturate(1.35)}
    .control{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;transition:transform .2s,background .2s}
    .control svg{width:20px;height:20px;stroke-width:2.1}
    .control:hover:enabled,.control:focus-visible{background:var(--sf-control-hover,#ffffff70)}
    .control:active:enabled{transform:translateY(0) scale(.94)}.control:focus-visible{outline:2px solid var(--sf-control-focus,#997400);outline-offset:3px}.control:disabled{opacity:.56}.control[aria-busy="true"]{opacity:.7}.more{background:#fff6d2a8;border:1px solid #ffffffa8;border-radius:20px;backdrop-filter:blur(14px);padding:7px 12px;margin-right:5px;font-size:11px;color:#786535;box-shadow:0 2px 10px #57421508}.notice{position:absolute;bottom:110%;right:0;width:max-content;max-width:280px;padding:9px 13px;border:1px solid #ffffffb3;border-radius:13px;background:#fffae3e8;backdrop-filter:blur(12px);color:#62501f;font-size:12px;pointer-events:auto}.notice[hidden]{display:none}.row:active .main-cover{transition:transform .16s}.stack[hidden]{display:none!important}
    @media(prefers-color-scheme:dark){:host:not([data-theme="light"]){--sf-surface-background:linear-gradient(135deg,#353022b0,#30291f80);--sf-surface-ink:#faf5df;--sf-surface-shadow:0 4px 16px #00000015;--sf-surface-hover:var(--sf-surface-background);--sf-surface-fallback:#352d20ed;--sf-control-hover:#ffffff24;--sf-control-focus:#ffe447;}:host:not([data-theme="light"]) .more{background:#3b321eab;color:#fff0b5;border-color:#ffffff20}:host:not([data-theme="light"]) .idle .bubble{color:#cec7b3}}
    :host([data-theme="dark"]){--sf-surface-background:#352d20b0;--sf-surface-ink:#faf5df;--sf-surface-shadow:0 4px 16px #00000015;--sf-surface-hover:var(--sf-surface-background);--sf-surface-fallback:#352d20ed;--sf-control-hover:#ffffff24;--sf-control-focus:#ffe447;}
    @media(max-width:480px){:host{inset:auto 12px calc(12px + var(--sf-player-clearance)) auto!important;max-width:calc(100vw - 24px)!important}.row{grid-template-columns:58px minmax(32px,auto) 44px;column-gap:6px;max-width:calc(100vw - 24px)}.covers{width:58px}.bubble{max-width:calc(100vw - 150px);padding:9px 12px}}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}.recommended:hover,.recommended:focus-visible{transform:translate(-1px,-1px) rotate(-21deg) scale(.9)}}
    .song-menu{position:fixed;width:260px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;padding:12px;border:1px solid #e9dfbdd9;border-radius:16px;background:#fffdf4f5;color:#332d1e;box-shadow:0 8px 30px #3a2f1826;backdrop-filter:blur(18px);pointer-events:auto;z-index:10}.song-menu-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}.song-menu strong{flex:1;min-width:0;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.song-menu button{display:block;width:100%;padding:11px 10px;border-radius:9px;text-align:left;background:transparent;font-size:12px}.song-menu button:hover:enabled{background:#ffe44750}.song-menu .queue-next{background:#ffe447;color:#302a1d;font-weight:600}.song-menu .queue-next:hover:enabled{background:#f2d432}.song-menu .menu-close{flex:0 0 32px;width:32px;height:32px;padding:0;text-align:center;font-size:20px}.song-menu p{margin:8px 2px 0;font-size:11px;line-height:1.5;color:#80745b}
    .reaction-menu{width:274px}.reaction-menu .emoji-options{display:flex;gap:4px;margin-top:10px}.reaction-menu .emoji-choice{display:grid;place-items:center;flex:1;width:44px;height:46px;padding:0;text-align:center;font-size:27px;border-radius:14px;background:#ffe44735;transition:transform .18s cubic-bezier(.2,.9,.3,1.4),background .18s}.reaction-menu .emoji-choice:hover:enabled{transform:translateY(-3px) scale(1.1);background:#ffe44780}.reaction-menu .emoji-choice:active:enabled{transform:scale(.84)}.reaction-menu .reaction-song{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}.reaction-menu .profile-link{margin-top:8px;color:#74612e;text-align:center}.reaction-layer{position:fixed;inset:0;pointer-events:none!important;overflow:hidden;z-index:11}.reaction-particle{position:absolute;display:block;line-height:1;font-size:30px;pointer-events:none!important;will-change:transform,opacity;filter:drop-shadow(0 2px 3px #5e431b18)}
    .room-switcher{grid-column:2;justify-self:center;display:flex;align-items:center;justify-content:center;height:24px;margin-top:-5px;pointer-events:auto}.room-switcher[hidden]{display:none}.room-dot{display:grid;place-items:center;width:22px;height:24px;padding:0;background:none;border-radius:10px}.room-dot span{display:block;width:4px;height:4px;border-radius:50%;background:#a19679;transition:transform .24s cubic-bezier(.2,.9,.3,1.4),background .2s,box-shadow .2s}.room-dot:hover:enabled span{transform:scale(1.45);background:#b79a19}.room-dot[aria-pressed="true"] span{background:#d0ad00;box-shadow:0 0 0 2px #ffe44770;transform:scale(1.25)}.room-dot.pending span{background:#ffe447;transform:scale(1.7)}
    @supports not (backdrop-filter:blur(1px)){.bubble,.own .controls{background:var(--sf-surface-fallback,#fffae9ed)}}
  `;
  function element(tag, className, text, targetDocument = document) {
    const node = targetDocument.createElement(tag);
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
    constructor({ onAction = () => {}, surfaceWindow = window, floating = false } = {}) {
      this.view = surfaceWindow; this.doc = surfaceWindow.document;
      this.el = (tag, className, text) => element(tag, className, text, this.doc);
      this.onAction = onAction; this.rows = new Map(); this.state = {};
      this.host = this.el('div'); this.host.id = 'sharflower-root';
      if (floating) this.host.dataset.surface = 'floating';
      if (this.view.location.hostname === 'music.youtube.com') this.host.dataset.site = 'youtube-music';
      else if (this.view.location.hostname === 'open.spotify.com') this.host.dataset.site = 'spotify';
      this.root = this.host.attachShadow({ mode: 'open' });
      const style = this.el('style'); style.textContent = css;
      this.stack = this.el('div', 'stack'); this.stack.setAttribute('aria-label', '방 친구들의 음악');
      this.notice = this.el('div', 'notice'); this.notice.hidden = true; this.notice.setAttribute('role', 'status');
      this.reactionLayer = this.el('div', 'reaction-layer'); this.reactionLayer.setAttribute('aria-hidden', 'true');
      this.reactionQueue = []; this.reactionSeen = new Set();
      this.root.append(style, this.stack, this.reactionLayer, this.notice);
      this.doc.documentElement.append(this.host);
      this.resize = () => { this.closeSongMenu(false); this.setState(this.state); };
      this.view.addEventListener('resize', this.resize);
      this.dismissMenu = event => {
        if (this.songMenu && !event.composedPath().includes(this.songMenu) && !event.composedPath().includes(this.menuContext?.anchor)) this.closeSongMenu(false);
      };
      this.menuKeydown = event => {
        if (event.key === 'Escape' && this.songMenu) { event.preventDefault(); this.closeSongMenu(); }
      };
      this.doc.addEventListener('pointerdown', this.dismissMenu);
      this.doc.addEventListener('keydown', this.menuKeydown);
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
    showReactionMenu(userId, anchor) {
      if (this.menuContext?.anchor === anchor) { this.closeSongMenu(); return; }
      this.closeSongMenu(false);
      const user = this.state.members?.find(member => member.id === userId);
      if (!user) return;
      const track = user.playback?.track;
      const menu = this.el('div', 'song-menu reaction-menu'); menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', '곡에 반응 보내기');
      this.songMenu = menu;
      this.menuContext = { kind: 'reaction', userId, anchor, url: track?.sourceUrl, roomId: this.state.room?.id };
      anchor.setAttribute('aria-expanded', 'true');
      const head = this.el('div', 'song-menu-head');
      const close = this.el('button', 'menu-close', '×'); close.type = 'button'; close.setAttribute('aria-label', '반응 메뉴 닫기'); close.addEventListener('click', () => this.closeSongMenu());
      head.append(this.el('strong', '', user.displayName), close);
      menu.append(head, this.el('p', 'reaction-song', track?.title || '공개된 곡이 없어요.'));
      const options = this.el('div', 'emoji-options');
      for (const [emoji, glyph, label] of reactions) {
        const choice = this.el('button', 'emoji-choice', glyph); choice.type = 'button'; choice.dataset.emoji = emoji;
        choice.title = label; choice.setAttribute('aria-label', `${label} 반응 보내기`);
        choice.disabled = !track || !this.state.connected || !this.state.room;
        choice.addEventListener('click', () => {
          if (!(this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true)) choice.animate([{ transform: 'scale(.8)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 280 });
          // Keep the menu enabled: each click is its own reaction, including during a request.
          this.action('reaction', { roomId: this.state.room?.id, recipientId: userId, sourceUrl: track.sourceUrl, emoji });
        });
        options.append(choice);
      }
      const profile = this.el('button', 'profile-link', '프로필 보기'); profile.type = 'button';
      profile.addEventListener('click', () => { this.closeSongMenu(); this.action('profile', { userId }); });
      menu.append(options, profile); this.root.append(menu);
      const rect = anchor.getBoundingClientRect(), bounds = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(12, Math.min(this.view.innerWidth - bounds.width - 12, rect.right - bounds.width))}px`;
      menu.style.top = `${Math.max(12, Math.min(this.view.innerHeight - bounds.height - 12, rect.top - bounds.height - 8))}px`;
      (options.querySelector('button:enabled') || profile).focus({ preventScroll: true });
      menu.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        const buttons = [...options.querySelectorAll('button:enabled')], index = buttons.indexOf(this.root.activeElement);
        if (index < 0) return;
        event.preventDefault(); buttons[(index + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length].focus();
      });
      if (!(this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true)) menu.animate([{ opacity: 0, transform: 'translateY(8px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.25,1.15)' });
    }
    clearReactions() {
      clearTimeout(this.reactionTimer); this.reactionTimer = null; this.reactionQueue.length = 0;
      for (const particle of this.reactionLayer.children) particle.getAnimations().forEach(animation => animation.cancel());
      this.reactionLayer.replaceChildren();
    }
    receiveReactions(events) {
      if (this.destroyed || this.view.closed || this.stack.hidden) return;
      for (const event of events || []) {
        if (event.roomId !== this.state.room?.id || this.reactionSeen.has(event.id) || !reactions.some(([id]) => id === event.emoji)) continue;
        this.reactionSeen.add(event.id);
        if (this.reactionSeen.size > 2000) this.reactionSeen.delete(this.reactionSeen.values().next().value);
        this.reactionQueue.push(event);
      }
      if (this.reactionQueue.length > 200) this.reactionQueue.splice(0, this.reactionQueue.length - 200);
      if (!this.reactionTimer) this.floatReaction();
    }
    floatReaction() {
      const event = this.reactionQueue.shift();
      if (!event || this.stack.hidden) { this.reactionTimer = null; return; }
      const glyph = reactions.find(([id]) => id === event.emoji)[1];
      const rect = (this.rows.get(event.recipientId)?.avatar || this.host).getBoundingClientRect();
      const particle = this.el('span', 'reaction-particle', glyph); particle.dataset.reactionId = event.id;
      const startX = Math.min(this.view.innerWidth - 48, Math.max(16, rect.right - 38 + Math.random() * 12));
      particle.style.left = `${startX}px`;
      particle.style.top = `${Math.min(this.view.innerHeight - 40, rect.top)}px`;
      if (this.reactionLayer.childElementCount >= 80) this.reactionLayer.firstElementChild.remove();
      this.reactionLayer.append(particle);
      const reduced = (this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true);
      const drift = Math.max(34 - startX, Math.min(this.view.innerWidth - startX - 66, (Math.random() - .5) * 100));
      const rise = 180 + Math.random() * 100;
      const frames = reduced ? [{ opacity: 0, transform: 'translateY(0)' }, { opacity: 1, offset: .2 }, { opacity: 0, transform: 'translateY(-24px)' }] : [
        { opacity: 0, transform: 'translate(0,0) scale(.55) rotate(-8deg)' },
        { opacity: 1, offset: .12, transform: `translate(${drift * .1}px,-26px) scale(1.15) rotate(8deg)` },
        { opacity: .95, offset: .4, transform: `translate(${drift - 18}px,${-rise * .4}px) scale(1) rotate(-10deg)` },
        { opacity: .75, offset: .7, transform: `translate(${drift + 18}px,${-rise * .7}px) scale(.95) rotate(9deg)` },
        { opacity: 0, transform: `translate(${drift}px,${-rise}px) scale(.75) rotate(-6deg)` }
      ];
      const animation = particle.animate(frames, { duration: reduced ? 650 : 3000 + Math.random() * 600, easing: 'linear' });
      animation.onfinish = animation.oncancel = () => particle.remove();
      this.reactionTimer = setTimeout(() => { this.reactionTimer = null; this.floatReaction(); }, 75);
    }
    showSongMenu(userId, anchor, recommendation = false) {
      if (this.menuContext?.anchor === anchor) { this.closeSongMenu(); return; }
      this.closeSongMenu(false);
      const user = userId === this.state.self?.id ? this.state.self : this.state.members?.find(member => member.id === userId);
      const track = recommendation ? user?.recommendation?.item : user?.playback?.track;
      if (!track) return;
      const menu = this.el('div', 'song-menu'); menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', '곡 선택');
      this.songMenu = menu; this.menuContext = { userId, anchor, recommendation, url: track.sourceUrl, item: track };
      anchor.setAttribute('aria-expanded', 'true');
      const header = this.el('div', 'song-menu-head');
      const close = this.el('button', 'menu-close', '×'); close.type = 'button'; close.setAttribute('aria-label', '곡 메뉴 닫기');
      close.addEventListener('click', () => this.closeSongMenu()); header.append(this.el('strong', '', track.title), close);
      const add = this.el('button', 'queue-next', track.type === 'album' ? '앨범을 다음 순서로 추가' : '내 다음 곡으로 추가'); add.type = 'button';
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
      const open = this.el('button', '', openLabel(platformOf(track))); open.type = 'button';
      open.addEventListener('click', () => { this.closeSongMenu(); this.action('music', { url: track.sourceUrl }); });
      const reason = this.el('p', 'queue-reason', this.queueReason(track)); reason.hidden = !reason.textContent;
      menu.append(header, this.el('p', 'song-platform', `플랫폼: ${platformName(platformOf(track))} · ${track.type === 'album' ? '앨범' : '곡'}`), add, open, reason);
      this.root.append(menu);
      const rect = anchor.getBoundingClientRect(); const bounds = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(12, Math.min(this.view.innerWidth - bounds.width - 12, rect.right - bounds.width))}px`;
      menu.style.top = `${Math.max(12, Math.min(this.view.innerHeight - bounds.height - 12, rect.top - bounds.height - 8))}px`;
      (add.disabled ? open : add).focus({ preventScroll: true });
    }
    makeRow(id) {
      const row = this.el('div', 'row'); row.dataset.userId = id;
      const covers = this.el('div', 'covers');
      const cover = className => {
        const node = this.el('a', `cover ${className}`); node.target = '_blank'; node.rel = 'noopener noreferrer';
        const pattern = this.el('span', 'art'); pattern.innerHTML = icon('music');
        const image = this.el('img'); image.alt = ''; image.referrerPolicy = 'no-referrer'; image.hidden = true;
        image.addEventListener('error', () => { image.hidden = true; }); node.append(pattern, image); return node;
      };
      const rec = cover('recommended'); rec.hidden = true;
      const main = cover('main-cover'); covers.append(rec, main);
      const bubble = this.el('a', 'bubble'); bubble.target = '_blank'; bubble.rel = 'noopener noreferrer';
      const avatar = this.el('button', 'avatar'); avatar.type = 'button';
      const face = this.el('span', 'avatar-content'); const initial = this.el('span'); const photo = this.el('img'); photo.alt = ''; photo.referrerPolicy = 'no-referrer'; photo.hidden = true;
      photo.addEventListener('error', () => { photo.hidden = true; }); face.append(initial, photo); avatar.append(face);
      const controls = this.el('div', 'controls'); controls.hidden = true; controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', '내 음악 재생 제어');
      for (const [action, label] of [['previous', '이전 곡'], ['play', '재생'], ['next', '다음 곡']]) {
        const button = this.el('button', 'control'); button.type = 'button'; button.dataset.action = action;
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
      avatar.addEventListener('click', () => id === this.state.self?.id ? this.action('profile', { userId: id }) : this.showReactionMenu(id, avatar));
      const roomSwitcher = this.el('div', 'room-switcher'); roomSwitcher.hidden = true;
      roomSwitcher.setAttribute('role', 'group'); roomSwitcher.setAttribute('aria-label', '방 선택');
      row.append(covers, bubble, avatar, controls, roomSwitcher);
      const parts = { row, covers, main, rec, bubble, avatar, initial, photo, controls, roomSwitcher };
      this.rows.set(id, parts); return parts;
    }
    updateRoomSwitcher(p, own) {
      const rooms = (this.state.rooms || (this.state.room ? [this.state.room] : [])).slice(0, 5);
      p.roomSwitcher.hidden = !own || !rooms.length;
      if (!own) return;
      const key = rooms.map(room => room.id).join(':');
      if (p.roomSwitcher.dataset.rooms !== key) {
        p.roomSwitcher.dataset.rooms = key; p.roomSwitcher.replaceChildren();
        for (const room of rooms) {
          const button = this.el('button', 'room-dot'); button.type = 'button'; button.dataset.roomId = room.id;
          button.append(this.el('span'));
          button.addEventListener('click', async () => {
            if (this.roomPending || room.id === this.state.room?.id) return;
            this.roomPending = room.id; this.closeSongMenu(false); this.updateRoomSwitcher(p, true);
            try { await this.action('switch-room', { roomId: room.id }); }
            finally { this.roomPending = null; this.updateRoomSwitcher(p, true); }
          });
          p.roomSwitcher.append(button);
        }
      }
      [...p.roomSwitcher.children].forEach((button, index) => {
        const room = rooms[index]; button.title = `${room.name} (${index + 1}/${rooms.length})`;
        button.setAttribute('aria-label', `${room.name} 방으로 전환`);
        button.setAttribute('aria-pressed', String(room.id === this.state.room?.id));
        button.disabled = Boolean(this.roomPending) || !this.state.connected;
        button.classList.toggle('pending', this.roomPending === room.id);
      });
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
      p.avatar.title = `${user.displayName}${own ? ' (나) · 프로필 보기' : ' · 반응 보내기'}`;
      p.avatar.setAttribute('aria-label', p.avatar.title);
      if (!own) { p.avatar.setAttribute('aria-haspopup', 'dialog'); p.avatar.setAttribute('aria-expanded', String(this.menuContext?.anchor === p.avatar)); }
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
        if (changed && !(this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true)) p.main.animate([{ opacity: .5, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 240 });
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
        if (changed && !(this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true)) p.rec.animate([{ opacity: 0, scale: '.8' }, { opacity: .56, scale: '1.04' }, { opacity: .42, scale: '1' }], { duration: 380, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
      } else p.rec.removeAttribute('href');
      p.controls.hidden = !own;
      this.updateRoomSwitcher(p, own);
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
      if (this.view.closed || this.destroyed) return;
      if (state.room?.id !== this.state.room?.id || state.self?.id !== this.state.self?.id) { this.clearReactions(); this.reactionSeen.clear(); this.closeSongMenu(false); }
      this.state = state || {}; const settings = state.settings || {};
      this.host.dataset.theme = settings.theme || 'auto';
      const active = state.active !== false && settings.overlayEnabled !== false && !this.doc.fullscreenElement;
      this.stack.hidden = !active;
      if (!active) { this.closeSongMenu(false); this.clearReactions(); return; }
      const before = new Map([...this.rows].map(([id, p]) => [id, p.row.getBoundingClientRect()]));
      const own = state.self && (state.self.playback?.track || state.rooms?.length || state.room) ? state.self : null;
      const candidates = (state.members || []).filter(u => u.id !== state.self?.id &&
        (!settings.hideOfflineUsers || (state.connected && u.online)))
        .sort((a, b) => (a.joinedAt - b.joinedAt) || a.id.localeCompare(b.id));
      const height = this.host.dataset.surface === 'floating' ? Math.max(0, this.view.innerHeight - 56) : this.view.innerHeight * .4;
      const limit = Math.max(0, Math.min(5, Math.floor((height - (own ? 136 : 0) - 36) / 68)));
      const members = candidates.slice(0, limit).reverse();
      const keep = new Set(members.map(u => u.id)); if (own) keep.add(own.id);
      if (this.menuContext) {
        const user = this.menuContext.userId === state.self?.id ? state.self : members.find(member => member.id === this.menuContext.userId);
        const item = this.menuContext.recommendation ? user?.recommendation?.item : user?.playback?.track;
        if (!user || item?.sourceUrl !== this.menuContext.url) this.closeSongMenu(false);
        else if (this.menuContext.kind === 'reaction') {
          this.songMenu.querySelectorAll('.emoji-choice').forEach(button => { button.disabled = !item || !state.connected || !state.room; });
        }
        else if (!item) this.closeSongMenu(false);
        else {
          this.songMenu.querySelector('.queue-next').disabled = this.queuePending || !this.canQueue(item);
          const reason = this.songMenu.querySelector('.queue-reason');
          reason.textContent = this.queueReason(item); reason.hidden = !reason.textContent;
        }
      }
      for (const [id, p] of this.rows) if (!keep.has(id)) { p.row.remove(); this.rows.delete(id); }
      if (candidates.length > members.length) {
        if (!this.more) { this.more = this.el('button', 'more'); this.more.type = 'button'; this.more.addEventListener('click', () => this.action('settings', { tab: 'room' })); }
        this.more.textContent = `+${candidates.length - members.length}`; this.more.title = '방 참여자 모두 보기';
      } else this.more?.remove();
      const ordered = members.map(user => this.updateRow(user, false));
      if (own) ordered.push(this.updateRow(own, true));
      if (candidates.length > members.length) ordered.unshift(this.more);
      ordered.forEach((node, index) => {
        if (this.stack.children[index] !== node) this.stack.insertBefore(node, this.stack.children[index] || null);
      });
      if (!(this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true)) {
        for (const [id, p] of this.rows) {
          const previous = before.get(id); const next = p.row.getBoundingClientRect();
          p.row.getAnimations().forEach(animation => animation.cancel());
          if (!previous || !previous.height) p.row.animate([{ opacity: 0, transform: 'translateY(12px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
          else if (previous.y !== next.y || previous.x !== next.x) p.row.animate([{ transform: `translate(${previous.x - next.x}px,${previous.y - next.y}px)` }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
        }
      }
    }
    destroy() {
      this.destroyed = true;
      this.clearReactions();
      this.view.removeEventListener('resize', this.resize); this.doc.removeEventListener('pointerdown', this.dismissMenu);
      this.doc.removeEventListener('keydown', this.menuKeydown); clearTimeout(this.noticeTimer); this.host.remove();
    }
  }
  globalThis.SharflowerOverlay = SharflowerOverlay;
  if (globalThis.chrome?.runtime?.id && !document.documentElement.hasAttribute('data-floating-owner')) {
    const request = async (type, payload = {}) => {
      const response = await chrome.runtime.sendMessage({ type, ...payload });
      if (!response?.ok) throw new Error(response?.error || '익스텐션에 다시 연결해 주세요.');
      return response.data;
    };
    const overlay = new SharflowerOverlay({ onAction: async (type, payload) => {
      if (type === 'music') return request('OPEN_MUSIC', payload);
      if (type === 'focus-source') return request('FOCUS_MUSIC_SOURCE');
      if (type === 'queue-next') return request('QUEUE_NEXT', payload);
      if (type === 'reaction') return request('SEND_REACTION', payload);
      if (type === 'switch-room') return request('SWITCH_ROOM', payload);
      if (type === 'profile') return request('OPEN_SETTINGS', { profile: payload.userId });
      if (type === 'settings') return request('OPEN_SETTINGS', payload);
      if (type === 'control') return request('CONTROL', payload);
    } });
    chrome.runtime.onMessage.addListener(message => {
      if (message.type === 'OVERLAY_STATE') overlay.setState(message.data);
      if (message.type === 'REACTION_EVENTS') overlay.receiveReactions(message.events);
    });
    const refresh = () => request('GET_OVERLAY').then(state => overlay.setState(state)).catch(() => { overlay.stack.hidden = true; });
    document.addEventListener('visibilitychange', refresh); document.addEventListener('fullscreenchange', refresh);
    refresh();
  }
})();
