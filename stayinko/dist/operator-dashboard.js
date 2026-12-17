import {phrase} from './language.js';

// 운영자 화면은 한국어로 고정되지만, 문구는 영어 원문 + 한국어 번역 쌍으로 둔다.
const t = english => phrase(english,'ko');

const queues = [
  {
    key:'room_reviews',
    label:'Room evidence reviews',
    empty:'No room posts are waiting for evidence review.',
    waiting:'Room posts waiting for evidence review',
    href:'/operator/?queue=room-reviews',
    symbol:'▣',
  },
  {
    key:'reports',
    label:'Reports',
    empty:'No reports are waiting.',
    waiting:'Reports waiting for review',
    href:'/operator/?queue=reports',
    symbol:'⚑',
  },
  {
    key:'housing_reviews',
    label:'Host listing reviews',
    empty:'No host listings are waiting for review.',
    waiting:'Host listings waiting for review',
    href:'/operator/?queue=reviews',
    symbol:'⌂',
  },
  {
    key:'deletion_requests',
    label:'Account deletion requests',
    empty:'No account deletion requests are waiting.',
    waiting:'Account deletion requests waiting',
    href:'/operator/?queue=deletions',
    symbol:'↳',
  },
];

export async function mountOperatorDashboard(container,client,status) {
  const heading = document.createElement('h2');
  heading.textContent = t('Work queues');
  const grid = document.createElement('div');
  grid.className = 'operator-stat-grid';
  container.replaceChildren(heading,grid);
  await load();

  async function load() {
    status.textContent = t('Loading work queues…');
    grid.replaceChildren();
    const {data,error} = await client.rpc('operator_queue_summary');
    if (error) {
      status.textContent = error.code === '42501'
        ? t('Operator access is required.')
        : t('Could not load work queues. Please try again.');
      const retry = document.createElement('button');
      retry.className = 'button outline';
      retry.type = 'button';
      retry.textContent = t('Try again');
      retry.addEventListener('click',load);
      grid.append(retry);
      return;
    }
    const summary = Array.isArray(data) ? data[0] : data;
    status.textContent = '';
    grid.replaceChildren(...queues.map(queue => card(queue,summary || {})));
  }

  function card(queue,summary) {
    const count = Number(summary[queue.key]) || 0;
    const link = document.createElement('a');
    link.className = 'card operator-stat';
    link.href = queue.href;
    const label = document.createElement('span');
    label.className = 'operator-stat-label';
    const icon = document.createElement('span');
    icon.textContent = queue.symbol;
    icon.setAttribute('aria-hidden','true');
    label.append(t(queue.label),icon);
    const value = document.createElement('strong');
    value.textContent = count.toLocaleString('ko-KR');
    const note = document.createElement('small');
    if (queue.key === 'reports' && count > 0) {
      const priority = Number(summary.priority_reports) || 0;
      note.textContent = t('Priority reports')+': '+priority.toLocaleString('ko-KR');
    } else {
      note.textContent = t(count > 0 ? queue.waiting : queue.empty);
    }
    link.append(label,value,note);
    return link;
  }
}
