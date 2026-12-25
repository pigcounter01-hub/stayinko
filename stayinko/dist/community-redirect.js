// 옛 주소(/help/ 등)를 커뮤니티로, /housing/은 룸으로 보낸다. GitHub Pages 하위 경로
// (/stayinko/)에서도 동작하게 기준 경로를 먼저 뺀다.
// 규칙은 base-path.js detectBasePath와 같다.
(function () {
  var p = location.pathname, base = '';
  if (/(^|\.)github\.io$/i.test(location.hostname)) {
    var first = p.split('/').filter(Boolean)[0];
    if (first) base = '/' + first;
  } else if (p === '/stayinko' || p.indexOf('/stayinko/') === 0) base = '/stayinko';
  var legacyPath = (base && p.indexOf(base) === 0 ? p.slice(base.length) : p).replace(/\/$/, '');
  var query = new URLSearchParams(location.search);
  if (legacyPath === '/write') query.set('compose', '1');
  else query.set('cat', legacyPath === '/help' ? 'help' : legacyPath === '/housing' ? 'room' : 'all');
  location.replace(base + (legacyPath === '/housing' ? '/room/?' : '/community/?') + query + location.hash);
})();
