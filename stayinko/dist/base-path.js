// GitHub Pages 프로젝트 사이트(https://pigcounter01-hub.github.io/stayinko/)처럼
// 하위 경로에 배포돼도, 루트 도메인에 배포돼도 같은 코드가 동작하게 한다.
// 앱 코드는 루트 기준 절대 경로(/community/ 등)를 그대로 쓰고, 여기서
// 배포 기준 경로를 붙인다. index.html 인라인 스크립트도 같은 규칙으로
// <base>를 정하므로 규칙을 바꿀 때는 양쪽을 함께 바꾼다.

export function detectBasePath(hostname = '', pathname = '/') {
  // GitHub Pages 프로젝트 사이트는 첫 경로 조각이 저장소 이름이다.
  if (/(^|\.)github\.io$/i.test(hostname)) {
    const first = pathname.split('/').filter(Boolean)[0];
    return first ? `/${first}` : '';
  }
  // 로컬·미리보기에서 /stayinko/ 하위 경로로 확인할 때도 같은 기준을 쓴다.
  if (pathname === '/stayinko' || pathname.startsWith('/stayinko/')) return '/stayinko';
  return '';
}

export const BASE_PATH = typeof location === 'undefined'
  ? ''
  : (globalThis.__STAYINKO_BASE__ ?? detectBasePath(location.hostname, location.pathname));

export function withBase(path, base = BASE_PATH) {
  if (!base || typeof path !== 'string') return path;
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  if (path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`) || path.startsWith(`${base}#`)) return path;
  return base + path;
}

export function stripBase(pathname, base = BASE_PATH) {
  if (!base) return pathname || '/';
  if (pathname === base) return '/';
  if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length) || '/';
  return pathname || '/';
}

const REWRITE_SELECTOR = 'a[href],link[href],img[src],source[src],video[src],video[poster],form[action]';
const REWRITE_ATTRS = ['href', 'src', 'poster', 'action'];

function rewriteElement(element) {
  for (const attr of REWRITE_ATTRS) {
    const value = element.getAttribute?.(attr);
    if (value) {
      const next = withBase(value);
      if (next !== value) element.setAttribute(attr, next);
    }
  }
}

function rewriteTree(root) {
  if (root.nodeType !== 1) return;
  if (root.matches?.(REWRITE_SELECTOR)) rewriteElement(root);
  for (const element of root.querySelectorAll?.(REWRITE_SELECTOR) || []) rewriteElement(element);
}

let installed = false;

// 정적 HTML과 이후 innerHTML로 들어오는 링크·이미지의 절대 경로에
// 기준 경로를 붙이고, history 이동 주소도 같은 기준으로 맞춘다.
export function installBasePath() {
  if (installed || !BASE_PATH || typeof document === 'undefined') return;
  installed = true;
  rewriteTree(document.documentElement);
  const observer = new MutationObserver(mutations => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') rewriteElement(mutation.target);
      for (const node of mutation.addedNodes) rewriteTree(node);
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: REWRITE_ATTRS,
  });
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method].bind(history);
    history[method] = (state, title, url) => original(state, title, typeof url === 'string' ? withBase(url) : url);
  }
}
