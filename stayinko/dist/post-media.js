import {interfaceLanguage,phrase} from './language.js';
const supportedTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/quicktime',
]);

export const SHORT_VIDEO_MAX_SECONDS = 60;
export const SHORT_VIDEO_MAX_BYTES = 25;

export function validateMedia(files, existing = 0, {maxFiles=5,photosOnly=false,maxPhotoBytes=8} = {}) {
  if (existing + files.length > maxFiles) throw new Error(maxFiles > 5 ? 'Add up to 10 photos or short videos per room post.' : 'Add up to five attachments per post.');
  for (const file of files) {
    if (photosOnly && !['image/jpeg','image/png','image/webp'].includes(file.type)) {
      throw new Error('Room posts accept JPG, PNG, or WebP photos and MP4, WebM, or MOV short videos.');
    }
    if (!supportedTypes.has(file.type)) throw new Error('Choose JPG, PNG, WebP, GIF, MP4, WebM, or MOV.');
    const limit = file.type.startsWith('image/') ? maxPhotoBytes : SHORT_VIDEO_MAX_BYTES;
    if (!file.size || file.size > limit * 1024 * 1024) {
      throw new Error(`Each ${file.type.startsWith('image/') ? 'photo' : 'video'} must be ${limit} MB or smaller.`);
    }
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('stayinko-post-media', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('attachments');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function mediaTransaction(mode, action) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('attachments', mode);
      const results = action(transaction.objectStore('attachments'));
      transaction.oncomplete = () => resolve(results?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function storeMedia(files) {
  const entries = files.map(file => ({id:crypto.randomUUID(), type:file.type, name:file.name}));
  await mediaTransaction('readwrite', store => {
    entries.forEach(({id}, index) => store.add(files[index], id));
  });
  return entries;
}

export function removeMedia(entries) {
  return mediaTransaction('readwrite', store => entries.forEach(({id}) => store.delete(id)));
}

export async function showMedia(elements) {
  await Promise.all(elements.map(async element => {
    try {
      const blob = await mediaTransaction('readonly', store => store.get(element.dataset.mediaId));
      if (blob && element.isConnected) element.src = URL.createObjectURL(blob);
      else if (element.isConnected) element.parentElement.textContent = phrase('Attachment unavailable on this device.',interfaceLanguage());
    } catch {
      if (element.isConnected) element.parentElement.textContent = phrase('Attachment unavailable on this device.',interfaceLanguage());
    }
  }));
}

// 숏츠 길이 제한(60초). 메타데이터를 읽을 수 없는 형식(일부 MOV 등)은
// 크기·형식 제한만으로 통과시키고, 읽을 수 있으면 길이를 강제한다.
export async function validateVideoDurations(files, maxSeconds = SHORT_VIDEO_MAX_SECONDS) {
  for (const file of files) {
    if (!file.type?.startsWith('video/')) continue;
    const duration = await new Promise(resolve => {
      if (typeof document === 'undefined' || typeof URL === 'undefined') return resolve(null);
      const video = document.createElement('video');
      const url = URL.createObjectURL(file);
      const timer = setTimeout(()=>{ cleanup(); resolve(null); }, 5000);
      const cleanup = () => { clearTimeout(timer); URL.revokeObjectURL(url); video.removeAttribute('src'); };
      video.preload = 'metadata';
      video.onloadedmetadata = () => { const value = video.duration; cleanup(); resolve(Number.isFinite(value) ? value : null); };
      video.onerror = () => { cleanup(); resolve(null); };
      video.src = url;
    });
    if (duration !== null && duration > maxSeconds + 0.5) {
      throw new Error('Short videos must be 60 seconds or shorter.');
    }
  }
}
