// 오프라인·오류 안내: 연결 상태 배너와 쉬운 오류 문구.
// 서버 원문 오류는 그대로 노출하지 않고, 종류별로 안내한다.
// 세션 만료와 네트워크 오류를 구분해 사용자가 다음 행동을 알 수 있게 한다.

export const OFFLINE_MESSAGE = 'You are offline. Check your connection and try again.';
export const RECONNECTED_MESSAGE = 'Back online.';
export const SESSION_MESSAGE = 'Your session has expired. Log in again to continue.';
export const RATE_MESSAGE = 'Too many requests. Please wait a few minutes and try again.';
export const SERVER_MESSAGE = 'Something went wrong on our side. Please try again.';
export const SLOW_MESSAGE = 'The connection is taking too long. Please try again.';

// 스팸·도배 방지(서버 PT429) 안내. detail이 없는 옛 서버 응답도
// 종류별 짧은 시간 안내로 폴백해 마이그레이션 전에도 깨지지 않는다.
const SPAM_MESSAGES = {
  post: {
    short: 'You’ve posted several times recently. Wait a few minutes and try again.',
    daily: 'You’ve reached today’s post limit. Please try again later.',
    duplicate: 'This looks like the same post as a recent one. Please wait before posting it again.',
  },
  reply: {
    short: 'You’ve replied several times recently. Wait a few minutes and try again.',
    daily: 'You’ve reached today’s reply limit. Please try again later.',
    duplicate: 'This looks like the same reply as a recent one. Please wait before posting it again.',
  },
  message: {
    short: 'You’ve sent several messages recently. Wait a few minutes and try again.',
    daily: 'You’ve reached today’s message limit. Please try again later.',
    duplicate: 'You’ve sent several messages recently. Wait a few minutes and try again.',
  },
  report: {
    short: 'You’ve sent several reports recently. Wait before trying again.',
    daily: 'You’ve reached today’s report limit. Please try again later.',
    duplicate: 'You’ve sent several reports recently. Wait before trying again.',
  },
};

export function spamGuardMessage(error,kind = 'post') {
  if (String(error?.code ?? '') !== 'PT429') return null;
  const messages = SPAM_MESSAGES[kind] || SPAM_MESSAGES.post;
  const detail = String(error?.details ?? error?.detail ?? '');
  if (detail.endsWith('_daily_limit')) return messages.daily;
  if (detail.endsWith('_duplicate')) return messages.duplicate;
  return messages.short;
}

// 이미 쉬운 문구로 만든 오류만 그대로 보여준다. 그 외 원문은 숨긴다.
const FRIENDLY_PREFIXES = [
  'Could not','Remove contact','Advance payment requests','Complete the required','Add text','Verify your email',
  'Log in to','You’ve posted','You’ve replied','You’ve sent several',
  'You’ve reached','This looks like','Your reply','Your reaction',
  'This conversation','This post','Choose a category','Use a link','Attach a lease',
  'Room posts accept','Post unavailable','Wait a few','Please wait','Check your email',
  'Your writing','New messages are disabled','This content is no longer',
  'Publishing is unavailable','Your room post is saved privately','Choose up to five',
  'Add up to','Each photo','Each video','Videos must be','Choose JPG',
  'Enter the registration number','A photo could not be uploaded',
  'Listing saved privately','Reaction saved',
];

export function classifyError(error,online = true) {
  if (!online) return 'offline';
  const code = String(error?.code ?? error?.status ?? '');
  const message = String(error?.message ?? error ?? '').toLowerCase();
  if (code === '401' || code === 'PGRST301' || message.includes('jwt')
      || message.includes('session') && (message.includes('expired') || message.includes('missing'))
      || message.includes('refresh token')) return 'session';
  if (code === '429' || code === 'PT429' || message.includes('rate limit')) return 'rate';
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError'
      || message.includes('timed out') || message.includes('timeout')) return 'slow';
  if (error instanceof TypeError || message.includes('failed to fetch')
      || message.includes('network') || /\bload failed\b/.test(message)) return 'offline';
  if (/^5\d\d$/.test(code)) return 'server';
  return 'unknown';
}

export function friendlyError(error,t = text => text,online = true) {
  const kind = classifyError(error,online);
  if (kind === 'offline') return t(OFFLINE_MESSAGE);
  if (kind === 'session') return t(SESSION_MESSAGE);
  if (kind === 'rate') return t(RATE_MESSAGE);
  if (kind === 'slow') return t(SLOW_MESSAGE);
  if (kind === 'server') return t(SERVER_MESSAGE);
  const message = String(error?.message ?? '').trim();
  if (message && message.length <= 160
      && FRIENDLY_PREFIXES.some(prefix => message.startsWith(prefix))) return t(message);
  return t(SERVER_MESSAGE);
}

// 제출 가드: 오프라인이면 입력 내용을 지우지 않고 안내만 하고,
// 이미 제출 중이면 중복 제출을 막는다.
export function guardSubmit(form,output,t = text => text,online = true) {
  if (form.dataset.submitting === '1') return false;
  if (!online) {
    if (output) output.textContent = t(OFFLINE_MESSAGE);
    return false;
  }
  form.dataset.submitting = '1';
  return true;
}

export function releaseSubmit(form) {
  delete form.dataset.submitting;
}

// 상단 연결 배너. 끊기면 보이고, 다시 연결되면 잠시 알린 뒤 사라지며
// onReconnect로 필요한 화면 새로고침을 맡긴다.
export function mountConnectionBanner({t = text => text,onReconnect} = {}) {
  if (typeof document === 'undefined') return null;
  if (document.querySelector('[data-connection-banner]')) return null;
  const banner = document.createElement('div');
  banner.className = 'connection-banner';
  banner.dataset.connectionBanner = '';
  banner.setAttribute('role','status');
  banner.setAttribute('aria-live','polite');
  banner.hidden = true;
  document.body.prepend(banner);
  let wasOffline = false;
  let hideTimer;
  const showOffline = () => {
    wasOffline = true;
    clearTimeout(hideTimer);
    banner.textContent = t(OFFLINE_MESSAGE);
    banner.classList.add('is-offline');
    banner.hidden = false;
  };
  const showOnline = () => {
    if (!wasOffline) return;
    wasOffline = false;
    banner.textContent = t(RECONNECTED_MESSAGE);
    banner.classList.remove('is-offline');
    banner.hidden = false;
    hideTimer = setTimeout(() => { banner.hidden = true; },3000);
    onReconnect?.();
  };
  window.addEventListener('offline',showOffline);
  window.addEventListener('online',showOnline);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) showOffline();
  return {
    banner,
    destroy() {
      window.removeEventListener('offline',showOffline);
      window.removeEventListener('online',showOnline);
      clearTimeout(hideTimer);
      banner.remove();
    },
  };
}
