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
    try { const url = new URL(item?.sourceUrl); if (url.protocol === 'atelier:' && url.hostname === 'track' && /^\/[a-f0-9]{64}$/.test(url.pathname) && !url.search && !url.hash) return 'atelier'; return ({ 'music.youtube.com': 'youtube-music', 'open.spotify.com': 'spotify', 'music.apple.com': 'apple-music' })[new URL(item?.sourceUrl).hostname] || null; } catch { return null; }
  };
  const platformName = platform => ({ 'youtube-music': 'YouTube Music', spotify: 'Spotify', 'apple-music': 'Apple Music', atelier: 'atelier' })[platform] || '지원하지 않는 플랫폼';
  const openLabel = platform => platform === 'youtube-music' ? '유튜브 뮤직에서 열기' : `${platformName(platform)}에서 열기`;
  const reactions = [['heart', '❤️', '하트'], ['exclamation', '❗', '느낌표'], ['firework', '🎉', '폭죽'], ['thumbsup', '👍', '따봉'], ['laugh', '😄', '웃음']];
  const reactionGlyph = value => reactions.find(([id]) => id === value)?.[1] || (value === 'victory' ? '✌️' : null);
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.music}</svg>`;
  const css = `
    :host{all:initial!important;position:fixed!important;--sf-player-clearance:0px;inset:auto 24px calc(24px + var(--sf-player-clearance)) auto!important;z-index:2147483600!important;pointer-events:none!important;color-scheme:light dark;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","Apple SD Gothic Neo",sans-serif!important;font-size:13px!important;line-height:1.4!important;max-width:calc(100vw - 48px)!important}
    :host([data-site="youtube-music"]){--sf-player-clearance:80px}
    :host([data-site="spotify"]),:host([data-site="apple-music"]){--sf-player-clearance:96px}
    :host([data-surface="floating"]){--sf-player-clearance:0px;inset:auto 12px 12px auto!important;max-width:calc(100vw - 24px)!important}
    *,*::before,*::after{box-sizing:border-box}button,a{font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}button{border:0;cursor:pointer}a{text-decoration:none}button,a{pointer-events:auto}button:focus-visible,a:focus-visible{outline:2px solid #9a7900;outline-offset:4px}button:disabled{cursor:default;opacity:.35}.stack{display:flex;flex-direction:column;align-items:flex-end;gap:12px;pointer-events:none}.row{display:grid;grid-template-columns:64px minmax(32px,auto) 44px;align-items:center;column-gap:10px;min-height:56px;max-width:min(380px,calc(100vw - 48px));transform-origin:bottom right;pointer-events:none}.covers{position:relative;width:64px;height:56px;display:flex;align-items:center;justify-content:flex-end;pointer-events:none}.cover{position:relative;display:grid;place-items:center;width:44px;height:44px;border-radius:11px;overflow:hidden;background:linear-gradient(135deg,var(--art-a,#527a75),var(--art-b,#b8cab4));box-shadow:0 3px 10px #44351919;isolation:isolate}.cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cover img[hidden]{display:none}.art{position:absolute;inset:0;overflow:hidden}.art:before{content:"";position:absolute;width:38px;height:66px;left:8px;top:-4px;border:1px solid #ffffff50;border-radius:50%;transform:rotate(30deg)}.art:after{content:"";position:absolute;width:23px;height:23px;background:#ffffff25;filter:blur(4px);border-radius:50%;left:3px;bottom:0}.cover svg{width:18px;height:18px;color:#fff8;position:relative}.main-cover{z-index:2;transition:filter .2s,transform .25s}.recommended{position:absolute;left:0;top:0;z-index:1;width:44px;height:44px;transform:translate(-1px,-1px) rotate(-21deg) scale(.9);opacity:.42;transition:opacity .2s,transform .35s cubic-bezier(.2,.9,.25,1.3);box-shadow:0 2px 8px #59431520}.recommended:hover,.recommended:focus-visible{opacity:.9;transform:translate(-6px,-4px) rotate(-13deg) scale(.98)}.recommended[hidden]{display:none}.bubble{position:relative;display:block;max-width:220px;min-width:36px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:10px 15px;border:0;border-radius:22px;font-size:13px;font-weight:500;letter-spacing:-.15px;transform:translateZ(0);isolation:isolate;transition:background .15s,box-shadow .15s}.bubble:hover{background:var(--sf-surface-hover,#ffffffb8);box-shadow:0 4px 16px #42341418}.bubble[hidden]{display:none}.avatar{display:grid;place-items:center;width:44px;height:44px;padding:4px;background:none;border-radius:50%;color:#756328;transition:transform .25s}.avatar:hover{transform:scale(1.06)}.avatar-content{position:relative;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;overflow:hidden;background:linear-gradient(145deg,#fff9df,#ffeb9e);border:0;box-shadow:0 2px 8px #503c1414;font-size:12px;font-weight:650}.avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.avatar img[hidden]{display:none}.idle .main-cover,.idle .bubble{filter:grayscale(1)}.idle .bubble{color:#706d65}.offline .avatar-content,.offline .recommended{filter:grayscale(1)}.private .covers{visibility:hidden}.private .bubble{font-size:12px;color:#787160}.own .controls{grid-column:2;justify-self:center;display:flex;align-items:center;justify-content:center;gap:0;width:max-content;height:50px;margin-top:6px;padding:3px;border:0;border-radius:999px;pointer-events:auto}
    .bubble,.own .controls{background:var(--sf-surface-background,linear-gradient(135deg,#fffef5ba,#fff8de66));color:var(--sf-surface-ink,#332d1e);box-shadow:var(--sf-surface-shadow,0 3px 14px #4234140b);text-shadow:0 1px 4px #fff2;backdrop-filter:blur(20px) saturate(1.35);-webkit-backdrop-filter:blur(20px) saturate(1.35)}
    .control{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;transition:transform .2s,background .2s}
    .own .bubble{font-weight:550}.more{font-weight:500}.song-menu strong{font-weight:600}.song-menu p{font-weight:400}
    .control svg{width:20px;height:20px;stroke-width:2.1}
    .control:hover:enabled,.control:focus-visible{background:var(--sf-control-hover,#ffffff70)}
    .control:active:enabled{transform:translateY(0) scale(.94)}.control:focus-visible{outline:2px solid var(--sf-control-focus,#997400);outline-offset:3px}.control:disabled{opacity:.56}.control[aria-busy="true"]{opacity:.7}.more{background:#fff6d2a8;border:1px solid #ffffffa8;border-radius:20px;backdrop-filter:blur(14px);padding:7px 12px;margin-right:5px;font-size:11px;color:#786535;box-shadow:0 2px 10px #57421508}.notice{position:absolute;bottom:110%;right:0;width:max-content;max-width:280px;padding:9px 13px;border:1px solid #ffffffb3;border-radius:13px;background:#fffae3e8;backdrop-filter:blur(12px);color:#62501f;font-size:12px;pointer-events:auto}.notice[hidden]{display:none}.row:active .main-cover{transition:transform .16s}.stack[hidden]{display:none!important}
    @media(prefers-color-scheme:dark){:host:not([data-theme="light"]){--sf-surface-background:linear-gradient(135deg,#353022b0,#30291f80);--sf-surface-ink:#faf5df;--sf-surface-shadow:0 4px 16px #00000015;--sf-surface-hover:var(--sf-surface-background);--sf-surface-fallback:#352d20ed;--sf-control-hover:#ffffff24;--sf-control-focus:#ffe447;}:host:not([data-theme="light"]) .more{background:#3b321eab;color:#fff0b5;border-color:#ffffff20}:host:not([data-theme="light"]) .idle .bubble{color:#cec7b3}}
    :host([data-theme="dark"]){--sf-surface-background:#352d20b0;--sf-surface-ink:#faf5df;--sf-surface-shadow:0 4px 16px #00000015;--sf-surface-hover:var(--sf-surface-background);--sf-surface-fallback:#352d20ed;--sf-control-hover:#ffffff24;--sf-control-focus:#ffe447;}
    :host([data-theme="dark"]) .idle .bubble{color:#cec7b3}
    @media(max-width:480px){:host{inset:auto 12px calc(12px + var(--sf-player-clearance)) auto!important;max-width:calc(100vw - 24px)!important}.row{grid-template-columns:58px minmax(32px,auto) 44px;column-gap:6px;max-width:calc(100vw - 24px)}.covers{width:58px}.bubble{max-width:calc(100vw - 150px);padding:9px 12px}}
    @media(max-width:340px){:host,:host([data-surface="floating"]){inset:auto 8px calc(12px + var(--sf-player-clearance)) 8px!important;max-width:calc(100vw - 16px)!important}.row{grid-template-columns:44px minmax(0,1fr) 36px;width:100%;max-width:100%;column-gap:6px}.covers{width:44px}.avatar{width:36px;padding:0}.bubble{max-width:none;min-width:0;padding:9px 10px}.own .controls,.room-switcher{grid-column:1/-1;justify-self:center}.stack{width:100%}}
    @media(max-width:190px){:host,:host([data-surface="floating"]){inset-inline:4px!important;max-width:calc(100vw - 8px)!important}}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}.recommended:hover,.recommended:focus-visible{transform:translate(-1px,-1px) rotate(-21deg) scale(.9)}}
    .song-menu{position:fixed;width:260px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;padding:12px;border:1px solid #e9dfbdd9;border-radius:16px;background:#fffdf4f5;color:#332d1e;box-shadow:0 8px 30px #3a2f1826;backdrop-filter:blur(18px);pointer-events:auto;z-index:10}.song-menu-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}.song-menu strong{flex:1;min-width:0;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.song-menu button{display:block;width:100%;padding:11px 10px;border-radius:9px;text-align:left;background:transparent;font-size:12px}.song-menu button:hover:enabled{background:#ffe44750}.song-menu .queue-next{background:#ffe447;color:#302a1d;font-weight:600}.song-menu .queue-next:hover:enabled{background:#f2d432}.song-menu .menu-close{flex:0 0 32px;width:32px;height:32px;padding:0;text-align:center;font-size:20px}.song-menu p{margin:8px 2px 0;font-size:11px;line-height:1.5;color:#80745b}
    .reaction-menu{width:274px}.reaction-menu .emoji-options{display:flex;gap:4px;margin-top:10px}.reaction-menu .emoji-choice{display:grid;place-items:center;flex:1;width:44px;height:46px;padding:0;text-align:center;font-size:27px;border-radius:14px;background:#ffe44735;transition:transform .18s cubic-bezier(.2,.9,.3,1.4),background .18s}.reaction-menu .emoji-choice:hover:enabled{transform:translateY(-3px) scale(1.1);background:#ffe44780}.reaction-menu .emoji-choice:active:enabled{transform:scale(.84)}.reaction-menu .reaction-song{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}.reaction-menu .profile-link{margin-top:8px;color:#74612e;text-align:center}.reaction-layer{position:fixed;inset:0;pointer-events:none!important;overflow:hidden;z-index:11}.reaction-particle{position:absolute;display:block;line-height:1;font-size:30px;pointer-events:none!important;will-change:transform,opacity;filter:drop-shadow(0 2px 3px #5e431b18)}
    .room-switcher{grid-column:2;justify-self:center;display:flex;align-items:center;justify-content:center;height:24px;margin-top:-5px;pointer-events:auto}.room-switcher[hidden]{display:none}.room-dot{display:grid;place-items:center;width:22px;height:24px;padding:0;background:none;border-radius:10px}.room-dot span{display:block;width:4px;height:4px;border-radius:50%;background:#a19679;transition:transform .24s cubic-bezier(.2,.9,.3,1.4),background .2s,box-shadow .2s}.room-dot:hover:enabled span{transform:scale(1.45);background:#b79a19}.room-dot[aria-pressed="true"] span{background:#d0ad00;box-shadow:0 0 0 2px #ffe44770;transform:scale(1.25)}.room-dot.pending span{background:#ffe447;transform:scale(1.7)}
    .more,.notice,.song-menu{border:0;color:var(--sf-surface-ink,#332d1e);background:var(--sf-surface-background,linear-gradient(135deg,#fffef5ba,#fff8de66));backdrop-filter:blur(20px) saturate(1.35);-webkit-backdrop-filter:blur(20px) saturate(1.35)}
    :host([data-theme="dark"]) .song-menu p,:host([data-theme="dark"]) .song-menu .profile-link{color:#c1b69e}
    .row-footer{grid-column:2;display:flex;justify-content:center;align-items:center;gap:8px;height:24px;margin-top:-5px;pointer-events:auto}.row-footer .room-switcher{margin-top:0;flex-shrink:0}.row-footer.following{grid-column:1/-1}.row-footer[hidden],.follow-status[hidden],.follow-control[hidden],.follow-help[hidden]{display:none!important}.follow-status{display:block;min-width:0;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;height:24px;padding:3px 8px;border-radius:12px;background:var(--sf-surface-background,#fff8de66);color:var(--sf-surface-ink,#786535);font-size:11px}.follow-status:hover{background:var(--sf-control-hover,#ffffff70)}.song-menu .follow-control{margin-top:10px;text-align:center;background:#ffe447;color:#332d1e;font-weight:550}.song-menu .follow-help{font-size:11px}
    @media(max-width:340px){.own .row-footer{grid-column:1/-1}.follow-status{flex:1}}
    @media(prefers-contrast:more){.bubble,.own .controls,.more,.notice,.song-menu{background:var(--sf-surface-fallback,#fffae9ed)}}
    @supports not (backdrop-filter:blur(1px)){.bubble,.own .controls,.more,.notice,.song-menu{background:var(--sf-surface-fallback,#fffae9ed)}}
    .stack{max-height:var(--sf-available-height,calc(100vh - 48px))}.stack>.row,.stack>.more,.minimize{flex-shrink:0}
    .friend-list{display:flex;flex-direction:column;align-items:flex-end;gap:12px;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#b9ab7744 transparent;padding:8px 8px 8px 14px;margin:-8px -8px -8px -14px;pointer-events:auto}
    .friend-list[hidden],.minimize[hidden],.minimized-orb[hidden]{display:none!important}.friend-list .row{flex-shrink:0}
    .minimize,.minimized-orb{color:var(--sf-surface-ink,#332d1e);background:var(--sf-surface-background,linear-gradient(135deg,#fffef5ba,#fff8de66));backdrop-filter:blur(20px) saturate(1.35);-webkit-backdrop-filter:blur(20px) saturate(1.35);box-shadow:0 4px 18px #42341416}
    .minimize{display:grid;place-items:center;align-self:flex-end;width:28px;height:28px;margin-right:8px;padding:0;border-radius:50%;font-size:20px;line-height:1}
    .minimized-orb{position:relative;display:grid;place-items:center;width:54px;height:54px;border:0;border-radius:50%;font-size:15px;font-weight:550;background:radial-gradient(circle at 30% 24%,#fff7,transparent 62%),var(--sf-surface-background,linear-gradient(145deg,#fffef58c,#ffe44745));box-shadow:0 5px 22px #42341420,inset 0 -3px 8px #ffe44720;transition:transform .28s cubic-bezier(.2,.9,.25,1.2)}
    .minimized-orb:hover{transform:scale(1.06)}.minimized-orb:active{transform:scale(.94)}
    .recommended{left:-6px;top:-3px}.covers{overflow:visible}
    .follow-matches{margin-top:10px}.follow-matches[hidden]{display:none!important}.song-menu .match-choice{margin-top:6px;background:#ffe44724}.match-choice strong,.match-choice small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.match-choice small{font-size:10px;opacity:.75;margin-top:3px}.song-menu .match-current,.song-menu .match-retry{margin-top:6px;font-size:11px}
    @media(prefers-contrast:more){.minimize,.minimized-orb{background:var(--sf-surface-fallback,#fffae9ed)}}
    @supports not (backdrop-filter:blur(1px)){.minimize,.minimized-orb{background:var(--sf-surface-fallback,#fffae9ed)}}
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
      this.pendingControls = [];
      this.controlSequence = 0; this.lastControlResult = 0;
      this.host = this.el('div'); this.host.id = 'sharflower-root';
      if (floating) this.host.dataset.surface = 'floating';
      if (this.view.location.hostname === 'music.youtube.com') this.host.dataset.site = 'youtube-music';
      else if (this.view.location.hostname === 'open.spotify.com') this.host.dataset.site = 'spotify';
      else if (this.view.location.hostname === 'music.apple.com') this.host.dataset.site = 'apple-music';
      this.root = this.host.attachShadow({ mode: 'open' });
      const style = this.el('style'); style.textContent = css;
      this.stack = this.el('div', 'stack'); this.stack.setAttribute('aria-label', '방 친구들의 음악');
      this.minimizeButton = this.el('button', 'minimize', '−'); this.minimizeButton.type = 'button'; this.minimizeButton.setAttribute('aria-label', '오버레이 최소화'); this.minimizeButton.title = '오버레이 최소화';
      this.friendList = this.el('div', 'friend-list'); this.friendList.setAttribute('role', 'group'); this.friendList.setAttribute('aria-label', '친구들의 음악');
      this.friendList.addEventListener('scroll', () => this.closeSongMenu(false), { passive: true });
      this.orb = this.el('button', 'minimized-orb', '별'); this.orb.type = 'button'; this.orb.hidden = true; this.orb.setAttribute('aria-label', '오버레이 펼치기'); this.orb.title = '오버레이 펼치기';
      this.minimizeButton.addEventListener('click', () => this.setMinimized(true)); this.orb.addEventListener('click', () => this.setMinimized(false));
      this.stack.append(this.minimizeButton, this.friendList);
      this.notice = this.el('div', 'notice'); this.notice.hidden = true; this.notice.setAttribute('role', 'status');
      this.reactionLayer = this.el('div', 'reaction-layer'); this.reactionLayer.setAttribute('aria-hidden', 'true');
      this.reactionQueue = []; this.reactionSeen = new Set();
      this.root.append(style, this.stack, this.orb, this.reactionLayer, this.notice);
      this.doc.documentElement.append(this.host);
      this.resize = () => { this.closeSongMenu(false); this.updatePlayerClearance(); this.setState(this.state); };
      this.view.addEventListener('resize', this.resize);
      this.layoutObserver = new MutationObserver(records => {
        if (records.some(record => record.target !== this.host && !this.host.contains(record.target))) this.scheduleLayout();
      });
      if (!floating) {
        this.layoutObserver.observe(this.doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        this.playerResizeObserver = new ResizeObserver(() => this.scheduleLayout());
        this.playerResizeObserver.observe(this.doc.documentElement);
        this.scheduleLayout();
      }
      this.themeQuery = this.view.matchMedia('(prefers-color-scheme: dark)');
      this.themeChanged = () => this.scheduleLayout();
      this.themeQuery?.addEventListener('change', this.themeChanged);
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
    async setMinimized(minimized) {
      if (this.minimizePending) return;
      const previous = Boolean(this.state.settings?.overlayMinimized);
      this.minimizePending = true;
      this.setState({ ...this.state, settings: { ...this.state.settings, overlayMinimized: minimized } });
      (minimized ? this.orb : this.minimizeButton).focus({ preventScroll: true });
      try { await this.onAction('minimize', { minimized }); }
      catch (error) { this.setState({ ...this.state, settings: { ...this.state.settings, overlayMinimized: previous } }); this.toast(error.message || '표시 상태를 저장하지 못했어요.'); }
      finally { this.minimizePending = false; }
    }
    scheduleLayout() {
      if (this.layoutFrame || this.destroyed || this.view.closed) return;
      this.layoutFrame = this.view.requestAnimationFrame(() => {
        this.layoutFrame = null;
        const changed = this.updatePlayerClearance();
        if (changed || this.host.dataset.theme !== this.surfaceTheme()) this.setState(this.state);
      });
    }
    surfaceTheme(settings = this.state.settings || {}) {
      if (['light', 'dark'].includes(settings.theme)) return settings.theme;
      // Follow the page's solid backdrop when possible, then the OS. The glass
      // itself still blurs images and video as they change beneath the overlay.
      for (const node of [this.doc.body, this.doc.documentElement]) {
        if (!node) continue;
        const style = this.view.getComputedStyle(node);
        const channels = style.backgroundColor.match(/[\d.]+/g)?.map(Number);
        if (channels?.length >= 3 && (channels[3] ?? 1) >= .8) {
          return (channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722) < 125 ? 'dark' : 'light';
        }
        if (style.colorScheme === 'dark' || style.colorScheme === 'light') return style.colorScheme;
      }
      return this.themeQuery?.matches ? 'dark' : 'light';
    }
    updatePlayerClearance() {
      if (this.destroyed || this.view.closed || this.host.dataset.surface === 'floating' || !this.host.dataset.site) return false;
      const selectors = { 'youtube-music': 'ytmusic-player-bar', spotify: '[data-testid="now-playing-bar"], [data-testid="control-button-playpause"]',
        'apple-music': 'amp-chrome-player, amp-playback-controls, amp-playback-controls-play, .web-chrome-playback-controls, .lcd, [data-testid="play-pause"], .playback-controls__playback-btn' };
      const candidates = [...this.doc.querySelectorAll(selectors[this.host.dataset.site])];
      const host = this.host.getBoundingClientRect(), observed = new Set();
      let clearance = 0;
      for (const candidate of candidates) {
        for (let node = candidate, depth = 0; node && node !== this.doc.body && depth < 6; node = node.parentElement, depth++) {
          const rect = node.getBoundingClientRect();
          if (!rect.width || !rect.height || rect.height > Math.min(240, this.view.innerHeight * .45)) continue;
          observed.add(node);
          if (rect.top < this.view.innerHeight * .5 || rect.bottom < this.view.innerHeight - 100 || rect.top >= this.view.innerHeight ||
            rect.right <= host.left || rect.left >= host.right) continue;
          const style = this.view.getComputedStyle(node);
          if (style.visibility === 'hidden' || style.display === 'none') continue;
          clearance = Math.max(clearance, this.view.innerHeight - rect.top);
        }
      }
      // Reserve space even while the native player is mounting or changing layouts.
      if (!candidates.length) clearance = ({ 'youtube-music': 80, spotify: 96, 'apple-music': 96 })[this.host.dataset.site];
      for (const node of this.observedPlayers || []) if (!observed.has(node)) this.playerResizeObserver?.unobserve(node);
      for (const node of observed) if (!this.observedPlayers?.has(node)) this.playerResizeObserver?.observe(node);
      this.observedPlayers = observed;
      clearance = Math.ceil(clearance);
      if (clearance === this.playerClearance) return false;
      this.playerClearance = clearance;
      this.host.style.setProperty('--sf-player-clearance', `${clearance}px`);
      return true;
    }
    async control(action) {
      if (this.pendingControls.length >= 16) { this.toast('입력이 많아요. 잠시 후 다시 눌러 주세요.'); return; }
      const command = { action, target: this.state.controls?.sourceId, order: ++this.controlSequence,
        capabilities: this.pendingControls.find(item => item.target === this.state.controls?.sourceId)?.capabilities || { ...this.state.controls } };
      this.pendingControls.push(command); this.setState(this.state);
      let timer;
      try {
        const result = await Promise.race([
          this.onAction('control', { action }),
          new Promise((_, reject) => { timer = this.view.setTimeout(() => reject(new Error('입력 대기가 끝났어요. 다시 눌러 주세요.')), 15_000); })
        ]);
        if (command.order >= this.lastControlResult && ['playing', 'paused'].includes(result?.state)) {
          this.lastControlResult = command.order;
          this.controlFeedback = { state: result.state, target: command.target, until: Date.now() + 1500 };
          this.view.clearTimeout(this.feedbackTimer);
          this.feedbackTimer = this.view.setTimeout(() => { this.controlFeedback = null; this.setState(this.state); }, 1500);
        }
      } catch (error) { this.toast(error.message || '재생 입력을 확인해 주세요.'); }
      finally {
        this.view.clearTimeout(timer);
        this.pendingControls = this.pendingControls.filter(item => item !== command);
        this.setState(this.state);
      }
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
      return Boolean(this.state.controls?.connected && this.state.controls?.queue !== false && !(item?.type === 'album' && this.state.controls?.queueAlbums === false) && platform && platform === platformOf(item));
    }
    queueReason(item) {
      if (platformOf(item) === 'atelier') return '로컬 곡은 정보와 커버만 공유해요. 친구 곡을 웹에서 열거나 대기열에 추가할 수 없어요.';
      if (!this.state.controls?.connected) return '음악 웹 플레이어에서 음악을 먼저 재생해 주세요.';
      const platform = this.state.controls?.platform || platformOf(this.state.self?.playback?.track);
      if (platform !== platformOf(item)) return `같은 플랫폼에서만 다음 곡으로 추가할 수 있어요. 현재 내 플랫폼: ${platformName(platform)}`;
      if (this.state.controls?.queue === false) return this.state.controls.queueReason || '현재 플레이어의 대기열 기능에 연결할 수 없어요.';
      if (item?.type === 'album' && this.state.controls?.queueAlbums === false) return 'Spotify 앱에는 곡 단위로 추가할 수 있어요. 앨범은 Spotify에서 열어 주세요.';
      if (platform === 'spotify') return 'Spotify에 이미 추가한 곡이 있으면 기존 대기열 순서를 따라요.';
      return '';
    }
    canFollow(user) {
      return Boolean(user && user.id !== this.state.self?.id && user.online && user.playback?.track && this.state.connected && this.state.room &&
        this.state.controls?.connected && this.state.controls.sync && (this.state.controls.platform === platformOf(user.playback.track) || this.state.controls.crossPlatformSync &&
          ['youtube-music', 'spotify', 'apple-music'].includes(platformOf(user.playback.track))));
    }
    renderFollowMatches(user) {
      const area = this.songMenu?.querySelector('.follow-matches'); if (!area) return;
      const following = this.state.following, match = following?.userId === user?.id && following.status === 'needs-match' ? following.match : null;
      const current = this.state.controls?.currentTrack;
      const key = match ? `${match.requestId}:${current?.sourceUrl || ''}` : '';
      if (area.dataset.key === key) return; area.dataset.key = key;
      area.replaceChildren(); area.hidden = !match; if (!match) return;
      area.append(this.el('p', '', `${platformName(match.targetPlatform)}에서 같은 곡 선택`), this.el('p', '', match.message));
      const choose = (label, payload, className) => {
        const button = this.el('button', className); button.type = 'button';
        if (typeof label === 'string') button.textContent = label; else button.append(...label);
        button.addEventListener('click', async () => {
          if (this.matchPending) return; this.matchPending = true; button.disabled = true;
          try { await this.onAction(payload.retry ? 'retry-follow-match' : 'select-follow-match', { requestId: match.requestId, ...payload }); }
          catch (error) { this.toast(error.message || '곡을 연결하지 못했어요.'); }
          finally { this.matchPending = false; if (button.isConnected) button.disabled = false; }
        }); area.append(button);
      };
      for (const item of match.candidates) {
        const length = item.durationMs ? `${Math.floor(item.durationMs / 60000)}:${String(Math.floor(item.durationMs / 1000) % 60).padStart(2, '0')}` : '길이 정보 없음';
        choose([this.el('strong', '', item.title), this.el('small', '', `${item.artist || '아티스트 정보 없음'} · ${item.album || '앨범 정보 없음'} · ${length}`), this.el('small', '', item.reason)], { sourceUrl: item.sourceUrl }, 'match-choice');
      }
      if (current && platformOf(current) === match.targetPlatform) choose(`내 현재 곡과 연결 · ${current.title}`, { sourceUrl: current.sourceUrl, useCurrent: true }, 'match-current');
      choose('다시 찾기', { retry: true }, 'match-retry');
    }
    updateFollowButton(user) {
      const button = this.songMenu?.querySelector('.follow-control'); if (!button) return;
      const active = this.state.following?.active && this.state.following.userId === user?.id;
      button.hidden = !active && !this.canFollow(user); button.disabled = Boolean(this.followPending);
      button.textContent = active ? '동기화 중지' : '동기화';
      button.setAttribute('aria-busy', String(Boolean(this.followPending)));
      const help = this.songMenu.querySelector('.follow-help');
      if (help) {
        help.hidden = button.hidden;
        help.textContent = this.state.controls?.platform !== platformOf(user?.playback?.track) ? '내 플레이어에서 같은 음원을 찾아 곡·재생 상태·지원하는 재생 위치를 맞춰요. 검색창을 사용할 수 있어요.' : '곡·재생 상태와 지원하는 플레이어의 재생 위치를 맞춰요. 내 재생 버튼을 누르면 해제돼요.';
      }
      this.renderFollowMatches(user);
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
      const follow = this.el('button', 'follow-control', '동기화'); follow.type = 'button';
      const followHelp = this.el('p', 'follow-help', '곡·재생 상태와 지원하는 플레이어의 재생 위치를 맞춰요. 내 재생 버튼을 누르면 해제돼요.');
      follow.addEventListener('click', async () => {
        if (this.followPending) return;
        const active = this.state.following?.active && this.state.following.userId === userId;
        this.followPending = true; this.updateFollowButton(user);
        try { await this.onAction(active ? 'stop-follow' : 'start-follow', { userId, roomId: this.state.room.id }); }
        catch (error) { this.toast(error.message || '동기화할 수 없어요.'); }
        finally { this.followPending = false; this.updateFollowButton(user); }
      });
      const matches = this.el('div', 'follow-matches'); matches.hidden = true;
      menu.append(options, follow, followHelp, matches, profile); this.root.append(menu); this.updateFollowButton(user);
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
        if (event.roomId !== this.state.room?.id || this.reactionSeen.has(event.id) || !reactionGlyph(event.emoji)) continue;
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
      const glyph = reactionGlyph(event.emoji);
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
    updateOwnSongMenu() {
      const add = this.songMenu?.querySelector('.recommend-current');
      if (add) add.disabled = Boolean(this.recommendPending || !this.state.connected || !this.state.room || !this.state.controls?.connected || platformOf(this.menuContext?.item) === 'atelier');
    }
    showOwnSongMenu(anchor) {
      if (this.menuContext?.anchor === anchor) { this.closeSongMenu(); return; }
      this.closeSongMenu(false);
      const track = this.state.self?.playback?.track; if (!track) return;
      const menu = this.el('div', 'song-menu'); menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', '내 곡 추천');
      this.songMenu = menu; this.menuContext = { kind: 'own-song', userId: this.state.self.id, anchor, url: track.sourceUrl, item: track };
      anchor.setAttribute('aria-expanded', 'true');
      const head = this.el('div', 'song-menu-head'), close = this.el('button', 'menu-close', '×'); close.type = 'button'; close.setAttribute('aria-label', '곡 메뉴 닫기');
      close.addEventListener('click', () => this.closeSongMenu()); head.append(this.el('strong', '', track.title), close);
      const add = this.el('button', 'queue-next recommend-current', '현재 곡 추천'); add.type = 'button';
      add.addEventListener('click', async () => {
        if (add.disabled) return;
        this.recommendPending = true; this.updateOwnSongMenu(); add.setAttribute('aria-busy', 'true');
        try {
          await this.onAction('recommend-current', { sourceUrl: track.sourceUrl, roomId: this.state.room.id });
          if (this.songMenu === menu) this.closeSongMenu(); this.toast('추천했어요.');
        } catch (error) { this.toast(error.message || '추천하지 못했어요.'); }
        finally { this.recommendPending = false; add.removeAttribute('aria-busy'); this.updateOwnSongMenu(); }
      });
      menu.append(head);
      if (platformOf(track) === 'atelier') {
        menu.append(this.el('p','song-artist',track.artist || '아티스트 정보 없음'));
        if (track.album || platformOf(track) === 'atelier') menu.append(this.el('p','song-album',track.album || '앨범 정보 없음'));
        if (track.albumArtist || platformOf(track) === 'atelier') menu.append(this.el('p','song-album-artist','앨범 아티스트: '+(track.albumArtist || '정보 없음')));
        menu.append(this.el('p','queue-reason','로컬 곡은 정보와 커버를 공유해요. 재생 가능한 추천 링크는 제공하지 않아요.'));
      }
      menu.append(add); this.root.append(menu); this.updateOwnSongMenu();
      const rect = anchor.getBoundingClientRect(), bounds = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(12, Math.min(this.view.innerWidth - bounds.width - 12, rect.right - bounds.width))}px`;
      menu.style.top = `${Math.max(12, Math.min(this.view.innerHeight - bounds.height - 12, rect.top - bounds.height - 8))}px`;
      (add.disabled ? close : add).focus({ preventScroll: true });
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
          const current = this.songMenu?.querySelector('.queue-next:not(.recommend-current)');
          if (current) current.disabled = !this.canQueue(this.menuContext.item);
        }
      });
      const open = this.el('button', '', platformOf(track) === 'atelier' ? '로컬 곡 · 웹에서 열 수 없음' : openLabel(platformOf(track))); open.type = 'button'; open.disabled = platformOf(track) === 'atelier';
      open.addEventListener('click', () => { this.closeSongMenu(); this.action('music', { url: track.sourceUrl }); });
      const reason = this.el('p', 'queue-reason', this.queueReason(track)); reason.hidden = !reason.textContent;
      menu.append(header);
      if (platformOf(track) === 'atelier') menu.append(this.el('p','song-artist',track.artist || '아티스트 정보 없음'));
      if (track.album || platformOf(track) === 'atelier') menu.append(this.el('p','song-album',track.album || '앨범 정보 없음'));
      if (track.albumArtist || platformOf(track) === 'atelier') menu.append(this.el('p','song-album-artist','앨범 아티스트: '+(track.albumArtist || '정보 없음')));
      menu.append(this.el('p', 'song-platform', `플랫폼: ${platformName(platformOf(track))} · ${track.type === 'album' ? '앨범' : '곡'}`), add, open, reason);
      this.root.append(menu);
      const rect = anchor.getBoundingClientRect(); const bounds = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(12, Math.min(this.view.innerWidth - bounds.width - 12, rect.right - bounds.width))}px`;
      menu.style.top = `${Math.max(12, Math.min(this.view.innerHeight - bounds.height - 12, rect.top - bounds.height - 8))}px`;
      (add.disabled ? open.disabled ? close : open : add).focus({ preventScroll: true });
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
        button.addEventListener('click', () => this.control(button.dataset.action));
        controls.append(button);
      }
      for (const anchor of [main, bubble, rec]) anchor.addEventListener('click', event => {
        event.preventDefault();
        if (!anchor.hasAttribute('href') && anchor.dataset.local !== 'true') return;
        if (anchor === rec) this.showSongMenu(id, anchor, true);
        else if (id === this.state.self?.id && anchor === main) { this.closeSongMenu(false); this.action('focus-source'); }
        else if (id === this.state.self?.id) this.showOwnSongMenu(anchor);
        else this.showSongMenu(id, anchor);
      });
      for (const anchor of [main, bubble]) anchor.addEventListener('keydown', event => { if (anchor.dataset.local === 'true' && ['Enter', ' '].includes(event.key)) { event.preventDefault(); anchor.click(); } });
      avatar.addEventListener('click', () => id === this.state.self?.id ? this.action('profile', { userId: id }) : this.showReactionMenu(id, avatar));
      const roomSwitcher = this.el('div', 'room-switcher'); roomSwitcher.hidden = true;
      roomSwitcher.setAttribute('role', 'group'); roomSwitcher.setAttribute('aria-label', '방 선택');
      const footer = this.el('div', 'row-footer');
      const followStatus = this.el('button', 'follow-status'); followStatus.type = 'button'; followStatus.hidden = true;
      followStatus.setAttribute('aria-label', '동기화 중지'); followStatus.addEventListener('click', () => {
        const following = this.state.following;
        if (following?.status === 'needs-match') {
          if (this.rows.has(following.userId)) this.showReactionMenu(following.userId, followStatus);
          else this.action('profile', { userId: following.userId });
        } else this.action('stop-follow');
      });
      footer.append(roomSwitcher, followStatus);
      row.append(covers, bubble, avatar, controls, footer);
      const parts = { row, covers, main, rec, bubble, avatar, initial, photo, controls, roomSwitcher, footer, followStatus };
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
        if (track && (!own || anchor === p.bubble)) { anchor.setAttribute('aria-haspopup', 'dialog'); anchor.setAttribute('aria-expanded', String(this.menuContext?.anchor === anchor)); }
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
        const description = `${track.title}${track.artist ? ` · ${track.artist}` : ''}${track.album ? ` · ${track.album}` : ''} · ${playing ? '지금 듣는 중' : user.online ? '마지막으로 들은 곡' : '오프라인'}${own ? ` · 연결된 ${platformName(platformOf(track))} 탭으로 이동` : ''}`;
        p.main.href = track.sourceUrl; p.main.title = description; p.main.setAttribute('aria-label', description);
        p.bubble.href = track.sourceUrl; if (p.bubble.textContent !== track.title) p.bubble.textContent = track.title; p.bubble.title = own ? `${track.title} · 현재 곡 추천` : description; p.bubble.setAttribute('aria-label', p.bubble.title);
        for (const anchor of [p.main, p.bubble]) {
          const local = platformOf(track) === 'atelier'; anchor.dataset.local = String(local);
          if (local) { anchor.removeAttribute('href'); anchor.setAttribute('role','button'); anchor.tabIndex = 0; }
          else { anchor.removeAttribute('role'); anchor.removeAttribute('tabindex'); }
        }
        if (platformOf(track) === 'atelier' && own) { p.main.title = `${track.title} · atelier 창 열기`; p.main.setAttribute('aria-label',p.main.title); p.bubble.title = `${track.title} · 로컬 곡 정보`; p.bubble.setAttribute('aria-label',p.bubble.title); }
        art(p.main, track);
        if (changed && !(this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true)) p.main.animate([{ opacity: .5, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 240 });
      } else {
        p.main.removeAttribute('href'); p.bubble.removeAttribute('href');
        for (const anchor of [p.main,p.bubble]) { anchor.dataset.local = 'false'; anchor.removeAttribute('role'); anchor.removeAttribute('tabindex'); }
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
      p.footer.hidden = !own || p.roomSwitcher.hidden && !this.state.following?.active;
      p.footer.classList.toggle('following', Boolean(own && this.state.following?.active));
      p.followStatus.hidden = !own || !this.state.following?.active;
      if (own && this.state.following?.active) {
        const following = this.state.following;
        const status = ({ waiting: '재생 대기', matching: '곡 찾는 중', 'needs-match': '곡 선택' })[following.status] || '동기화 중';
        p.followStatus.textContent = `${following.displayName} · ${status}`;
        p.followStatus.setAttribute('aria-label', following.status === 'needs-match' ? '동기화 곡 선택' : '동기화 중지');
        p.followStatus.title = `${following.displayName} · ${status} · ${following.positionSynced ? '재생 위치 맞춤' : following.timingReason || '재생 위치 정보가 없거나 위치 맞춤을 지원하지 않아 곡과 재생 상태만 동기화해요.'}`;
      }
      if (own) {
        const capabilities = this.state.controls || {};
        const pending = this.pendingControls.filter(command => command.target === capabilities.sourceId);
        const available = pending[0]?.capabilities || capabilities;
        const intent = pending.findLast(command => ['play', 'pause'].includes(command.action))?.action;
        const feedback = this.controlFeedback && this.controlFeedback.target === capabilities.sourceId && this.controlFeedback.until > Date.now() ? this.controlFeedback : null;
        const controlPlaying = intent ? intent === 'play' : feedback ? feedback.state === 'playing' : playing;
        const buttons = p.controls.querySelectorAll('button');
        for (const button of buttons) {
          if (['play', 'pause'].includes(button.dataset.action)) {
            const action = controlPlaying ? 'pause' : 'play';
            if (button.dataset.action !== action) { button.dataset.action = action; button.innerHTML = icon(action); } button.setAttribute('aria-label', controlPlaying ? '일시정지' : '재생');
            button.disabled = !capabilities.connected || !available.play;
          } else button.disabled = !capabilities.connected || !available[button.dataset.action];
          button.title = button.disabled ? '음악 웹 플레이어 연결 필요 또는 사용할 수 없는 기능' : button.getAttribute('aria-label');
          const queued = pending.some(command => ['play', 'pause'].includes(button.dataset.action) ? ['play', 'pause'].includes(command.action) : command.action === button.dataset.action);
          button.setAttribute('aria-busy', String(queued));
        }
      }
      return p.row;
    }
    setState(state) {
      if (this.view.closed || this.destroyed) return;
      if (state.room?.id !== this.state.room?.id || state.self?.id !== this.state.self?.id) { this.clearReactions(); this.reactionSeen.clear(); this.closeSongMenu(false); }
      this.state = state || {}; const settings = state.settings || {};
      this.host.dataset.theme = this.surfaceTheme(settings);
      if (this.controlFeedback && state.self?.playback?.state === this.controlFeedback.state) this.controlFeedback = null;
      const active = state.active !== false && settings.overlayEnabled !== false && !this.doc.fullscreenElement;
      const minimized = Boolean(settings.overlayMinimized);
      this.stack.hidden = !active || minimized; this.orb.hidden = !active || !minimized;
      if (!active || minimized) { this.closeSongMenu(false); this.clearReactions(); return; }
      this.host.style.setProperty('--sf-available-height', `${Math.max(0, this.view.innerHeight - (this.playerClearance || 0) - (this.host.dataset.surface === 'floating' ? 76 : 48))}px`);
      const before = new Map([...this.rows].map(([id, p]) => [id, p.row.getBoundingClientRect()]));
      const own = state.self && (state.self.playback?.track || state.rooms?.length || state.room) ? state.self : null;
      const candidates = (state.members || []).filter(u => u.id !== state.self?.id &&
        (!settings.hideOfflineUsers || (state.connected && u.online)) &&
        (!settings.hideInactiveUsers || u.playback?.state === 'playing'))
        .sort((a, b) => (a.joinedAt - b.joinedAt) || a.id.localeCompare(b.id));
      const limit = Number.isInteger(settings.maxVisibleFriends) && settings.maxVisibleFriends > 0 ? Math.min(50, settings.maxVisibleFriends) : candidates.length;
      const members = candidates.slice(0, limit).reverse();
      const keep = new Set(members.map(u => u.id)); if (own) keep.add(own.id);
      if (this.menuContext) {
        const user = this.menuContext.userId === state.self?.id ? state.self : members.find(member => member.id === this.menuContext.userId);
        const item = this.menuContext.recommendation ? user?.recommendation?.item : user?.playback?.track;
        if (!user || item?.sourceUrl !== this.menuContext.url) this.closeSongMenu(false);
        else {
          this.menuContext.item = item;
          const fields = this.menuContext.kind === 'reaction' ? {
            '.song-menu-head strong': user.displayName,
            '.reaction-song': item?.title || '공개된 곡이 없어요.'
          } : {
            '.song-menu-head strong': item?.title,
            '.song-artist': item?.artist || '아티스트 정보 없음',
            '.song-album': item?.album || '앨범 정보 없음',
            '.song-album-artist': '앨범 아티스트: ' + (item?.albumArtist || '정보 없음')
          };
          for (const [selector, text] of Object.entries(fields)) {
            const node = this.songMenu.querySelector(selector);
            if (node && node.textContent !== text) node.textContent = text;
          }
          if (this.menuContext.kind === 'reaction') {
            this.songMenu.querySelectorAll('.emoji-choice').forEach(button => { button.disabled = !item || !state.connected || !state.room; });
            this.updateFollowButton(user);
          } else if (this.menuContext.kind === 'own-song') this.updateOwnSongMenu();
          else if (!item) this.closeSongMenu(false);
          else {
            this.songMenu.querySelector('.queue-next').disabled = this.queuePending || !this.canQueue(item);
            const reason = this.songMenu.querySelector('.queue-reason');
            reason.textContent = this.queueReason(item); reason.hidden = !reason.textContent;
          }
        }
      }
      for (const [id, p] of this.rows) if (!keep.has(id)) { p.row.remove(); this.rows.delete(id); }
      if (candidates.length > members.length) {
        if (!this.more) { this.more = this.el('button', 'more'); this.more.type = 'button'; this.more.addEventListener('click', () => this.action('settings', { tab: 'room' })); }
        this.more.textContent = `+${candidates.length - members.length}`; this.more.title = '방 참여자 모두 보기';
      } else this.more?.remove();
      const ordered = members.map(user => this.updateRow(user, false));
      this.friendList.hidden = !ordered.length;
      const layoutKey = ordered.map(node => node.dataset.userId || 'more').join(':') + `:${this.view.innerWidth}:${this.view.innerHeight}:${this.playerClearance || 0}`;
      const layoutChanged = layoutKey !== this.layoutKey; this.layoutKey = layoutKey;
      ordered.forEach((node, index) => {
        if (this.friendList.children[index] !== node) this.friendList.insertBefore(node, this.friendList.children[index] || null);
      });
      if (candidates.length > members.length && this.more.parentElement !== this.stack) this.stack.insertBefore(this.more, this.friendList);
      if (own) { const row = this.updateRow(own, true); if (row.parentElement !== this.stack) this.stack.append(row); }
      this.minimizeButton.hidden = !own && !members.length;
      if (this.songMenu && this.menuContext?.anchor) {
        const rect = this.menuContext.anchor.getBoundingClientRect(), bounds = this.songMenu.getBoundingClientRect();
        this.songMenu.style.left = `${Math.max(12, Math.min(this.view.innerWidth - bounds.width - 12, rect.right - bounds.width))}px`;
        this.songMenu.style.top = `${Math.max(12, Math.min(this.view.innerHeight - bounds.height - 12, rect.top - bounds.height - 8))}px`;
      }
      if (state.following?.error && state.following.errorId !== this.followErrorSeen && Date.now() - state.following.errorAt < 10_000) {
        this.followErrorSeen = state.following.errorId; this.toast(state.following.error);
      }
      if (!this.songMenu && !(this.view.matchMedia('(prefers-reduced-motion: reduce)')?.matches ?? true)) {
        for (const [id, p] of this.rows) {
          const previous = before.get(id); const next = p.row.getBoundingClientRect();
          if (!previous || !previous.height) p.row.animate([{ opacity: 0, transform: 'translateY(12px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
          else if (layoutChanged && (previous.y !== next.y || previous.x !== next.x)) {
            p.row.getAnimations().forEach(animation => animation.cancel()); p.row.animate([{ transform: `translate(${previous.x - next.x}px,${previous.y - next.y}px)` }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.9,.25,1.12)' });
          }
        }
      }
    }
    destroy() {
      this.destroyed = true;
      this.layoutObserver.disconnect(); this.playerResizeObserver?.disconnect();
      this.themeQuery?.removeEventListener('change', this.themeChanged);
      if (this.layoutFrame) this.view.cancelAnimationFrame(this.layoutFrame);
      this.view.clearTimeout(this.feedbackTimer);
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
      if (type === 'recommend-current') return request('RECOMMEND_CURRENT', payload);
      if (type === 'start-follow') return request('START_FOLLOW', payload);
      if (type === 'stop-follow') return request('STOP_FOLLOW', payload);
      if (type === 'select-follow-match') return request('SELECT_FOLLOW_MATCH', payload);
      if (type === 'retry-follow-match') return request('RETRY_FOLLOW_MATCH', payload);
      if (type === 'switch-room') return request('SWITCH_ROOM', payload);
      if (type === 'profile') return request('OPEN_SETTINGS', { profile: payload.userId });
      if (type === 'settings') return request('OPEN_SETTINGS', payload);
      if (type === 'control') return request('CONTROL', payload);
      if (type === 'minimize') return request('SET_OVERLAY_MINIMIZED', payload);
    } });
    chrome.runtime.onMessage.addListener(message => {
      if (message.type === 'OVERLAY_STATE') overlay.setState(message.data);
      if (message.type === 'REACTION_EVENTS') overlay.receiveReactions(message.events);
    });
    const refresh = () => request('GET_OVERLAY').then(state => overlay.setState(state)).catch(() => { overlay.setState({ ...overlay.state, active: false }); });
    document.addEventListener('visibilitychange', refresh); document.addEventListener('fullscreenchange', refresh);
    refresh();
  }
})();
