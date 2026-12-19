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
  const statsHeading = document.createElement('h2');
  statsHeading.textContent = t('Recent activity');
  const statsGrid = document.createElement('div');
  statsGrid.className = 'operator-stat-grid';
  container.replaceChildren(heading,grid,statsHeading,statsGrid);
  await Promise.all([load(),loadStats()]);

  async function loadStats() {
    const {data,error} = await client.rpc('operator_stats');
    if (error) {
      const note = document.createElement('p');
      note.textContent = t('Could not load recent activity.');
      statsGrid.replaceChildren(note);
      return;
    }
    const stats = Array.isArray(data) ? data[0] : data;
    const rows = [
      ['New members','signups_7d','signups_30d'],
      ['Room posts','room_posts_7d','room_posts_30d'],
      ['Help posts','help_posts_7d','help_posts_30d'],
      ['Community posts','community_posts_7d','community_posts_30d'],
      ['Reports received','reports_7d','reports_30d'],
    ];
    const cards = rows.map(([label,key7,key30]) => statCard(label,stats?.[key7],stats?.[key30]));
    const evidence = document.createElement('div');
    evidence.className = 'card operator-stat';
    const evidenceLabel = document.createElement('span');
    evidenceLabel.className = 'operator-stat-label';
    evidenceLabel.textContent = t('Evidence waiting');
    const evidenceValue = document.createElement('strong');
    evidenceValue.textContent = (Number(stats?.evidence_pending) || 0).toLocaleString('ko-KR');
    evidence.append(evidenceLabel,evidenceValue);
    cards.push(evidence);
    statsGrid.replaceChildren(...cards);
  }

  function statCard(label,value7,value30) {
    const card = document.createElement('div');
    card.className = 'card operator-stat';
    const headingEl = document.createElement('span');
    headingEl.className = 'operator-stat-label';
    headingEl.textContent = t(label);
    const value = document.createElement('strong');
    value.textContent = (Number(value7) || 0).toLocaleString('ko-KR');
    const note = document.createElement('small');
    note.textContent = t('Last 7 days')+' · '+t('Last 30 days')+': '
      +(Number(value30) || 0).toLocaleString('ko-KR');
    card.append(headingEl,value,note);
    return card;
  }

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
