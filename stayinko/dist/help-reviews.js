import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';
import {blockedContentMessage,blockedPublicContent} from './community-layout.js';

const language = interfaceLanguage();
const t = english => phrase(english,language);

function stars(rating) {
  return '★'.repeat(rating)+'☆'.repeat(5-rating);
}

export async function mountHelpReviews(container) {
  const postId = container.dataset.helpReviews;
  const client = await createDataClient();
  if (!client) return;
  const heading = document.createElement('h3');
  heading.textContent = t('Help reviews');
  const list = document.createElement('div');
  const status = document.createElement('p');
  status.setAttribute('role','status');
  container.replaceChildren(heading,list,status);

  async function load() {
    const {data,error} = await client.from('help_reviews')
      .select('id,rating,body,created_at')
      .eq('post_id',postId)
      .order('created_at',{ascending:false}).limit(20);
    list.replaceChildren();
    if (error) {
      status.textContent = t('Reviews are unavailable right now.');
      return;
    }
    if (!data.length) {
      const empty = document.createElement('p');
      empty.className = 'empty empty-state';
      empty.textContent = t('No reviews yet. Reviews appear after members help each other on this post.');
      list.append(empty);
      return;
    }
    for (const review of data) {
      const item = document.createElement('article');
      item.className = 'card help-review';
      const score = document.createElement('strong');
      score.textContent = stars(review.rating);
      score.setAttribute('aria-label',review.rating+' / 5');
      item.append(score);
      if (review.body) {
        const body = document.createElement('p');
        body.textContent = review.body;
        item.append(body);
      }
      const date = document.createElement('small');
      date.textContent = new Intl.DateTimeFormat(language,{dateStyle:'medium'})
        .format(new Date(review.created_at));
      item.append(date);
      list.append(item);
    }
  }
  await load();

  const {data:{session}} = await client.auth.getSession();
  if (!session) return;
  const {data:candidates} = await client.rpc('help_review_candidates',{p_post:postId});
  if (!candidates?.length) return;

  const form = document.createElement('form');
  form.className = 'form card';
  const title = document.createElement('h4');
  title.textContent = t('Leave a review');
  form.append(title);
  let reviewee = candidates[0].member_id;
  if (candidates.length > 1) {
    const label = document.createElement('label');
    label.textContent = t('Who helped you?');
    const select = document.createElement('select');
    select.name = 'reviewee';
    for (const candidate of candidates) {
      const option = document.createElement('option');
      option.value = candidate.member_id;
      option.textContent = candidate.nickname || t('Community member');
      select.append(option);
    }
    label.append(select);
    form.append(label);
  }
  const ratingLabel = document.createElement('label');
  ratingLabel.textContent = t('Rating');
  const rating = document.createElement('select');
  rating.name = 'rating';
  for (const value of [5,4,3,2,1]) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = stars(value);
    rating.append(option);
  }
  ratingLabel.append(rating);
  const bodyLabel = document.createElement('label');
  bodyLabel.textContent = t('Review (optional)');
  const body = document.createElement('textarea');
  body.name = 'body';
  body.maxLength = 1000;
  body.rows = 3;
  bodyLabel.append(body);
  const submit = document.createElement('button');
  submit.className = 'button';
  submit.textContent = t('Submit review');
  form.append(ratingLabel,bodyLabel,submit);
  container.append(form);

  form.addEventListener('submit',async event => {
    event.preventDefault();
    const blocked = blockedPublicContent(body.value);
    if (blocked) { status.textContent = t(blockedContentMessage(blocked)); return; }
    submit.disabled = true;
    status.textContent = '';
    if (form.elements.reviewee) reviewee = form.elements.reviewee.value;
    const {error} = await client.rpc('submit_help_review',{
      p_post:postId,p_reviewee:reviewee,
      p_rating:Number(rating.value),p_body:body.value.trim(),
    });
    if (error) {
      status.textContent = error.code === 'PT422' ? t(error.message) : error.code === '23505'
        ? t('You already reviewed this help post.')
        : t('Could not submit your review. Reply on the help post first, then try again.');
      submit.disabled = false;
      return;
    }
    form.remove();
    status.textContent = t('Thanks for your review.');
    await load();
  });
}

