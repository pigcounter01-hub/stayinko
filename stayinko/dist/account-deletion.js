import {createDataClient} from './auth.js';

export async function mountAccountDeletion(container) {
  const client = await createDataClient();
  if (!client) return;
  const {data:{session},error} = await client.auth.getSession();
  if (error || !session) return;
  const button = container.querySelector('button');
  const status = container.querySelector('output');
  let pending = false;
  function show(requestedAt) {
    pending = Boolean(requestedAt);
    button.textContent = pending ? 'Cancel deletion request' : 'Request account deletion';
    status.textContent = pending ? 'Your request is awaiting review. Your account remains active during review.' : '';
  }
  container.hidden = false;
  const current = await client.rpc('account_deletion_request');
  if (current.error) {
    status.textContent = 'Could not check your request. Reload the page to try again.';
    return;
  }
  show(current.data);
  button.disabled = false;
  button.addEventListener('click',async () => {
    if (!pending && !window.confirm('Submit a request to delete your StayInKo account and associated data?')) return;
    button.disabled = true;
    try {
      const result = await client.rpc('set_account_deletion_request',{p_requested:!pending});
      if (result.error) throw result.error;
      show(result.data);
      if (!pending) status.textContent = 'Deletion request cancelled.';
    } catch {
      status.textContent = 'Could not update your request. Please try again.';
    } finally {
      button.disabled = false;
    }
  });
}
