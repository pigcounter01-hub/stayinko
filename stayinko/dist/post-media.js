import {interfaceLanguage,phrase} from './language.js';
const supportedTypes = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/quicktime',
]);

export function validateMedia(files, existing = 0, {maxFiles=5,photosOnly=false,maxPhotoBytes=8} = {}) {
  if (existing + files.length > maxFiles) throw new Error(photosOnly ? 'Add up to 10 photos per room post.' : 'Add up to five attachments per post.');
  for (const file of files) {
    if (photosOnly && !['image/jpeg','image/png','image/webp'].includes(file.type)) {
      throw new Error('Room posts accept JPG, PNG, or WebP photos.');
    }
    if (!supportedTypes.has(file.type)) throw new Error('Choose JPG, PNG, WebP, GIF, MP4, WebM, or MOV.');
    const limit = file.type.startsWith('image/') ? maxPhotoBytes : 30;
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
