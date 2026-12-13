const legacyPath = location.pathname.replace(/\/$/,'');
const query = new URLSearchParams(location.search);
if (legacyPath === '/write') query.set('compose','1');
else query.set('cat',legacyPath === '/help' ? 'help' : 'housing');
location.replace('/community/?'+query+location.hash);
