import {preparePhotoUpload,isStaticPhoto} from './photo-upload.js';
import {createDataClient} from './auth.js';
import {validateMedia,validateVideoDurations} from './post-media.js';
import {spamGuardMessage} from './connection-status.js';

const extensions = {
  'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif',
  'video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov',
};
const filePath = /^[a-f\d-]{36}\/[a-f\d-]{36}\.(jpg|png|webp|gif|mp4|webm|mov)$/i;
let connection;

async function connect() {
  const client = await createDataClient();
  if (!client) return null;
  const {data} = await client.auth.getSession();
  return {client, user:data?.session?.user, bucket:client.storage.from('community-media')};
}

export function communityConnection() {
  return connection ||= connect();
}

// 홈 보드 행이 실제로 쓰는 컬럼만 받는다. recommendation(최대 2048자) 등
// 상세 화면 전용 컬럼은 홈 첫 화면에서 받지 않는다.
const boardColumns = 'id,author_id,category,subject,body,topic,region,area,media,post_details,sponsored,review_status,created_at';

export async function loadSharedPosts(view,postId = null,keyword = '',category = null,{limit = 100,board = false,offset = 0} = {}) {
  const remote = await communityConnection();
  if (!remote) return [];
  if (view && !remote.user) return [];
  if (postId !== null && !/^[a-f0-9-]{36}$/i.test(postId)) return [];
  const direct = !view || view === 'mine';
  let query = keyword || category ? remote.client.rpc('search_community_feed',{
    p_term:keyword,...(category ? {p_category:category} : {}),
    p_limit:limit,p_offset:offset,
  }) : direct
    ? remote.client.from('community_posts').select(board ? boardColumns : '*').order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+limit-1)
    : remote.client.rpc('community_member_feed',{p_view:view,p_limit:limit,p_offset:offset});
  if (view === 'mine') query = query.eq('author_id',remote.user.id);
  if (postId !== null) query = query.eq('id',postId);
  else if (!['mine','saved'].includes(view) && !keyword && !category) query = query.or('post_details->>status.is.null,post_details->>status.neq.taken');
  let data,error;
  try { ({data,error} = await query.abortSignal(AbortSignal.timeout(9000))); }
  catch (queryError) { error = queryError; }
  if (error && direct && !keyword && !category) {
    // 보드 컬럼·상태 필터가 운영 DB와 어긋나거나 일시 오류면 가장 단순한
    // 조회로 한 번 더 시도해 홈이 오류 화면으로 끝나지 않게 한다.
    let retry = remote.client.from('community_posts').select('*')
      .order('created_at',{ascending:false}).range(offset,offset+limit-1);
    if (view === 'mine') retry = retry.eq('author_id',remote.user.id);
    if (postId !== null) retry = retry.eq('id',postId);
    try { ({data,error} = await retry.abortSignal(AbortSignal.timeout(9000))); }
    catch (retryError) { error = retryError; }
  }
  if (error && offset === 0 && (keyword || category || !direct)) {
    // 더보기 마이그레이션 적용 전이면 옛 서명으로 한 번 더 시도한다.
    const legacy = keyword || category
      ? remote.client.rpc('search_community_feed',{p_term:keyword,...(category ? {p_category:category} : {})})
      : remote.client.rpc('community_member_feed',{p_view:view});
    ({data,error} = await legacy.abortSignal(AbortSignal.timeout(5500)));
  }
  if (error) throw error;
  const pageFull = (data || []).length >= limit;
  const rows = (data || []).reverse().map(row=>({
    ...row, shared:true, viewerSignedIn:Boolean(remote.user), owned:row.author_id === remote.user?.id, createdAt:row.created_at,
    quoteId:row.quote_id,
    storedMedia:row.media,
    media:(row.media || []).filter(file => file && filePath.test(file.path) && Object.hasOwn(extensions,file.type)),
  }));
  // 좋아요·사진 서명 같은 부가 조회가 실패해도 글 목록 자체는 보여준다.
  if (rows.length) {
    try { await enrichSharedPosts(remote,rows,view,board); }
    catch (enrichError) { console.warn('Post details could not load.',enrichError); }
  }
  if (view === 'saved' && remote.user) {
    // 저장 시각과, 숨김·재확인 대기로 목록에서 빠진 저장 글을 함께 받는다.
    // 빠진 글은 내용 없이 자리표시만 만들어 저장 해제할 수 있게 한다.
    try {
      const {data:savedRows,error:savedError} = await remote.client
        .from('saved_community_posts').select('post_id,saved_at')
        .order('saved_at',{ascending:false}).order('post_id',{ascending:false})
        .range(offset,offset+limit-1)
        .abortSignal(AbortSignal.timeout(3000));
      if (!savedError && savedRows) {
        const savedAt = new Map(savedRows.map(row=>[row.post_id,row.saved_at]));
        for (const row of rows) row.savedAt = savedAt.get(row.id) || null;
        const visible = new Set(rows.map(row=>row.id));
        for (const row of savedRows) {
          if (!visible.has(row.post_id)) {
            rows.push({id:row.post_id,shared:true,unavailable:true,bookmarked:true,
              owned:false,viewerSignedIn:true,category:'General',subject:'',body:'',
              media:[],comments:[],post_details:{},savedAt:row.saved_at,
              createdAt:row.saved_at,created_at:row.saved_at});
          }
        }
      }
    } catch { /* 저장 시각 조회 실패 시 기존 목록만 보여준다. */ }
  }
  rows.hasMore = pageFull && postId === null;
  rows.pageOffset = offset;
  return rows;
}

