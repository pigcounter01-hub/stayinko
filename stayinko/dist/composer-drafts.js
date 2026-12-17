// 글쓰기 임시저장: 입력 내용을 이 브라우저에만 저장한다.
// - 계정별로 나눠 다른 계정으로 로그인하면 이전 계정 임시저장이 보이지 않는다.
// - 비로그인 임시저장은 'guest'로 따로 두고, 같은 브라우저에서 로그인한 뒤
//   처음 글쓰기를 열 때만 복원 여부를 묻고 계정 것으로 옮긴다.
// - 파일(사진·증빙)과 동의 체크, 연락처·비밀번호류 필드는 저장하지 않는다.
// - 7일이 지난 임시저장은 지운다.

export const DRAFT_STORAGE_KEY = 'stayinko-composer-drafts-v1';
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const excludedNames = new Set([
  'media', 'roomEvidence', 'roomEvidenceConsent', 'replaceAttachments',
  'password', 'email', 'phone', 'contact', 'kakao', 'instagram',
]);
const excludedTypes = new Set(['file', 'password', 'hidden', 'submit', 'button', 'reset', 'image']);
const maxFieldLength = 5000;
const maxFields = 40;

export const draftOwner = userId => userId ? `user:${userId}` : 'guest';

export function draftScope(form) {
  const kind = form.dataset.postKind || form.dataset.board || 'post';
  if (form.dataset.id) return `${kind}:edit:${form.dataset.id}`;
  if (form.dataset.quoteId) return `${kind}:quote:${form.dataset.quoteId}`;
  return kind;
}

export function collectDraftFields(form) {
  const fields = {};
  let hadFiles = false;
  for (const element of form.elements || []) {
    const name = element.name;
    if (!name) continue;
    if (element.type === 'file') {
      if (element.files?.length) hadFiles = true;
      continue;
    }
    if (excludedNames.has(name) || excludedTypes.has(element.type)) continue;
    if (Object.keys(fields).length >= maxFields) break;
    if (element.type === 'checkbox') fields[name] = Boolean(element.checked);
    else if (element.type === 'radio') {
      if (element.checked) fields[name] = String(element.value ?? '').slice(0, maxFieldLength);
    } else if (typeof element.value === 'string') {
      fields[name] = element.value.slice(0, maxFieldLength);
    }
  }
  return {fields, hadFiles};
}

export function applyDraftFields(form, fields) {
  for (const element of form.elements || []) {
    if (!element.name || !(element.name in fields)) continue;
    if (excludedNames.has(element.name) || excludedTypes.has(element.type)) continue;
    if (element.type === 'checkbox') element.checked = Boolean(fields[element.name]);
    else if (element.type === 'radio') element.checked = element.value === fields[element.name];
    else element.value = fields[element.name];
  }
}

const sameFields = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function createDraftStore(storage, now = () => Date.now()) {
  const readAll = () => {
    let parsed;
    try { parsed = JSON.parse(storage.getItem(DRAFT_STORAGE_KEY)); }
    catch { parsed = null; }
    const drafts = parsed?.version === 1 && parsed.drafts && typeof parsed.drafts === 'object'
      ? parsed.drafts : {};
    let pruned = false;
    for (const [key, draft] of Object.entries(drafts)) {
      if (!draft || typeof draft.updatedAt !== 'number'
          || now() - draft.updatedAt > DRAFT_TTL_MS
          || !draft.fields || typeof draft.fields !== 'object') {
        delete drafts[key];
        pruned = true;
      }
    }
    if (pruned) writeAll(drafts);
    return drafts;
  };
  const writeAll = drafts => {
    try {
      if (Object.keys(drafts).length) {
        storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({version: 1, drafts}));
      } else storage.removeItem(DRAFT_STORAGE_KEY);
      return true;
    } catch { return false; }
  };
  const keyFor = (owner, scope) => `${owner}|${scope}`;
  return {
    // 계정 임시저장이 없을 때만 비로그인 임시저장을 이어받을 후보로 돌려준다.
    find(owner, scope) {
      const drafts = readAll();
      const own = drafts[keyFor(owner, scope)];
      if (own) return {draft: own, fromGuest: false};
      if (owner !== 'guest') {
        const guest = drafts[keyFor('guest', scope)];
        if (guest) return {draft: guest, fromGuest: true};
      }
      return null;
    },
    save(owner, scope, fields, hadFiles) {
      const drafts = readAll();
      drafts[keyFor(owner, scope)] = {fields, hadFiles: Boolean(hadFiles), updatedAt: now()};
      return writeAll(drafts);
    },
    remove(owner, scope) {
      const drafts = readAll();
      delete drafts[keyFor(owner, scope)];
      return writeAll(drafts);
    },
  };
}

