import {createDataClient} from './auth.js';
import {interfaceLanguage,phrase} from './language.js';

const language = interfaceLanguage();
const t = english => phrase(english,language);

// 계정 삭제 요청·취소. 계정이 삭제되면 방 글 증빙 문서도 함께 삭제된다.
export async function mountAccountDeletion(section) {
  const client = await createDataClient();
  if (!client) return;
  const {data} = await client.auth.getSession();
  if (!data?.session?.user) return;
  const button = section.querySelector('button');
  const output = section.querySelector('output');
  const note = document.createElement('p');
  note.textContent = t('When your account is deleted, your room post evidence documents are deleted too.');
  const accessNote = document.createElement('p');
  accessNote.textContent = t('You can cancel this request until an operator processes it. After deletion, you cannot log in with this account again.');
  section.insertBefore(note,button);
  section.insertBefore(accessNote,button);
  section.hidden = false;

  let requestedAt = null;
  async function refresh() {
    const {data:current,error} = await client.rpc('account_deletion_request');
    if (error) throw error;
    requestedAt = current;
    button.disabled = false;
    button.textContent = t(requestedAt
      ? 'Cancel account deletion request' : 'Request account deletion');
    if (requestedAt) output.textContent = t('Account deletion requested. An operator will process it.');
  }
  button.addEventListener('click',async () => {
    if (!requestedAt && !window.confirm(
      t('Delete your account? An operator will delete your account and your room post evidence documents.'))) return;
    button.disabled = true;
    try {
      const {error} = await client.rpc('set_account_deletion_request',
        {p_requested:!requestedAt});
      if (error) throw error;
      output.textContent = t(requestedAt
        ? 'Account deletion request cancelled.'
        : 'Account deletion requested. An operator will process it.');
      await refresh();
    } catch {
      output.textContent = t('Could not update your account deletion request. Please try again.');
      button.disabled = false;
    }
  });
  try {
    await refresh();
  } catch {
    output.textContent = t('Could not update your account deletion request. Please try again.');
    // 상태 조회가 한 번 실패해도 버튼을 눌러 다시 시도할 수 있게 연다.
    button.disabled = false;
    button.onclick = () => location.reload();
  }
}
