import { togglePanel } from './toolbar-panel.js';

// activeTab also works before the user grants persistent overlay access.
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
if (/^https?:/.test(tab?.url) && await togglePanel(tab.id).catch(() => false)) {
  window.close();
} else {
  delete document.body.dataset.opening;
  await import('./settings.js');
}
