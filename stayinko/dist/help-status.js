import {createDataClient} from './auth.js';
import {phrase} from './language.js';
import {mountReferences,referencePattern,references} from './help-receipts.js';

const captions = {
  requested:'Received. An operator has yet to accept your request.',
  accepted:'Accepted. Your request is being handled.',
  cancelled:'Cancelled. This request is closed.',
  completed:'Completed. The operator has marked this request complete.',
};

export async function mountHelpStatus(container,language) {
  const t = text => phrase(text,language);
  const form = container.querySelector('form');
  const input = form.elements.reference;
  const button = form.querySelector('button');
  const output = form.querySelector('output');
  const referenceList = container.closest('details')?.querySelector('[data-help-references]');
  if (referenceList) mountReferences(referenceList,language);
  const client = await createDataClient({requireHelp:true});
  if (!client) throw new Error('Help is unavailable.');
  const [latestReference] = references();
  const badge = container.closest('details')?.querySelector('[data-latest-help-state]');
  const labels = {requested:'Received',accepted:'In progress',completed:'Completed',cancelled:'Cancelled'};
  const lookup = reference => client.rpc('help_request_status',{p_reference:reference})
    .abortSignal(AbortSignal.timeout(5000));
  if (badge && latestReference) {
    badge.textContent = t('Checking…');
    const list = container.closest('details').querySelector('[data-reference-list]');
    const saved = [...new Set(references())];
    Promise.all(saved.map(async reference=>{
      try {
        const {data,error} = await lookup(reference);
        return !error && Object.hasOwn(labels,data) ? data : null;
      } catch {
        return null;
      }
    })).then(states=>{
      const active = states.filter(state=>state==='accepted').length;
      const activeLabel = language==='ko' ? active+t('in progress') : active+' '+t('in progress');
      badge.textContent = states.every(Boolean) ? activeLabel : t('Check status');
      for (const [index,card] of [...list.children].entries()) {
        if (!states[index]) continue;
        const status = document.createElement('strong');
        status.textContent = t(labels[states[index]]);
        card.prepend(status);
      }
    });
  }
  if (latestReference) {
    const useLatest = document.createElement('button');
    useLatest.type = 'button';
    useLatest.className = 'button outline';
    useLatest.textContent = t('Use latest saved reference');
    useLatest.addEventListener('click',()=>{
      if (button.disabled) return;
      input.value = latestReference;
      form.requestSubmit(button);
    });
    button.after(useLatest);
  }
  button.disabled = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const reference = input.value.trim();
    if (!referencePattern.test(reference)) {
      output.textContent = t('Enter the full reference number from your receipt.');
      return;
    }
    button.disabled = true;
    output.textContent = t('Checking…');
    try {
      const {data, error} = await lookup(reference);
      if (error) throw error;
      output.textContent = t(Object.hasOwn(captions,data) ? captions[data] : 'No request matches this reference.');
    } catch {
      output.textContent = t('Status lookup is temporarily unavailable. Try again later.');
    } finally {
      button.disabled = false;
    }
  });
}
