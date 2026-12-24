import './i18n.js';

const { language, t } = SharflowerI18n.create();
document.documentElement.lang = language;
document.querySelector('h1').textContent = t('다른 웹사이트에서도 음악을 볼까요?');
document.querySelector('#intro').textContent = t('모든 Chrome 창의 일반 웹페이지 오른쪽 아래에 친구들의 음악을 표시하려면 모든 사이트에 대한 접근을 허용해 주세요.');
document.querySelector('#later').textContent = t('건너뛰어도 지원하는 음악 사이트에서는 사용할 수 있어요. 나중에 설정에서 허용할 수 있습니다.');
const allow = document.querySelector('#allow');
const skip = document.querySelector('#skip');
const proceed = () => location.replace('settings.html');
allow.textContent = t('웹사이트 표시 허용');
skip.textContent = t('나중에');
skip.onclick = proceed;
allow.onclick = async () => {
  allow.disabled = skip.disabled = true;
  try {
    // The worker's permissions.onAdded listener registers and injects the overlay.
    if (await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] })) return proceed();
    document.querySelector('[role=status]').textContent = t('허용된 웹사이트에서만 표시할 수 있어요.');
  } catch {
    document.querySelector('[role=status]').textContent = t('잠시 후 다시 시도해 주세요.');
  }
  skip.textContent = t('계속하기');
  allow.disabled = skip.disabled = false;
  skip.focus();
};
