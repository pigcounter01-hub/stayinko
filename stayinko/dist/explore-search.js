import {communityCategories,communityPostKind,communityPostUrl} from './community-layout.js';
import {createDataClient} from './auth.js';
import {phrase} from './language.js';

export async function mountExploreSearch(container,language) {
  const t = text => phrase(text,language);
  const status = container.querySelector('[data-explore-status]');
  const housing = [...container.querySelector('[data-search-housing]').children];
  const client = await createDataClient();
  if (!client) {
    status.textContent = t('Connect a local database to search community posts, members and challenges.');
    return;
  }
  const params = new URLSearchParams(location.search);
  const query = client.rpc('search_stayinko',{
    p_term:params.get('keyword') || '',
    p_category:params.get('category') || null,
    p_city:params.get('city') || null,
    p_interest:params.get('interest') || null,
    p_oldest:params.get('sort') === 'oldest',
  }).abortSignal(AbortSignal.timeout(7000));
  const meetupQuery = client.rpc('search_meetups',{
    p_term:params.get('keyword') || '',p_city:params.get('city') || null,
  }).abortSignal(AbortSignal.timeout(7000));
  const [{data,error},meetups] = await Promise.all([query,meetupQuery]);
  if (error) throw error;
  data.meetups = meetups.data;
  const groups = [
    ['posts','Posts and rooms',item=>[item.subject || t(item.category),item.snippet,communityPostUrl(item)]],
    ['members','Members',item=>[item.nickname,[item.city,item.country].filter(Boolean).join(', '),'/profile/?member='+encodeURIComponent(item.nickname)]],
    ['meetups','Meetups',item=>[item.title,item.city,'/meetups/?id='+encodeURIComponent(item.id)]],
    ['challenges','Challenges',item=>[item.title,item.daily_goal,'/challenges/?id='+encodeURIComponent(item.id)]],
  ];
  for (const [key,heading,describe] of groups) {
    const section = document.createElement('section');
    const title = document.createElement('h2');
    title.textContent = t(heading);
    section.append(title);
    if (!data[key]?.length && !(key === 'posts' && housing.length)) {
      const empty = document.createElement('p');
      empty.textContent = t(data[key] ? 'No results.' : 'Results unavailable.');
      section.append(empty);
    } else {
      const list = document.createElement('ul');
      for (const row of data[key] || []) {
        const item = document.createElement('li');
        const link = document.createElement('a');
        const [label,description,href] = describe(row);
        link.href = href;
        link.textContent = label;
        if (key === 'posts') {
          const [group,kind] = communityPostKind(row);
          const badge = document.createElement('strong');
          badge.className = 'chip';
          badge.textContent = t(communityCategories[group])+' · '+t(kind);
          const meta = document.createElement('p');
          meta.className = 'post-meta';
          meta.append(badge);
          item.append(meta);
        }
        item.append(link);
        if (description) {
          const copy = document.createElement('p');
          copy.textContent = description;
          item.append(copy);
        }
        list.append(item);
      }
      if (key === 'posts') list.append(...housing);
      section.append(list);
    }
    container.append(section);
  }
  status.textContent = '';
}
