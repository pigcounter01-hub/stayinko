import {createDataClient} from './auth.js';
import {phrase} from './language.js';

export async function mountDiscoverySuggestions(container,language) {
  const client = await createDataClient();
  if (!client) return;
  const {data:{session},error} = await client.auth.getSession();
  if (error || !session) return;
  const t = text=>phrase(text,language);
  const {data,error:requestError} = await client.rpc('my_discovery_suggestions').abortSignal(AbortSignal.timeout(5000));
  if (requestError) return;
  const heading = document.createElement('h2');
  heading.textContent = t('Suggested for you');
  container.append(heading);
  if (!data.members.length && !data.meetups.length) {
    const notice = document.createElement('p');
    notice.textContent = t('Add a city and interests to see more relevant suggestions.');
    const profile = document.createElement('a');
    profile.href = '/profile/';
    profile.textContent = t('Profile settings');
    container.append(notice,profile);
  }
  for (const [label,rows] of [[t('Members'),data.members],[t('Meetups'),data.meetups]]) {
    if (!rows.length) continue;
    const title = document.createElement('h3');
    title.textContent = label;
    const list = document.createElement('ul');
    for (const row of rows) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = row.nickname ? '/profile/?member='+encodeURIComponent(row.nickname) : '/meetups/?id='+encodeURIComponent(row.id);
      link.textContent = row.nickname || row.title;
      const topics = row.topics || (row.match_topic ? [row.match_topic] : []);
      const reasons = [];
      if (row.same_city) reasons.push(t('Same city'));
      if (topics.length) reasons.push(t('Shared interests')+' '+topics.map(t).join(', '));
      item.append(link,' · '+reasons.join(' · '));
      list.append(item);
    }
    container.append(title,list);
  }
  container.hidden = false;
}