export function mountComposerDraft(form, {owner, t, language, storage = localStorage} = {}) {
  if (!form || form.dataset.draftMounted) return null;
  form.dataset.draftMounted = '1';
  const store = createDraftStore(storage);
  const scope = draftScope(form);
  const initial = collectDraftFields(form).fields;
  const found = store.find(owner, scope);
  let pending = found && !sameFields(found.draft.fields, initial) ? found : null;
  let timer = null;
  let saveFailed = false;

  const status = document.createElement('p');
  status.className = 'draft-status';
  status.setAttribute('aria-live', 'polite');
  form.append(status);

  const saveNow = () => {
    clearTimeout(timer);
    timer = null;
    if (pending) return;
    const {fields, hadFiles} = collectDraftFields(form);
    if (sameFields(fields, initial)) {
      store.remove(owner, scope);
      status.textContent = '';
      return;
    }
    const saved = store.save(owner, scope, fields, hadFiles);
    if (saved) {
      saveFailed = false;
      status.textContent = t('Draft saved on this device.');
    } else if (!saveFailed) {
      saveFailed = true;
      status.textContent = t('Draft could not be saved on this device.');
    }
  };
  const scheduleSave = immediate => {
    if (immediate) saveNow();
    else {
      clearTimeout(timer);
      timer = setTimeout(saveNow, 300);
    }
  };
  form.addEventListener('input', () => scheduleSave(false));
  form.addEventListener('change', () => scheduleSave(true));
  form.closest('dialog')?.addEventListener('close', saveNow);

  if (pending) {
    const banner = document.createElement('div');
    banner.className = 'draft-banner';
    banner.setAttribute('role', 'status');
    const heading = document.createElement('strong');
    heading.textContent = t('You have an unsaved draft.');
    const detail = document.createElement('p');
    const savedAt = new Date(pending.draft.updatedAt)
      .toLocaleString(language, {dateStyle: 'medium', timeStyle: 'short'});
    detail.textContent = `${savedAt} · ${t('Drafts are saved on this device for 7 days.')}`;
    banner.append(heading, detail);
    if (pending.draft.hadFiles) {
      const files = document.createElement('p');
      files.textContent = t('Photos and evidence documents are not saved in drafts. Please attach them again.');
      banner.append(files);
    }
    const actions = document.createElement('div');
    actions.className = 'draft-actions';
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'button small';
    restore.textContent = t('Restore draft');
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'button small outline';
    discard.textContent = t('Discard draft');
    const settle = () => {
      if (pending.fromGuest) store.remove('guest', scope);
      pending = null;
      banner.remove();
    };
    restore.addEventListener('click', () => {
      applyDraftFields(form, pending.draft.fields);
      settle();
      saveNow();
      status.textContent = t('Draft restored.');
    });
    discard.addEventListener('click', () => {
      store.remove(owner, scope);
      settle();
      status.textContent = t('Draft discarded.');
    });
    actions.append(restore, discard);
    banner.append(actions);
    form.prepend(banner);
  }

  return {
    clear() {
      clearTimeout(timer);
      pending = null;
      store.remove(owner, scope);
      if (owner !== 'guest') store.remove('guest', scope);
    },
  };
}
