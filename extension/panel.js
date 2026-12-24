window.addEventListener('message', async event => {
  const [port] = event.ports;
  if (event.source !== parent || !port || typeof event.data?.nonce !== 'string') return;
  try {
    const result = await chrome.runtime.sendMessage({ type: 'PANEL_INIT', nonce: event.data.nonce });
    if (!result?.ok) throw new Error('패널을 열 수 없습니다.');
    await import('./settings.js');
  } catch {
    port.postMessage('failed');
    return;
  }
  const close = () => port.postMessage('close');
  document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  document.addEventListener('dismiss-panel', close);
  const title = () => port.postMessage({ title: document.title });
  new MutationObserver(title).observe(document.querySelector('title'), { childList:true });
  title();
  port.postMessage('ready');
});
