import {createDataClient} from './auth.js';

import {formatMeetupTime,phrase} from './language.js';
const meetupUrl = id => '/meetups/?id='+encodeURIComponent(id);
const challengeUrl = id => '/challenges/?id='+encodeURIComponent(id);

function showAchievements(container,achievements,t) {
  const section = document.createElement('section');
  const title = document.createElement('h3');
  title.textContent = t('Achievements');
  section.append(title);
  if (!achievements) {
    const error = document.createElement('p');
    error.textContent = t('Achievements could not load.');
    section.append(error);
    container.append(section);
    return;
  }
  const list = document.createElement('ul');
  for (const [key,label,path] of [
    ['first_post','First community post','/'],
    ['first_attendance','First confirmed meetup attendance','/meetups/'],
    ['first_challenge','First completed challenge','/challenges/'],
    ['first_referral','First accepted friend invitation','/invite/'],
  ]) {
    const item = document.createElement('li');
    const name = document.createElement('a');
    name.href = path;
    name.textContent = t(label);
    item.append(name,' · '+t(achievements[key] ? 'Earned' : 'Not yet earned'));
    list.append(item);
  }
  section.append(list);
  container.append(section);
}

function showActivitySummary(container,summary,language,t) {
  const section = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = t('Activity summary');
  section.append(heading);
  if (!summary) {
    const message = document.createElement('p');
    message.textContent = t('Activity summary is unavailable.');
    section.append(message);
    container.append(section);
    return;
  }
  const table = document.createElement('table');
  const caption = table.createCaption();
  caption.textContent = t('Counts include today and use UTC dates.');
  const headers = table.createTHead().insertRow();
  for (const label of ['Activity','Last 7 days','Last 30 days']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = t(label);
    headers.append(cell);
  }
  const body = table.createTBody();
  const format = new Intl.NumberFormat(language);
  for (const [key,label] of [
    ['posts','Community posts'],['attended','Attended events'],
    ['checkins','Challenge check-ins'],['referrals','Accepted invitations'],
  ]) {
    const row = body.insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = t(label);
    row.append(name);
    row.insertCell().textContent = format.format(summary[key].days_7);
    row.insertCell().textContent = format.format(summary[key].days_30);
  }
  section.append(table);
  container.append(section);
}

export async function mountMyActivity(container,language) {
  const t = text => phrase(text,language);
  const status = container.querySelector('output');
  const client = await createDataClient();
  if (!client) {
    status.textContent = t('Activity history is unavailable.');
    return;
  }
  const {data:{session},error:sessionError} = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) {
    const link = document.createElement('a');
    link.href = '/login/';
    link.textContent = t('Log in to see your activities');
    status.replaceChildren(link);
    return;
  }
  const [{data,error},achievements,summary] = await Promise.all([
    client.rpc('my_stayinko_activity').abortSignal(AbortSignal.timeout(6500)),
    client.rpc('my_member_achievements').abortSignal(AbortSignal.timeout(3500)).then(result=>result.error ? null : result.data,()=>null),
    client.rpc('my_activity_summary').abortSignal(AbortSignal.timeout(3500)).then(result=>result.error ? null : result.data,()=>null),
  ]);
  if (error) throw error;
  showActivitySummary(container,summary,language,t);
  const sections = [
    ['meetups','My meetups',row=>[meetupUrl(row.id),row.city+(row.organizer ? ' · '+t('Organizer') : '')]],
    ['upcoming','Upcoming events',row=>[meetupUrl(row.meetup_id),formatMeetupTime(row.starts_at,language)+' · '+row.venue]],
    ['attended','Attended events',row=>[meetupUrl(row.meetup_id),formatMeetupTime(row.starts_at,language)]],
    ['ongoing','Active challenges',row=>[challengeUrl(row.id),row.checked_days+'/'+row.total_days+' '+t('days checked in')]],
    ['completed','Completed challenges',row=>[challengeUrl(row.id),t('Completion badge earned')]],
  ];
  for (const [key,label,describe] of sections) {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = t(label);
    section.append(heading);
    const items = data[key];
    if (!items.length) {
      const empty = document.createElement('p');
      empty.textContent = t('None yet.');
      section.append(empty);
    } else {
      const list = document.createElement('ul');
      for (const row of items) {
        const [href,meta] = describe(row);
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = href;
        link.textContent = row.title;
        item.append(link,' · '+meta);
        list.append(item);
      }
      section.append(list);
    }
    container.append(section);
  }
  showAchievements(container,achievements,t);
  status.textContent = '';
}
