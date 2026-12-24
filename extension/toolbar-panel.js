// Serialized by scripting.executeScript into the tab's isolated world.
function mountPanel(url, nonce) {
  if (globalThis.sharflowerDismissPanel) {
    globalThis.sharflowerDismissPanel();
    // Toolbar clicks toggle. A direct profile request must always open its destination.
    if (!new URL(url).hash) return true;
  }
  if (!document.documentElement) return false;
  const host = document.createElement('div');
  host.style.cssText = `all:initial!important;position:fixed!important;top:12px!important;right:12px!important;
    width:min(400px,100vw - 24px)!important;height:min(600px,100dvh - 24px)!important;
    z-index:2147483647!important;display:block!important;border-radius:30px!important;
    overflow:hidden!important;backdrop-filter:blur(32px) saturate(155%)!important;
    box-shadow:0 16px 55px #0a10254d,0 3px 10px #10142729!important;transform-origin:top right!important`;
  const root = host.attachShadow({ mode: 'closed' });
  const frame = document.createElement('iframe');
  frame.title = 'Sharflower';
  frame.allow = 'clipboard-write';
  frame.style.cssText = 'display:block;width:100%;height:100%;border:0;color-scheme:normal';
  const { port1, port2 } = new MessageChannel();
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = { opacity: 0.4, transform: 'translateY(-8px) scale(.94)' };
  const full = { opacity: 1, transform: 'none' };
  function dismiss() {
    if (controller.signal.aborted) return;
    controller.abort();
    port1.close();
    delete globalThis.sharflowerDismissPanel;
    if (motion && !document.hidden) {
      host.animate([full, small], { duration: 145, easing: 'ease-in', fill: 'forwards' }).onfinish = () => host.remove();
    } else host.remove();
  }
  globalThis.sharflowerDismissPanel = dismiss;
  document.addEventListener('pointerdown', event => {
    if (!event.composedPath().includes(host)) dismiss();
  }, options);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') dismiss(); }, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) dismiss(); }, options);
  return new Promise(resolve => {
    const timer = setTimeout(() => { resolve(false); dismiss(); }, 9000);
    controller.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(true); });
    port1.onmessage = ({ data }) => {
      if (data?.title) { frame.title = data.title; return; }
      if (data === 'close') return dismiss();
      if (data === 'failed') { resolve(false); dismiss(); return; }
      if (data !== 'ready') return;
      clearTimeout(timer);
      if (motion) host.animate([small, full], { duration: 340, easing: 'cubic-bezier(.2,1.4,.32,1)' });
      frame.focus();
      resolve(true);
    };
    frame.addEventListener('load', () => {
      frame.contentWindow?.postMessage({ nonce }, new URL(url).origin, [port2]);
    }, { once: true });
    frame.src = url;
    root.append(frame);
    document.documentElement.append(host);
  });
}

export async function togglePanel(tabId, initialTab = 'room') {
  const path = initialTab === 'profile' ? 'panel.html#profile' : 'panel.html';
  const nonce = crypto.randomUUID();
  const key = 'panel:' + tabId;
  await chrome.storage.session.set({ [key]: { nonce, expires: Date.now() + 10000 } });
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId }, injectImmediately: true, func: mountPanel, args: [chrome.runtime.getURL(path), nonce]
    });
    return injection?.result === true;
  } catch { return false; }
}

// A public frame is inert until the isolated script passes a one-use challenge.
export async function authorizePanel(message, sender) {
  if (!sender.tab || !sender.frameId || !sender.documentId) return false;
  const key = 'panel:' + sender.tab.id;
  const grant = (await chrome.storage.session.get(key))[key];
  if (message.type !== 'PANEL_INIT') return grant?.documentId === sender.documentId;
  if (!grant?.nonce || grant.nonce !== message.nonce || Date.now() > grant.expires) return false;
  await chrome.storage.session.set({ [key]: { documentId: sender.documentId } });
  return true;
}