async function signedMediaUrls(bucket,paths) {
  let timer;
  try {
    return await Promise.race([
      bucket.createSignedUrls(paths,600),
      new Promise(resolve=>{timer=setTimeout(()=>resolve({data:[]}),4500);}),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function enrichSharedPosts(remote,rows,view,board = false) {
  if (board) {
    // 홈 보드 행은 대표 사진 한 장과 좋아요 수만 보여준다. 북마크·프로필·신뢰
    // 배지 조회와 나머지 사진 서명은 상세·카드 화면에서만 필요하다.
    // Supabase 쿼리 빌더는 then만 있고 catch가 없다. 빌더에 .catch를 붙이면
    // TypeError로 홈 글 조회 전체가 실패하므로 try/catch로 감싼다.
    let reactions = null;
    try {
      reactions = await remote.client.rpc('community_reactions',{p_posts:rows.map(row=>row.id)})
        .abortSignal(AbortSignal.timeout(3000));
    } catch { /* 좋아요 수 조회 실패 시 글 목록은 그대로 보여준다. */ }
    if (reactions && !reactions.error) {
      const byPost = new Map((reactions.data || []).map(item=>[item.post_id,item]));
      for (const row of rows) Object.assign(row,byPost.get(row.id));
    }
    // 사진 기획의 글 머리(종류 · 작성자)와 댓글 수를 홈에서도 보여준다.
    const authors = [...new Set(rows.map(row=>row.author_id).filter(Boolean))];
    const [profiles,replies] = await Promise.allSettled([
      authors.length ? remote.client.from('member_profiles').select('member_id,nickname,city')
        .in('member_id',authors).abortSignal(AbortSignal.timeout(3000)) : null,
      remote.client.from('community_replies').select('post_id')
        .in('post_id',rows.map(row=>row.id)).abortSignal(AbortSignal.timeout(3000)),
    ]);
    const pick = result => result.status==='fulfilled' && !result.value?.error ? result.value?.data || [] : [];
    const profilesById = new Map(pick(profiles).map(profile=>[profile.member_id,profile]));
    const replyCounts = new Map();
    for (const reply of pick(replies)) replyCounts.set(reply.post_id,(replyCounts.get(reply.post_id) || 0) + 1);
    for (const row of rows) {
      row.publicProfile = profilesById.get(row.author_id);
      row.replyCount = replyCounts.get(row.id) || 0;
    }
    if (!remote.user) return;
    const covers = rows.map(row=>row.media.find(file=>file.type?.startsWith('image/') || file.type?.startsWith('video/'))).filter(Boolean);
    const paths = [...new Set(covers.map(file=>file.path))];
    if (!paths.length) return;
    const {data} = await signedMediaUrls(remote.bucket,paths);
    const urls = new Map((data || []).map(file=>[file.path,file.signedUrl]));
    for (const file of covers) file.src = urls.get(file.path);
    return;
  }
  const postIds = rows.map(row=>row.id);
  const originalIds = [...new Set(rows.map(row=>row.quoteId).filter(Boolean))];
  const paths = [...new Set(rows.flatMap(row=>row.media.map(file=>file.path)))];
  const authors = [...new Set(rows.map(row=>row.author_id).filter(Boolean))];
  const [reactions,bookmarks,originals,signed,reviews,profiles,roomReviews,trust] = await Promise.allSettled([
    remote.client.rpc('community_reactions',{p_posts:postIds}).abortSignal(AbortSignal.timeout(3000)),
    view !== 'saved' && remote.user
      ? remote.client.from('saved_community_posts').select('post_id').in('post_id',postIds).abortSignal(AbortSignal.timeout(3000))
      : null,
    originalIds.length
      ? remote.client.from('community_posts').select('id,subject,body').in('id',originalIds).abortSignal(AbortSignal.timeout(4000))
      : null,
    remote.user && paths.length ? signedMediaUrls(remote.bucket,paths) : null,
    rows.some(row=>row.owned && row.media.length)
      ? remote.client.rpc('my_community_photo_reviews',{p_posts:rows.filter(row=>row.owned).map(row=>row.id)})
        .abortSignal(AbortSignal.timeout(3000))
      : null,
    authors.length
      ? remote.client.from('member_profiles').select('member_id,nickname,city').in('member_id',authors)
        .abortSignal(AbortSignal.timeout(3000))
      : null,
    remote.user && rows.some(row=>row.owned && row.post_details?.kind==='room')
      ? remote.client.rpc('my_room_post_review_statuses',
          {p_posts:rows.filter(row=>row.owned && row.post_details?.kind==='room').map(row=>row.id)})
        .abortSignal(AbortSignal.timeout(3000))
      : null,
    authors.length
      ? remote.client.rpc('member_trust',{p_members:authors.slice(0,100)})
        .abortSignal(AbortSignal.timeout(3000))
      : null,
  ]);
  const data = result=>result.status==='fulfilled' && !result.value?.error ? result.value?.data || [] : [];
  const byPost = new Map(data(reactions).map(item=>[item.post_id,item]));
  const saved = new Set(data(bookmarks).map(item=>item.post_id));
  const byOriginal = new Map(data(originals).map(item=>[item.id,item]));
  const urls = new Map(data(signed).map(file=>[file.path,file.signedUrl]));
  const reviewByPath = new Map(data(reviews).map(file=>[file.path,file.status]));
  const profilesById = new Map(data(profiles).map(profile=>[profile.member_id,profile]));
  const roomReviewById = new Map(data(roomReviews).map(review=>[review.id,review]));
  const trustById = new Map(data(trust).map(item=>[item.member_id,item]));
  for (const row of rows) {
    row.publicProfile = profilesById.get(row.author_id);
    row.roomReview = roomReviewById.get(row.id);
    row.authorTrust = trustById.get(row.author_id);
    Object.assign(row,byPost.get(row.id));
    row.bookmarked = view === 'saved' || saved.has(row.id);
    row.originalPost = byOriginal.get(row.quoteId);
    for (const file of row.media) {
      file.src = urls.get(file.path);
      if (row.owned) file.reviewStatus = reviewByPath.get(file.path);
    }
  }
}

// 방 글 필터 서버 조회. 마이그레이션 20261213036000 적용 전이면
// RPC가 없으므로 기존 카테고리 검색으로 되돌아가고, 화면 매칭이 거른다.
export async function loadRoomPosts(filters, keyword = '', {limit = 100,offset = 0} = {}) {
  const remote = await communityConnection();
  if (!remote) return [];
  const {data,error} = await remote.client.rpc('search_room_posts',{
    p_term:keyword,
    p_neighborhood:filters.neighborhood,
    p_max_rent:filters.maxRent,
    p_max_deposit:filters.maxDeposit,
    p_available_by:filters.availableBy,
    p_room_type:filters.roomType,
    p_evidence_only:filters.evidenceOnly,
    p_limit:limit,p_offset:offset,
  }).abortSignal(AbortSignal.timeout(5500));
  if (error) return offset ? Object.assign([],{hasMore:false}) : loadSharedPosts(null,null,keyword,'housing');
  const rows = data.reverse().map(row=>({
    ...row, shared:true, viewerSignedIn:Boolean(remote.user),
    owned:row.author_id === remote.user?.id, createdAt:row.created_at,
    quoteId:row.quote_id,
    storedMedia:row.media,
    media:row.media.filter(file => file && filePath.test(file.path) && Object.hasOwn(extensions,file.type)),
  }));
  if (rows.length) await enrichSharedPosts(remote,rows,null);
  rows.hasMore = data.length >= limit;
  return rows;
}

// 도움 글 필터 서버 조회. 마이그레이션 20261213037000 적용 전이면
// RPC가 없으므로 기존 카테고리 검색으로 되돌아가고, 화면 매칭이 거른다.
export async function loadHelpPosts(filters, keyword = '', category = 'help-wanted', {limit = 100,offset = 0} = {}) {
  const remote = await communityConnection();
  if (!remote) return [];
  const {data,error} = await remote.client.rpc('search_help_posts',{
    p_term:keyword,
    p_kind:category === 'help-offered' ? 'offer' : 'request',
    p_service:filters.service,
    p_region:filters.region,
    p_language:filters.language,
    p_sort:filters.sort,
    p_limit:limit,p_offset:offset,
  }).abortSignal(AbortSignal.timeout(5500));
  if (error) return offset ? Object.assign([],{hasMore:false}) : loadSharedPosts(null,null,keyword,category);
  const pageFull = data.length >= limit;
  const rows = data.reverse().map(row=>({
    ...row, shared:true, viewerSignedIn:Boolean(remote.user),
    owned:row.author_id === remote.user?.id, createdAt:row.created_at,
    quoteId:row.quote_id,
    storedMedia:row.media,
    media:row.media.filter(file => file && filePath.test(file.path) && Object.hasOwn(extensions,file.type)),
  }));
  if (rows.length) await enrichSharedPosts(remote,rows,null);
  rows.hasMore = pageFull;
  return rows;
}

// 커뮤니티 글 필터 서버 조회. 마이그레이션 20261213038000 적용 전이면
// RPC가 없으므로 기존 카테고리 검색으로 되돌아가고, 화면 매칭이 거른다.
export async function loadCommunityPosts(filters, keyword = '', category = 'all', {limit = 100,offset = 0} = {}) {
  const remote = await communityConnection();
  if (!remote) return [];
  const {data,error} = await remote.client.rpc('search_community_posts',{
    p_term:keyword,
    p_kind:filters.kind,
    p_region:filters.region,
    p_photo_only:filters.photoOnly,
    p_sort:filters.sort,
    p_limit:limit,p_offset:offset,
  }).abortSignal(AbortSignal.timeout(5500));
  if (error) return offset ? Object.assign([],{hasMore:false}) : loadSharedPosts(null,null,keyword,category);
  const rows = data.reverse().map(row=>({
    ...row, shared:true, viewerSignedIn:Boolean(remote.user),
    owned:row.author_id === remote.user?.id, createdAt:row.created_at,
    quoteId:row.quote_id,
    storedMedia:row.media,
    media:row.media.filter(file => file && filePath.test(file.path) && Object.hasOwn(extensions,file.type)),
  }));
  if (rows.length) await enrichSharedPosts(remote,rows,null);
  rows.hasMore = data.length >= limit;
  return rows;
}

export async function setSharedBookmark(id,saved) {
  const remote = await communityConnection();
  if (!remote?.user) throw new Error('Log in to save posts to your account.');
  const {error} = await remote.client.rpc('set_community_bookmark',{p_post:id,p_saved:saved});
  if (error) throw new Error('Could not update your saved posts. Please try again.');
}

export async function writeSharedPost(remote, fields, files, existing, replaceAttachments = false, attachmentPlan = null) {
  if (!remote) throw new Error('Publishing is unavailable right now. Your draft is still here.');
  if (!remote.user) throw new Error('Log in to publish a shared post.');
  const previous = existing?.storedMedia || existing?.media || [];
  const media = replaceAttachments ? [] : previous;
  if (attachmentPlan) {
    files = attachmentPlan.filter(part=>part.file).map(part=>part.file);
    const indices = attachmentPlan.filter(part=>!part.file).map(part=>part.index);
    if (new Set(indices).size!==indices.length || indices.some(index=>!Number.isInteger(index) || !previous[index])) {
      throw new Error('This post was changed on another device. Your draft is kept here. Reopen it before saving to see the latest version.');
    }
    validateMedia(files,indices.length,{maxFiles:10,maxPhotoBytes:20});
  } else {
    validateMedia(files,media.length,{maxPhotoBytes:20});
  }
  await validateVideoDurations(files);
  const evidence = fields.roomEvidence || null;
  const evidenceExtensions = {'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
  if (evidence && (!evidence.consent || !Object.hasOwn(evidenceExtensions,evidence.file?.type)
      || evidence.file.size > 8 * 1024 * 1024)) {
    throw new Error('Attach a lease or business document (PDF, JPG, or PNG, up to 8 MB) and agree to the listing terms.');
  }
  const uploaded = [];
  let evidencePath = null;
  let postSaved = false;
  try {
    for (const file of files) {
      // 사진은 줄여서 올리고, GIF·동영상만 원본 그대로 올린다.
      const upload = isStaticPhoto(file)
        ? await preparePhotoUpload(file,{maxSide:1600,maxBytes:2*1024*1024})
        : file;
      const path = remote.user.id + '/' + crypto.randomUUID() + '.' + extensions[upload.type];
      const {error} = await remote.bucket.upload(path,upload,{contentType:upload.type});
      if (error) throw new Error('Could not upload an attachment.');
      uploaded.push({path,type:upload.type,name:file.name.slice(0,100)});
    }
    const values = {category:fields.category,subject:fields.subject || '',body:fields.body};
    if (fields.postDetails) values.post_details = fields.postDetails;
    const table = remote.client.from('community_posts');
    let nextUpload = 0;
    const nextMedia = attachmentPlan
      ? attachmentPlan.map(part=>part.file ? uploaded[nextUpload++] : previous[part.index])
      : [...media,...uploaded];
    const mediaChanged = (attachmentPlan && JSON.stringify(nextMedia)!==JSON.stringify(previous))
      || replaceAttachments || uploaded.length > 0;
    let request;
    if (existing) {
      if (fields.postDetails) Object.assign(values,{topic:fields.topic,area:fields.area || '',region:fields.region || ''});
      if (mediaChanged) values.media = nextMedia;
      request = table.update(values).eq('id',existing.id);
      // 다른 기기에서 먼저 수정했으면 덮어쓰지 않고 충돌을 알린다.
      if ('edited_at' in existing) {
        request = existing.edited_at
          ? request.eq('edited_at',existing.edited_at)
          : request.is('edited_at',null);
      }
      if (mediaChanged) request = request.eq('media',JSON.stringify(previous));
    } else {
      Object.assign(values,{
        topic:fields.topic || '',region:fields.region || '',area:fields.area || '',
        recommendation:fields.recommendation || '',media:nextMedia,
      });
      if (fields.quoteId) values.quote_id = fields.quoteId;
      request = table.insert(values);
    }
    const result = await request.select('id').maybeSingle();
    if (result.error?.code==='PT403') throw new Error('Verify your email before offering help.');
    if (result.error?.code==='PT422') throw new Error([
      'Room posts accept JPG, PNG, or WebP photos and MP4, WebM, or MOV short videos.',
      'Remove contact details and use in-app messages.',
      'Advance payment requests are not allowed. Keep payment until you see the room and sign a contract.',
    ].includes(result.error.message) ? result.error.message
      : 'Remove contact details and use in-app messages.');
    if (result.error?.code==='PT423') throw new Error('Your writing and messaging are temporarily restricted.');
    if (result.error?.code === 'PT429') throw new Error(spamGuardMessage(result.error,'post'));
    if (result.error) throw new Error(existing ? 'Could not save your changes. Check your connection and permissions.'
      : 'Could not publish the post. Check your connection and permissions.');
    if (!result.data) throw new Error('This post was changed on another device. Your draft is kept here. Reopen it before saving to see the latest version.');
    postSaved = true;
    if (evidence) {
      evidencePath = remote.user.id + '/' + crypto.randomUUID() + '.' + evidenceExtensions[evidence.file.type];
      const documents = remote.client.storage.from('housing-documents');
      const {error:uploadError} = await documents.upload(evidencePath,evidence.file,
        {contentType:evidence.file.type});
      if (uploadError) {
        throw new Error('Your room post is saved privately, but the evidence upload failed. Edit the post to attach it again.');
      }
      const {error:reviewError} = await remote.client.rpc('submit_room_post_review',{
        p_post:result.data.id,p_path:evidencePath,
        p_evidence_type:evidence.type,p_consent:true,
      });
      if (reviewError) {
        await documents.remove([evidencePath]).catch(()=>{});
        throw new Error('Your room post is saved privately, but the evidence could not be submitted. Edit the post to attach it again.');
      }
    }
  } catch (error) {
    if (!postSaved && uploaded.length) await remote.bucket.remove(uploaded.map(file=>file.path)).catch(()=>{});
    throw error;
  }
  if (replaceAttachments || attachmentPlan) {
    const retained = new Set((attachmentPlan || []).filter(part=>!part.file).map(part=>previous[part.index]?.path));
    const obsolete = previous.filter(file=>!retained.has(file?.path)).map(file=>file?.path).filter(path=>typeof path==='string' && path.startsWith(remote.user.id+'/'));
    if (obsolete.length) await remote.bucket.remove(obsolete).catch(()=>{});
  }
}

export async function setRoomPostClosed(id, closed) {
  const remote = await communityConnection();
  if (!remote?.user) throw new Error('Log in to manage your room post.');
  const {data:post,error:readError} = await remote.client.from('community_posts')
    .select('post_details').eq('id',id).eq('author_id',remote.user.id).single();
  if (readError || post?.post_details?.kind !== 'room') throw new Error('Permission denied');
  const details = {...post.post_details,status:closed ? 'taken' : 'available'};
  const {error} = await remote.client.from('community_posts')
    .update({post_details:details}).eq('id',id).eq('author_id',remote.user.id)
    .select('id').single();
  if (error) throw error;
}

export async function reconfirmRoomPost(id) {
  const remote = await communityConnection();
  if (!remote?.user) throw new Error('Log in to manage your room post.');
  const {data,error} = await remote.client.rpc('reconfirm_room_post',{p_post:id});
  if (error) throw new Error('Could not reconfirm this room post. Please try again.');
  return data;
}

export async function deleteRoomPostEvidence(id) {
  const remote = await communityConnection();
  if (!remote?.user) throw new Error('Log in to manage your room post.');
  const {data:path,error} = await remote.client.rpc(
    'request_my_room_post_evidence_deletion',{p_post:id});
  if (error || !path) throw new Error('Could not delete the evidence document. Please try again.');
  const documents = remote.client.storage.from('housing-documents');
  const {error:removeError} = await documents.remove([path]);
  if (removeError) throw new Error('Could not delete the evidence document. Please try again.');
  const {data:confirmed,error:confirmError} = await remote.client.rpc(
    'confirm_my_room_post_evidence_deletion',{p_post:id,p_path:path});
  if (confirmError || !confirmed) {
    throw new Error('Could not delete the evidence document. Please try again.');
  }
  return true;
}

export async function deleteSharedPost(post) {
  const remote = await communityConnection();
  if (!remote?.user || !post.owned) throw new Error('Permission denied');
  const {error} = await remote.client.from('community_posts').delete().eq('id',post.id).select('id').single();
  if (error) throw error;
  const paths = post.media.map(file=>file.path).filter(path=>path.startsWith(remote.user.id+'/'));
  if (paths.length) await remote.bucket.remove(paths).catch(()=>{});
}

export async function readReplyPage(postId, before = null, parentId = null) {
  const {client} = await communityConnection();
  let query = client.from('community_replies').select('id,body,created_at')
    .eq('post_id',postId).order('created_at',{ascending:false})
    .order('id',{ascending:false}).limit(20);
  query = parentId ? query.eq('parent_id',parentId) : query.is('parent_id',null);
  if (before) query = query.or(`created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`);
  const {data,error} = await query.abortSignal(AbortSignal.timeout(5500));
  if (error) throw error;
  return data;
}

export async function addSharedReply(postId,body,parentId = null) {
  const {client,user} = await communityConnection();
  if (!user) throw new Error('Log in to reply.');
  const {error} = await client.from('community_replies').insert({post_id:postId,body,parent_id:parentId});
  if (error?.code==='PT422') throw new Error([
    'Remove contact details and use in-app messages.',
    'Advance payment requests are not allowed. Keep payment until you see the room and sign a contract.',
  ].includes(error.message) ? error.message : 'Remove contact details and use in-app messages.');
  if (error?.code==='PT423') throw new Error('Your writing and messaging are temporarily restricted.');
  if (error?.code === 'PT429') throw new Error(spamGuardMessage(error,'reply'));
  if (error) throw new Error('Your reply could not be saved. Try again.');
}

export async function setSharedLike(postId, liked) {
  const {client,user} = await communityConnection();
  if (!user) throw new Error('Log in to like a post.');
  const {error} = await client.rpc('set_community_like',{p_post:postId,p_liked:liked});
  if (error) throw new Error('Your reaction could not be saved. Try again.');
  const {data,error:readError} = await client.rpc('community_reactions',{p_posts:[postId]});
  if (readError) throw new Error('Reaction saved. Refresh to see the latest count.');
  return data[0] || {liked:false,likes:0};
}
