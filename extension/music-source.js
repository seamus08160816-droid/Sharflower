(() => {
  if (globalThis.__sharflowerSource) return;
  globalThis.__sharflowerSource = true;
  let metadata = null; let sequence = 0; let pending; let media; let lastState = ''; let commandBusy = false;
  const commands = new Set();
  const bar = () => document.querySelector('ytmusic-player-bar');
  function buttons() {
    const root = bar();
    return { play: root?.querySelector('#play-pause-button'),
      previous: root?.querySelector('.previous-button, #previous-button'),
      next: root?.querySelector('.next-button, #next-button') };
  }
  const usable = node => Boolean(node && !node.disabled && node.getAttribute('aria-disabled') !== 'true');
  function read() {
    const root = bar(); const video = document.querySelector('video, audio'); const controls = buttons();
    const ad = Boolean(document.querySelector('.ad-showing, .ad-interrupting'));
    const anchor = root?.querySelector('a[href*="watch?v="]');
    let id = metadata?.id;
    if (!/^[\w-]{11}$/.test(id || '')) {
      try { id = new URL(anchor?.href || location.href).searchParams.get('v'); } catch { id = null; }
    }
    const title = metadata?.title || root?.querySelector('.title')?.textContent?.trim();
    const artist = metadata?.artist || root?.querySelector('.byline')?.textContent?.trim() || '';
    const cover = root?.querySelector('img.image, .thumbnail img, img#img')?.src || '';
    const track = title && /^[\w-]{11}$/.test(id || '') && !ad ? { type: 'track', title, artist,
      sourceUrl: `https://music.youtube.com/watch?v=${id}`, coverUrl: cover } : null;
    const state = !video || ad ? 'unknown' : video.ended ? 'stopped' : video.paused ? 'paused' : video.readyState < 3 ? 'unknown' : track ? 'playing' : 'unknown';
    return { track, state, capabilities: { play: usable(controls.play), previous: usable(controls.previous), next: usable(controls.next) } };
  }
  async function report(force = false) {
    const data = read(); const encoded = JSON.stringify(data);
    if (!force && encoded === lastState) return;
    lastState = encoded;
    try { await chrome.runtime.sendMessage({ type: 'SOURCE_REPORT', data: { ...data, sequence: ++sequence } }); }
    catch { /* Extension reload or worker restart is recovered by the next heartbeat. */ }
  }
  function schedule() { clearTimeout(pending); pending = setTimeout(() => report(), 180); }
  function attachMedia() {
    const next = document.querySelector('video, audio');
    if (media === next) return;
    if (media) for (const event of ['playing', 'pause', 'ended', 'waiting', 'loadedmetadata', 'emptied']) media.removeEventListener(event, schedule);
    media = next;
    if (media) for (const event of ['playing', 'pause', 'ended', 'waiting', 'loadedmetadata', 'emptied']) media.addEventListener(event, schedule);
  }
  document.addEventListener('sharflower:metadata', event => {
    try {
      if (typeof event.detail !== 'string' || event.detail.length > 4096) return;
      const value = JSON.parse(event.detail);
      metadata = value && /^[\w-]{11}$/.test(value.id) ? { id: value.id, title: String(value.title || '').slice(0, 200), artist: String(value.artist || '').slice(0, 200) } : null;
      schedule();
    } catch { /* Invalid page metadata is ignored. */ }
  });
  new MutationObserver(() => { attachMedia(); schedule(); }).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(() => { attachMedia(); report(true); }, 15_000);
  attachMedia(); report(true);
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'SOURCE_REFRESH') {
      report(true).then(() => respond({ ok: true }));
      return true;
    }
    if (message.type !== 'SOURCE_CONTROL') return;
    (async () => {
      if (commandBusy || commands.has(message.commandId)) throw new Error('이전 명령을 처리하고 있습니다.');
      const current = read();
      const originalPosition = document.querySelector('video, audio')?.currentTime || 0;
      if (message.expectedUrl && current.track?.sourceUrl !== message.expectedUrl) throw new Error('곡이 변경되었습니다. 다시 눌러 주세요.');
      if (!['previous', 'next', 'play', 'pause'].includes(message.action)) throw new Error('지원하지 않는 제어입니다.');
      const button = buttons()[['play', 'pause'].includes(message.action) ? 'play' : message.action];
      if (!usable(button)) throw new Error('현재 사용할 수 없는 기능입니다.');
      commands.add(message.commandId); if (commands.size > 100) commands.delete(commands.values().next().value);
      commandBusy = true;
      try {
        const already = message.action === 'play' && current.state === 'playing' || message.action === 'pause' && current.state === 'paused';
        if (!already) button.click();
        const until = Date.now() + 2400;
        while (Date.now() < until) {
          await new Promise(resolve => setTimeout(resolve, 100));
          const next = read();
          const restarted = message.action === 'previous' && originalPosition > 1 &&
            (document.querySelector('video, audio')?.currentTime || 0) < originalPosition - .5;
          const success = message.action === 'play' ? next.state === 'playing' : message.action === 'pause' ? next.state === 'paused' : restarted || next.track?.sourceUrl && next.track.sourceUrl !== current.track?.sourceUrl;
          if (success) { await report(true); return { ok: true }; }
        }
        await report(true); throw new Error('원본 플레이어에서 상태를 확인해 주세요.');
      } finally { commandBusy = false; }
    })().then(respond).catch(error => respond({ ok: false, error: error.message }));
    return true;
  });
})();
