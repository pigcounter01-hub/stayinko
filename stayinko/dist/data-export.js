import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';

const t = english => phrase(english,interfaceLanguage());

// 내보내기 섹션 목록. 새 항목을 추가할 때는 마이그레이션의
// export_my_data()에 섹션을 더하고, 여기에 한 줄과 아래
// FALLBACK_SECTIONS에 직접 조회 로더를 더하면 된다.
export const EXPORT_SECTIONS = [
  'account','profile','posts','replies','member_messages',
  'listing_messages','listings','saved_posts','liked_posts',
  'help_reviews_written','help_reviews_received','notifications',
  'connections','blocked_members','muted_notification_kinds',
];

const EXCLUDED = [
  'evidence_documents','evidence_file_paths',
  'business_registration_numbers','other_members_private_information',
];

function sectionCount(value) {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') {
    if (Array.isArray(value.following) || Array.isArray(value.followers)) {
      return (value.following?.length || 0) + (value.followers?.length || 0);
    }
    return 1;
  }
  return 0;
}

export function messageCount(documentData) {
  let total = 0;
  for (const key of ['member_messages','listing_messages']) {
    for (const thread of documentData?.[key] || []) {
      total += thread.messages?.length || 0;
    }
  }
  return total;
}

// 서버(RPC) 또는 폴백이 모은 원본에 파일 메타데이터와 섹션별 개수를 붙인다.
export function buildExportDocument(raw,{source = 'server',unavailable = []} = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Export data is unavailable.');
  }
  const documentData = {
    format:'stayinko-my-data',
    version:1,
    exported_at:raw.exported_at || new Date().toISOString(),
    export_source:source,
    excluded:Array.isArray(raw.excluded) ? raw.excluded : EXCLUDED,
  };
  if (unavailable.length) documentData.unavailable_sections = unavailable;
  const counts = {};
  for (const key of EXPORT_SECTIONS) {
    const value = raw[key] ?? (key === 'account' || key === 'profile'
      ? null : key === 'connections'
        ? {following:[],followers:[]} : []);
    documentData[key] = value;
    counts[key] = sectionCount(value);
  }
  counts.messages = messageCount(documentData);
  documentData.section_counts = counts;
  return documentData;
}

export function exportFilename(date = new Date()) {
  const pad = value => String(value).padStart(2,'0');
  return 'stayinko-my-data-'
    + date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate())
    + '-' + pad(date.getHours()) + pad(date.getMinutes()) + '.json';
}

export function downloadExport(documentData,{
  BlobClass = globalThis.Blob,
  urlApi = globalThis.URL,
  documentRef = globalThis.document,
  date = new Date(),
} = {}) {
  const blob = new BlobClass(
    [JSON.stringify(documentData,null,2) + '\n'],
    {type:'application/json'});
  const url = urlApi.createObjectURL(blob);
  try {
    const link = documentRef.createElement('a');
    link.href = url;
    link.download = exportFilename(date);
    documentRef.body.append(link);
    link.click();
    link.remove();
  } finally {
    // 일부 브라우저는 클릭 직후 URL을 해제하면 저장이 취소돼 잠시 둔다.
    setTimeout(() => urlApi.revokeObjectURL(url),4000);
  }
  return exportFilename(date);
}

// RPC가 아직 없는 DB(마이그레이션 적용 전)인지 구분한다.
export function isMissingExportRpc(error) {
  if (!error) return false;
  if (['PGRST202','42883'].includes(error.code)) return true;
  const message = String(error.message || '');
  return message.includes('export_my_data')
    && /could not find|does not exist|not found/i.test(message);
}

const PAGE_SIZE = 1000;

