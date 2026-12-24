import { SpotifyClient } from './spotify-client.js';
import { AppleMusicApp } from './apple-music-app.js';
import { AtelierApp } from './atelier-app.js';

// Credentials stay in trusted local storage. view() is the only UI-facing representation.
export class AppPlayers {
  constructor({ chrome, onSource, onChange = () => {}, fetch = globalThis.fetch }) {
    Object.assign(this, { chrome, onSource, onChange });
    this.spotify = new SpotifyClient({ storage: chrome.storage.local,
      identity: { getRedirectURL: path => `https://${chrome.runtime.id || new URL(chrome.runtime.getURL('')).hostname}.chromiumapp.org/${path}`,
        launchWebAuthFlow: options => chrome.identity.launchWebAuthFlow(options) }, fetch });
    this.apple = new AppleMusicApp({ runtime: chrome.runtime, fetch });
    this.atelier = new AtelierApp({ runtime: chrome.runtime });
    this.options = { appleEnabled: false, appleCountry: 'kr', atelierEnabled: false };
    this.status = { spotify: '', apple: '', atelier: '' }; this.generations = { spotify: 0, apple: 0, atelier: 0 }; this.busy = {}; this.timers = {};
  }
  async init() {
    await this.spotify.init();
    const saved = await this.chrome.storage.local.get('appPlayers');
    this.options = { ...this.options, ...saved.appPlayers };
    for (const provider of ['spotify', 'apple', 'atelier']) this.poll(provider).catch(() => {});
  }
  view() { return { atelier: { enabled: this.options.atelierEnabled, detail: this.status.atelier, reloadRequired: this.atelier.reloadRequired, extensionId: this.chrome.runtime.id || new URL(this.chrome.runtime.getURL('')).hostname }, spotify: { ...this.spotify.view(), detail: this.status.spotify },
    apple: { enabled: this.options.appleEnabled, country: this.options.appleCountry, detail: this.status.apple, extensionId: this.chrome.runtime.id || new URL(this.chrome.runtime.getURL('')).hostname } }; }
  enabled(provider) { return provider === 'spotify' ? this.spotify.view().authorized : provider === 'atelier' ? this.options.atelierEnabled : this.options.appleEnabled; }
  async allowed(provider) {
    if (provider === 'atelier') return this.chrome.permissions.contains({ permissions: ['nativeMessaging'] });
    return this.chrome.permissions.contains(provider === 'spotify' ? { permissions: ['identity'], origins: ['https://accounts.spotify.com/*', 'https://api.spotify.com/*'] } :
      { permissions: ['nativeMessaging'], origins: ['https://itunes.apple.com/*'] });
  }
  async poll(provider) {
    clearTimeout(this.timers[provider]);
    if (!this.enabled(provider) || this.busy[provider] || provider === 'apple' && this.appleDenied) return;
    const generation = this.generations[provider]; this.busy[provider] = true;
    try {
      if (!await this.allowed(provider)) throw new Error('앱 연동 권한을 다시 허용해 주세요.');
      let source, detail;
      if (provider === 'spotify') {
        source = await this.spotify.read();
        detail = source ? `${source.label}${source.state === 'unknown' ? ' · 공유할 수 없는 음악' : ''}` : 'Spotify에서 음악을 재생해 주세요. 비공개 세션은 공유하지 않아요.';
      } else if (provider === 'atelier') ({ source, detail } = await this.atelier.read());
      else ({ source, detail } = await this.apple.read(this.options.appleCountry));
      if (generation !== this.generations[provider] || !this.enabled(provider)) return;
      this.status[provider] = detail;
      if (provider !== 'atelier' || this.atelier.shouldPublish(source)) await this.onSource(provider, source);
    } catch (error) {
      if (generation !== this.generations[provider]) return;
      if (provider === 'apple' && error.permissionDenied) this.appleDenied = true;
      this.status[provider] = error.message;
      await this.onSource(provider, null);
    } finally {
      this.busy[provider] = false;
      if (generation === this.generations[provider]) {
        this.onChange();
        if (this.enabled(provider) && !(provider === 'apple' && this.appleDenied)) {
          const delay = provider === 'atelier' ? 1000 : provider === 'spotify' ? Math.max(5000, this.spotify.cooldown - Date.now()) : this.status.apple?.includes('설치') ? 30_000 : 5000;
          this.timers[provider] = setTimeout(() => this.poll(provider).catch(() => {}), delay);
        }
      } else if (this.enabled(provider)) this.poll(provider).catch(() => {});
    }
  }
  async handle(type, message) {
    const provider = type.startsWith('SPOTIFY_') ? 'spotify' : type.startsWith('ATELIER_') ? 'atelier' : 'apple';
    if (type === 'SPOTIFY_CONFIGURE') {
      this.generations.spotify++; await this.spotify.configure(message.clientId); this.status.spotify = ''; await this.onSource('spotify', null);
    } else if (type === 'SPOTIFY_CONNECT') {
      if (!await this.allowed('spotify')) throw new Error('Spotify 연동 권한을 허용해 주세요.');
      await this.spotify.connect(); this.generations.spotify++;
    } else if (type === 'SPOTIFY_DISCONNECT') {
      this.generations.spotify++; await this.spotify.disconnect(); this.status.spotify = ''; await this.onSource('spotify', null);
    } else if (type === 'ATELIER_APP_CONNECT') {
      if (!await this.allowed('atelier')) throw new Error('atelier 연결 권한을 허용해 주세요.');
      this.generations.atelier++; this.options.atelierEnabled = true;
      await this.chrome.storage.local.set({ appPlayers: this.options });
    } else if (type === 'ATELIER_APP_DISCONNECT') {
      this.generations.atelier++; this.options.atelierEnabled = false; this.atelier.close(); this.status.atelier = '';
      await this.chrome.storage.local.set({ appPlayers: this.options }); await this.onSource('atelier', null);
    } else if (type === 'APPLE_APP_CONNECT') {
      if (!await this.allowed('apple')) throw new Error('Apple Music 연동 권한을 허용해 주세요.');
      const country = String(message.country || 'kr').toLowerCase();
      if (!/^[a-z]{2}$/.test(country)) throw new Error('국가 코드를 두 글자로 입력해 주세요. 예: kr, us');
      this.generations.apple++; this.appleDenied = false; this.options = { ...this.options, appleEnabled: true, appleCountry: country };
      await this.chrome.storage.local.set({ appPlayers: this.options });
    } else if (type === 'APPLE_APP_DISCONNECT') {
      this.generations.apple++; this.options.appleEnabled = false; this.apple.close(); this.status.apple = '';
      await this.chrome.storage.local.set({ appPlayers: this.options }); await this.onSource('apple', null);
    } else throw new Error('지원하지 않는 앱 연동 요청입니다.');
    await this.poll(provider); this.onChange();
  }
  async control(source, action, signal) {
    const result = source.provider === 'atelier' ? await this.atelier.control(action, source, signal) : source.provider === 'spotify' ? await this.spotify.control(action, source.documentId, signal) : await this.apple.control(action, source, signal);
    this.poll(source.provider === 'atelier' ? 'atelier' : source.provider === 'spotify' ? 'spotify' : 'apple').catch(() => {}); return result;
  }
  async queue(source, item) {
    if (source.provider !== 'spotify') throw new Error(source.queueReason);
    await this.spotify.queue(item, source.documentId);
  }
  async follow(source, job) {
    if (source.provider !== 'spotify') throw new Error(source.provider === 'atelier' ? 'atelier 로컬 곡 동기화는 지원되지 않아요.' : 'Apple Music 앱의 곡 동기화는 지원되지 않아요.');
    return this.spotify.follow(job.track, job.state, source.documentId, job.controller.signal, job.timing);
  }
  async search(source, job) {
    if (source.provider !== 'spotify') throw new Error('이 앱에서는 다른 플랫폼의 곡을 찾을 수 없어요.');
    return this.spotify.search(job.query || job.track, job.controller.signal);
  }
  async focus(source) {
    if (source.provider === 'atelier') return this.atelier.focus(source);
    if (source.provider === 'apple-music') return this.apple.focus(source);
    // Spotify Connect may be playing on a phone or another computer. Never claim to focus that device.
    throw new Error('Spotify의 현재 재생 기기는 직접 열어 주세요. 다른 기기에서 재생 중일 수도 있어요.');
  }
}
