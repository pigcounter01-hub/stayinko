import {phrase} from './language.js';

const key = 'stayinko-help-receipts';
export const referencePattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function references() {
  try {
    const entries = JSON.parse(localStorage.getItem(key));
    return Array.isArray(entries) ? entries.filter(value => typeof value === 'string' && referencePattern.test(value)) : [];
  } catch {
    return [];
  }
}

export function saveReference(reference) {
  if (typeof reference !== 'string' || !referencePattern.test(reference)) return false;
  try {
    localStorage.setItem(key, JSON.stringify([reference, ...references().filter(item => item !== reference)].slice(0, 20)));
    return true;
  } catch {
    return false;
  }
}

export function referenceCard(reference,language = 'en') {
  const t = text => phrase(text,language);
  const card = document.createElement('div');
  card.className = 'card help-receipt';
  const code = document.createElement('code');
  code.textContent = reference;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'button outline';
  copy.textContent = t('Copy reference');
  const notice = document.createElement('span');
  notice.setAttribute('role', 'status');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(reference);
      notice.textContent = t('Reference copied.');
    } catch {
      notice.textContent = t('Select the reference above to copy it.');
    }
  });
  card.append(code, copy, notice);
  return card;
}

export function mountReferences(container,language) {
  const saved = references();
  if (!saved.length) return;
  container.querySelector('[data-reference-list]').replaceChildren(...saved.map(reference=>referenceCard(reference,language)));
}
