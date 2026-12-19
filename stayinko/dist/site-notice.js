import {createDataClient} from './auth.js';
import {phrase} from './language.js';

// 운영자 공지 배너. 홈 상단에 켜진 공지만 언어에 맞춰 보여주고,
// 운영자 화면에서는 영어·한국어 문구를 함께 입력해 켜고 끈다.
// 마이그레이션 적용 전(RPC 없음)에는 홈에 아무것도 뜨지 않는다.
export async function mountSiteNotice(host,language) {
  const t = text => phrase(text,language);
  try {
    const client = await createDataClient();
    if (!client) { host.remove(); return; }
    const {data,error} = await client.rpc('get_site_notice')
      .abortSignal(AbortSignal.timeout(5000));
    const notice = Array.isArray(data) ? data[0] : null;
    const message = language === 'ko' ? notice?.message_ko : notice?.message_en;
    if (error || !message?.trim()) { host.remove(); return; }
    const banner = document.createElement('div');
    banner.className = 'site-notice';
    banner.setAttribute('role','status');
    const label = document.createElement('strong');
    label.textContent = t('Notice');
    const text = document.createElement('p');
    text.textContent = message.trim();
    banner.append(label,text);
    host.replaceChildren(banner);
  } catch { host.remove(); }
}

export async function mountOperatorNotice(container,client,status) {
  const t = text => phrase(text,'ko');
  const form = document.createElement('form');
  form.className = 'form card operator-notice';
  const heading = document.createElement('h2');
  heading.textContent = t('Home notice banner');
  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'account-consent';
  const toggle = document.createElement('input');
  toggle.type = 'checkbox'; toggle.name = 'enabled';
  const toggleText = document.createElement('span');
  toggleText.textContent = t('Show this notice at the top of the home page');
  toggleLabel.append(toggle,toggleText);
  const fields = {};
  for (const [name,labelText] of [['message_en','Notice in English'],['message_ko','Notice in Korean']]) {
    const label = document.createElement('label');
    label.textContent = t(labelText);
    const input = document.createElement('textarea');
    input.name = name; input.rows = 3; input.maxLength = 300;
    label.append(input);
    fields[name] = input;
    form.append(label);
  }
  const save = document.createElement('button');
  save.className = 'button'; save.textContent = t('Save notice');
  const output = document.createElement('output');
  output.setAttribute('aria-live','polite');
  form.prepend(heading,toggleLabel);
  form.append(save,output);
  container.append(form);

  save.disabled = true;
  status.textContent = t('Loading the notice…');
  try {
    const {data,error} = await client.rpc('operator_site_notice');
    if (error?.code === '42501') {
      status.textContent = '이 계정에는 운영자 권한이 없습니다.';
      form.remove();
      return;
    }
    if (error) throw error;
    const notice = Array.isArray(data) ? data[0] : null;
    toggle.checked = Boolean(notice?.enabled);
    fields.message_en.value = notice?.message_en || '';
    fields.message_ko.value = notice?.message_ko || '';
    status.textContent = '';
    save.disabled = false;
  } catch {
    status.textContent = t('Could not load the notice. Please try again.');
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const messageEn = fields.message_en.value.trim();
    const messageKo = fields.message_ko.value.trim();
    if (toggle.checked && (!messageEn || !messageKo)) {
      output.textContent = t('Enter the notice in both English and Korean before turning it on.');
      (messageEn ? fields.message_ko : fields.message_en).focus();
      return;
    }
    save.disabled = true;
    output.textContent = '';
    try {
      const {error} = await client.rpc('set_site_notice',{
        p_enabled:toggle.checked,p_message_en:messageEn,p_message_ko:messageKo,
      });
      if (error) throw error;
      output.textContent = t('Notice saved.');
    } catch {
      output.textContent = t('Could not save the notice. Please try again.');
    } finally { save.disabled = false; }
  });
}