// 직접 조회 폴백은 PostgREST 기본 상한에 걸리지 않게 페이지로 나눠 받는다.
async function fetchAll(makeQuery) {
  const rows = [];
  for (let from = 0;;from += PAGE_SIZE) {
    const {data,error} = await makeQuery()
      .range(from,from + PAGE_SIZE - 1)
      .abortSignal(AbortSignal.timeout(20000));
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

async function nicknamesFor(client,memberIds) {
  const ids = [...new Set(memberIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const {data,error} = await client.from('member_profiles')
    .select('member_id,nickname').in('member_id',ids)
    .abortSignal(AbortSignal.timeout(10000));
  if (error) return new Map();
  return new Map(data.map(row => [row.member_id,row.nickname]));
}

async function subjectsFor(client,postIds) {
  const ids = [...new Set(postIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const {data,error} = await client.from('community_posts')
    .select('id,subject').in('id',ids)
    .abortSignal(AbortSignal.timeout(10000));
  if (error) return new Map();
  return new Map(data.map(row => [row.id,row.subject]));
}

// 마이그레이션 적용 전 폴백. 기존 RLS·컬럼 권한으로 읽을 수 있는
// 섹션만 모은다. 댓글은 author_id 컬럼 권한이 없어 본인 것만
// 골라낼 수 없으므로 unavailable로 표시한다.
export const FALLBACK_SECTIONS = [
  {key:'account',load:async (client,user) => ({
    id:user.id,
    email:user.email || null,
    created_at:user.created_at || null,
    email_confirmed_at:user.email_confirmed_at || null,
    display_name:user.user_metadata?.display_name || null,
    accepted_policy_version:
      user.user_metadata?.accepted_policy_version || null,
    accepted_policy_at:user.user_metadata?.accepted_policy_at || null,
  })},
  {key:'profile',load:async (client,user) => {
    const {data,error} = await client.from('member_profiles')
      .select('nickname,bio,country,city,language,visibility,interests,photo_path')
      .eq('member_id',user.id).maybeSingle()
      .abortSignal(AbortSignal.timeout(10000));
    if (error) throw error;
    return data;
  }},
  {key:'posts',load:(client,user) => fetchAll(() => client
    .from('community_posts')
    .select('id,category,subject,body,topic,region,area,recommendation,media,post_details,quote_id,is_repost,review_status,reviewed_at,room_reconfirmed_at,moderation_hidden,created_at,edited_at')
    .eq('author_id',user.id)
    .order('created_at',{ascending:true}).order('id',{ascending:true}))},
  {key:'member_messages',load:async (client,user) => {
    const {data:threads,error} = await client
      .rpc('my_member_direct_threads',{p_thread:null})
      .abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    const result = [];
    for (const thread of threads) {
      const messages = await fetchAll(() => client
        .from('member_direct_messages')
        .select('id,sender_id,body,created_at')
        .eq('thread_id',thread.id)
        .order('created_at',{ascending:true})
        .order('id',{ascending:true}));
      result.push({
        id:thread.id,
        with_nickname:thread.nickname || null,
        messages:messages.map(message => ({
          id:message.id,
          from_me:message.sender_id === user.id,
          body:message.body,
          created_at:message.created_at,
        })),
      });
    }
    return result;
  }},
  {key:'listing_messages',load:async (client,user) => {
    const threads = await fetchAll(() => client
      .from('listing_conversations')
      .select('id,listing_id,listing_title,guest_id,host_id,created_at')
      .order('created_at',{ascending:true}).order('id',{ascending:true}));
    const nicknames = await nicknamesFor(client,threads.map(thread =>
      thread.guest_id === user.id ? thread.host_id : thread.guest_id));
    const result = [];
    for (const thread of threads) {
      const messages = await fetchAll(() => client
        .from('listing_messages')
        .select('id,sender_id,body,created_at')
        .eq('conversation_id',thread.id)
        .order('created_at',{ascending:true})
        .order('id',{ascending:true}));
      const other = thread.guest_id === user.id
        ? thread.host_id : thread.guest_id;
      result.push({
        id:thread.id,
        listing_id:thread.listing_id,
        listing_title:thread.listing_title,
        my_role:thread.guest_id === user.id ? 'guest' : 'host',
        with_nickname:nicknames.get(other) || null,
        created_at:thread.created_at,
        messages:messages.map(message => ({
          id:message.id,
          from_me:message.sender_id === user.id,
          body:message.body,
          created_at:message.created_at,
        })),
      });
    }
    return result;
  }},
  {key:'listings',load:(client,user) => fetchAll(() => client
    .from('housing_listings')
    .select('id,name,city,type,price,deposit,station,min_months,university,description,short_stay,published,photo_paths,reviewed_at,created_at')
    .eq('owner_id',user.id)
    .order('created_at',{ascending:true}).order('id',{ascending:true}))},
  {key:'saved_posts',load:async (client,user) => {
    const rows = await fetchAll(() => client
      .from('saved_community_posts').select('post_id,saved_at')
      .eq('member_id',user.id)
      .order('saved_at',{ascending:true}).order('post_id',{ascending:true}));
    const subjects = await subjectsFor(client,rows.map(row => row.post_id));
    return rows.map(row => ({
      post_id:row.post_id,
      post_subject:subjects.get(row.post_id) ?? null,
      saved_at:row.saved_at,
    }));
  }},
  {key:'help_reviews_written',load:async (client,user) => {
    const rows = await fetchAll(() => client
      .from('help_reviews')
      .select('id,post_id,reviewee_id,rating,body,created_at')
      .eq('reviewer_id',user.id)
      .order('created_at',{ascending:true}).order('id',{ascending:true}));
    const [nicknames,subjects] = await Promise.all([
      nicknamesFor(client,rows.map(row => row.reviewee_id)),
      subjectsFor(client,rows.map(row => row.post_id)),
    ]);
    return rows.map(row => ({
      id:row.id,post_id:row.post_id,
      post_subject:subjects.get(row.post_id) ?? null,
      reviewee_nickname:nicknames.get(row.reviewee_id) || null,
      rating:row.rating,body:row.body,created_at:row.created_at,
    }));
  }},
  {key:'help_reviews_received',load:async (client,user) => {
    const rows = await fetchAll(() => client
      .from('help_reviews')
      .select('id,post_id,reviewer_id,rating,body,created_at')
      .eq('reviewee_id',user.id)
      .order('created_at',{ascending:true}).order('id',{ascending:true}));
    const [nicknames,subjects] = await Promise.all([
      nicknamesFor(client,rows.map(row => row.reviewer_id)),
      subjectsFor(client,rows.map(row => row.post_id)),
    ]);
    return rows.map(row => ({
      id:row.id,post_id:row.post_id,
      post_subject:subjects.get(row.post_id) ?? null,
      reviewer_nickname:nicknames.get(row.reviewer_id) || null,
      rating:row.rating,body:row.body,created_at:row.created_at,
    }));
  }},
  {key:'notifications',load:(client,user) => fetchAll(() => client
    .from('member_alerts')
    .select('id,kind,target_id,title,read_at,created_at')
    .order('created_at',{ascending:true}).order('id',{ascending:true}))},
  {key:'connections',load:async (client,user) => {
    const rows = await fetchAll(() => client
      .from('member_follows').select('follower_id,followed_id,created_at')
      .order('created_at',{ascending:true}));
    const nicknames = await nicknamesFor(client,rows.flatMap(row =>
      [row.follower_id,row.followed_id]));
    return {
      following:rows.filter(row => row.follower_id === user.id)
        .map(row => ({
          nickname:nicknames.get(row.followed_id) || null,
          created_at:row.created_at,
        })),
      followers:rows.filter(row => row.followed_id === user.id)
        .map(row => ({
          nickname:nicknames.get(row.follower_id) || null,
          created_at:row.created_at,
        })),
    };
  }},
  {key:'blocked_members',load:async client => {
    const rows = await fetchAll(() => client
      .from('member_blocks').select('nickname_at_block,created_at')
      .order('created_at',{ascending:true}));
    return rows.map(row => ({
      nickname:row.nickname_at_block,created_at:row.created_at,
    }));
  }},
  {key:'muted_notification_kinds',load:async client => {
    const {data,error} = await client.from('member_alert_mutes')
      .select('kind').order('kind',{ascending:true})
      .abortSignal(AbortSignal.timeout(10000));
    if (error) throw error;
    return data.map(row => row.kind);
  }},
];

export async function fallbackExport(client,user) {
  const raw = {};
  const unavailable = ['replies','liked_posts'];
  for (const section of FALLBACK_SECTIONS) {
    try {
      raw[section.key] = await section.load(client,user);
    } catch {
      unavailable.push(section.key);
    }
  }
  return buildExportDocument(raw,{source:'fallback',unavailable});
}

export async function loadMyDataExport(client,user) {
  const {data,error} = await client.rpc('export_my_data')
    .abortSignal(AbortSignal.timeout(60000));
  if (!error) return buildExportDocument(data,{source:'server'});
  if (isMissingExportRpc(error)) return fallbackExport(client,user);
  throw error;
}

export async function mountDataExport(section) {
  const client = await createDataClient();
  if (!client) return;
  const {data} = await client.auth.getSession();
  const user = data?.session?.user;
  if (!user) return;
  const button = section.querySelector('button');
  const output = section.querySelector('output');
  section.hidden = false;
  button.disabled = false;
  button.addEventListener('click',async () => {
    if (!navigator.onLine) {
      output.textContent =
        t('You are offline. Check your connection and try again.');
      return;
    }
    button.disabled = true;
    output.textContent = t('Preparing your file…');
    try {
      const documentData = await loadMyDataExport(client,user);
      downloadExport(documentData);
      output.textContent = documentData.unavailable_sections?.length
        ? t('Downloaded a partial file. Some sections could not be included yet. Please try again later for a complete file.')
        : t('Your data file was downloaded. Keep it somewhere safe.');
    } catch {
      output.textContent =
        t('Could not prepare your data file. Please try again.');
    } finally {
      button.disabled = false;
    }
  });
}
