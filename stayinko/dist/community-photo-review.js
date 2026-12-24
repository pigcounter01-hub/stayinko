import {phrase} from './language.js';

// 운영자 화면은 한국어로 고정되지만, 새 문구는 영어 원문 + 한국어 번역 쌍으로 둔다.
const t = english => phrase(english,'ko');

export async function mountPhotoReviews(client,status,results,refresh) {
  async function load(message = '') {
    refresh.disabled = true;
    results.replaceChildren();
    status.textContent = '사진·동영상을 불러오는 중…';
    try {
      const {data:rows,error} = await client.rpc('operator_community_photo_queue');
      if (error) throw error;
      if (!rows?.length) {
        status.textContent = message || '검토 대기 중인 사진·동영상이 없습니다.';
        return;
      }
      const bucket = client.storage.from('community-media');
      const {data:signed} = await bucket.createSignedUrls(rows.map(row=>row.path),600);
      const urls = new Map((signed || []).map(file=>[file.path,file.signedUrl]));
      for (const row of rows) {
        const card = document.createElement('article');
        card.className = 'card';
        const title = document.createElement('h2');
        title.textContent = row.subject || '커뮤니티 게시물';
        const body = document.createElement('p');
        body.textContent = row.body;
        const isVideo = /\.(mp4|webm|mov)$/i.test(row.path);
        const image = document.createElement(isVideo ? 'video' : 'img');
        if (isVideo) { image.controls = true; image.playsInline = true; image.preload = 'metadata'; }
        else image.alt = '심사 대상 사진';
        image.style.width = 'min(100%, 420px)';
        const notice = document.createElement('p');
        notice.setAttribute('role','status');
        const controls = document.createElement('div');
        controls.className = 'buttons';
        const approve = document.createElement('button');
        const reject = document.createElement('button');
        approve.textContent = '승인';
        reject.textContent = '반려';
        let imageReady = false;
        let deciding = false;
        approve.disabled = true;
        const src = urls.get(row.path);
        if (src) {
          image.addEventListener(isVideo ? 'loadedmetadata' : 'load',()=>{
            imageReady = true;
            if (!deciding) approve.disabled = false;
          },{once:true});
          image.addEventListener('error',()=>{
            notice.textContent = '미리보기를 불러오지 못했습니다.';
          },{once:true});
          image.src = src;
        } else {
          image.hidden = true;
          notice.textContent = '미리보기를 불러오지 못했습니다.';
        }
        async function decide(p_approve) {
          if (deciding) return;
          deciding = true;
          approve.disabled = reject.disabled = true;
          try {
            const {data,error} = await client.rpc('operator_decide_community_photo',{p_path:row.path,p_approve});
            if (error) throw error;
            card.remove();
            const message = !data ? '사진이 삭제되었거나 이미 처리되었습니다.'
              : p_approve ? '승인했습니다.' : '반려했습니다.';
            if (!results.childElementCount) await load(message);
            else status.textContent = message;
          } catch {
            notice.textContent = '처리에 실패했습니다. 다시 시도해 주세요.';
            deciding = false;
            approve.disabled = !imageReady;
            reject.disabled = false;
          }
        }
        approve.addEventListener('click',()=>decide(true));
        reject.addEventListener('click',()=>{ if (window.confirm(t('Reject this attachment? It will stay hidden.'))) decide(false); });
        controls.append(approve,reject);
        card.append(title,body,image,controls,notice);
        results.append(card);
      }
      status.textContent = message || `검토 대기 사진·동영상 ${rows.length}건`;
    } catch (error) {
      status.textContent = error.code === '42501' ? '관리자 권한이 필요합니다.' : '목록을 불러오지 못했습니다.';
    } finally {
      refresh.disabled = false;
    }
  }
  refresh.addEventListener('click',()=>load());
  await load();
}
