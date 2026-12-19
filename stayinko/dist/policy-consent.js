import {acceptCurrentPolicy,createDataClient,needsPolicyConsent} from './auth.js';
import {phrase} from './language.js';
import {stripBase,withBase} from './base-path.js';

// 약관 버전이 바뀐 뒤 로그인하면 재동의 화면을 띄운다. 동의 기록은
// accepted_policy_version·accepted_policy_at 메타데이터에 남는다.
// 약관·개인정보 본문과 로그인·가입·운영자 화면에서는 띄우지 않는다.
const skipPaths = ['/terms','/privacy','/login','/signup'];

export async function mountPolicyConsent(language) {
  const t = text => phrase(text,language);
  const path = stripBase(location.pathname).replace(/\/$/,'') || '/';
  if (skipPaths.includes(path) || path.startsWith('/operator')) return;
  let client;
  try {
    client = await createDataClient();
    if (!client) return;
    const {data,error} = await client.auth.getSession();
    if (error || !needsPolicyConsent(data?.session?.user)) return;
  } catch { return; }

  const dialog = document.createElement('dialog');
  dialog.className = 'post-editor policy-consent';
  dialog.setAttribute('aria-labelledby','policy-consent-title');
  const heading = document.createElement('h2');
  heading.id = 'policy-consent-title';
  heading.textContent = t('Terms have changed');
  const intro = document.createElement('p');
  intro.textContent = t('Please review and accept the updated Terms of Service and Privacy Policy to keep using StayInKo.');
  const links = document.createElement('p');
  links.className = 'buttons';
  for (const [label,href] of [['Terms of Service','/terms/'],['Privacy Policy','/privacy/']]) {
    const link = document.createElement('a');
    link.className = 'button outline';
    link.href = href; link.target = '_blank'; link.rel = 'noopener';
    link.textContent = t(label);
    links.append(link);
  }
  const label = document.createElement('label');
  label.className = 'account-consent';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  const labelText = document.createElement('span');
  labelText.textContent = t('I agree to the updated terms and privacy policy.');
  label.append(checkbox,labelText);
  const actions = document.createElement('div');
  actions.className = 'buttons';
  const agree = document.createElement('button');
  agree.type = 'button'; agree.className = 'button'; agree.disabled = true;
  agree.textContent = t('Agree and continue');
  const logout = document.createElement('button');
  logout.type = 'button'; logout.className = 'button outline';
  logout.textContent = t('Log out instead');
  actions.append(agree,logout);
  const output = document.createElement('output');
  output.setAttribute('aria-live','polite');
  dialog.append(heading,intro,links,label,actions,output);
  // 동의하거나 로그아웃하기 전에는 닫히지 않는다.
  dialog.addEventListener('cancel',event=>event.preventDefault());
  checkbox.addEventListener('change',()=>{ agree.disabled = !checkbox.checked; });
  agree.addEventListener('click',async ()=>{
    agree.disabled = logout.disabled = checkbox.disabled = true;
    output.textContent = '';
    if (await acceptCurrentPolicy(client.auth).catch(()=>false)) {
      dialog.close(); dialog.remove();
      return;
    }
    output.textContent = t('Could not save your consent. Please try again.');
    agree.disabled = logout.disabled = checkbox.disabled = false;
  });
  logout.addEventListener('click',async ()=>{
    agree.disabled = logout.disabled = true;
    try { await client.auth.signOut({scope:'local'}); } catch { /* 이동은 막지 않는다. */ }
    location.assign(withBase('/login/'));
  });
  document.body.append(dialog);
  dialog.showModal();
  checkbox.focus();
}