export async function mountMemberTrust(container,memberId) {
  const client = await createDataClient();
  if (!client || !memberId) return;
  const [{data:trust},{data:reviews}] = await Promise.all([
    client.rpc('member_trust',{p_members:[memberId]}),
    client.from('help_reviews').select('id,rating,body,created_at')
      .eq('reviewee_id',memberId)
      .order('created_at',{ascending:false}).limit(5),
  ]);
  const info = trust?.[0];
  if (!info) return;
  const summary = document.createElement('p');
  summary.className = 'member-trust';
  const parts = [];
  if (info.email_verified) parts.push('✓ '+t('Email verified'));
  if (info.review_count > 0) {
    parts.push('★ '+Number(info.average_rating).toFixed(1)+' ('+info.review_count+')');
  }
  if (!parts.length) return;
  summary.textContent = parts.join(' · ');
  container.append(summary);
  for (const review of reviews || []) {
    const item = document.createElement('article');
    item.className = 'card help-review';
    const score = document.createElement('strong');
    score.textContent = stars(review.rating);
    score.setAttribute('aria-label',review.rating+' / 5');
    item.append(score);
    if (review.body) {
      const body = document.createElement('p');
      body.textContent = review.body;
      item.append(body);
    }
    container.append(item);
  }
}

export async function mountMyReviews(container) {
  const client = await createDataClient();
  const status = container.querySelector('output');
  if (!client) {
    if (status) status.textContent = t('Reviews are unavailable right now.');
    return;
  }
  const {data:{session}} = await client.auth.getSession();
  if (!session) {
    if (status) {
      const login = document.createElement('a');
      login.href = '/login/';
      login.className = 'button';
      login.textContent = t('Log in');
      const signup = document.createElement('a');
      signup.href = '/signup/';
      signup.className = 'button outline';
      signup.textContent = t('Create account');
      status.textContent = t('Log in to see reviews about you.');
      container.append(login,' ',signup);
    }
    return;
  }
  const memberId = session.user.id;
  const [{data:trust,error:trustError},{data:reviews,error:reviewsError}] = await Promise.all([
    client.rpc('member_trust',{p_members:[memberId]}),
    client.from('help_reviews').select('id,post_id,rating,body,created_at')
      .eq('reviewee_id',memberId)
      .order('created_at',{ascending:false}).limit(20),
  ]);
  if (trustError || reviewsError) {
    if (status) status.textContent = t('Reviews are unavailable right now.');
    return;
  }
  const info = trust?.[0];
  const summary = document.createElement('p');
  summary.className = 'member-trust';
  const parts = [];
  if (info?.email_verified) parts.push('✓ '+t('Email verified'));
  if (info?.review_count > 0) {
    parts.push('★ '+Number(info.average_rating).toFixed(1)+' ('+info.review_count+')');
  }
  summary.textContent = parts.join(' · ');
  const list = document.createElement('div');
  if (!reviews?.length) {
    const empty = document.createElement('div');
    empty.className = 'empty empty-state';
    empty.setAttribute('role','status');
    const heading = document.createElement('strong');
    heading.textContent = t('No reviews yet.');
    const guide = document.createElement('p');
    guide.textContent = t('Help a newcomer, then ask them to leave a review after you talk on a help post.');
    const actions = document.createElement('div');
    actions.className = 'empty-actions';
    const offer = document.createElement('a');
    offer.href = '/community/?cat=help-offered&compose=offer';
    offer.className = 'button';
    offer.textContent = t('Offer help');
    const wanted = document.createElement('a');
    wanted.href = '/community/?cat=help-wanted';
    wanted.className = 'button outline';
    wanted.textContent = t('See help requests');
    actions.append(offer,wanted);
    empty.append(heading,guide,actions);
    list.append(empty);
  }
  for (const review of reviews || []) {
    const item = document.createElement('article');
    item.className = 'card help-review';
    const score = document.createElement('strong');
    score.textContent = stars(review.rating);
    score.setAttribute('aria-label',review.rating+' / 5');
    item.append(score);
    if (review.body) {
      const body = document.createElement('p');
      body.textContent = review.body;
      item.append(body);
    }
    const meta = document.createElement('small');
    meta.textContent = new Intl.DateTimeFormat(language,{dateStyle:'medium'})
      .format(new Date(review.created_at));
    const link = document.createElement('a');
    link.className = 'quiet-link';
    link.href = '/community/?post='+encodeURIComponent(review.post_id);
    link.textContent = t('View help post');
    item.append(meta,link);
    list.append(item);
  }
  if (status) status.remove();
  container.append(summary,list);
}
