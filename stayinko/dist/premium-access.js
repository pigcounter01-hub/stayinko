import {createDataClient} from './auth.js';
import {formatCalendarDate,phrase} from './language.js';

export async function mountPremiumAccess(container,language) {
  const client = await createDataClient();
  if (!client) return;
  const {data:{session},error} = await client.auth.getSession();
  if (error) throw error;
  if (!session) return;
  const result = await client.rpc('my_premium_access').abortSignal(AbortSignal.timeout(4500));
  if (result.error) throw result.error;
  const access = result.data[0];
  const t = text=>phrase(text,language);
  const status = container.querySelector('p');
  if (!access?.is_active) {
    status.textContent = t(access ? 'Your premium access has expired.' : 'Premium is inactive.');
  } else {
    status.textContent = t('Premium expires at the end of this date in Korea time.')+' '+formatCalendarDate(access.valid_through,language);
    const benefit = document.createElement('p');
    benefit.textContent = t('The Home feed hides sponsored posts while premium is active.');
    container.append(benefit);
  }
  container.hidden = false;
}
