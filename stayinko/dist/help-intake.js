import {createDataClient} from './auth.js';
import {referenceCard, saveReference} from './help-receipts.js';

function seoulDateRange() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone:'Asia/Seoul', year:'numeric', month:'numeric', day:'numeric',
  }).formatToParts().map(({type,value}) => [type,value]));
  const start = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
  const isoDate = value => value.toISOString().slice(0,10);
  const min = isoDate(start);
  start.setUTCDate(start.getUTCDate() + 90);
  return {min,max:isoDate(start)};
}

export async function mountIntake(container, demo, selected) {
  const client = await createDataClient({requireHelp:true});
  if (!client) return;

  container.innerHTML = `<h2>Request local help</h2>
    <p>The pilot operator can use your email to follow up about this request. Submitting does not confirm a booking or charge you.</p>
    <form class="form card">
      <label>Service<select name="service" required>
        <option value="">Choose a service</option><option value="airport">Airport</option>
        <option value="hospital">Hospital</option><option value="gov">Paperwork</option><option value="translate">Translation</option>
      </select></label>
      <label>City<select name="city" required><option>Seoul</option><option>Busan</option><option>Daejeon</option><option>Gwangju</option></select></label>
      <label>Preferred date<input type="date" name="date" required></label>
      <label>Contact email<input type="email" name="email" maxlength="254" autocomplete="email" required></label>
      <label><span><input type="checkbox" name="consent" required> I agree to share my email with the pilot operator for this request.</span></label>
      <button class="button">Submit request</button><output aria-live="polite"></output>
    </form><div data-receipt></div>`;
  demo.hidden = true;
  const form = container.querySelector('form');
  const submit = form.querySelector('button');
  const output = form.querySelector('output');
  Object.assign(form.elements.date, seoulDateRange());
  form.elements.service.value = [...form.elements.service.options].some(option => option.value === selected) ? selected : '';
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const fields = new FormData(form);
    submit.disabled = true;
    output.textContent = 'Submitting…';
    try {
      const {data, error} = await client.rpc('submit_help_request', {
        p_service: fields.get('service'), p_city: fields.get('city'), p_date: fields.get('date'),
        p_email: fields.get('email'), p_consent: fields.has('consent'),
      });
      if (error?.code === 'PT429') {
        output.textContent = error.details === 'daily_limit'
          ? 'This email has reached the 24-hour limit. Try again later.'
          : 'Too many requests for this email in a short time. Try again in 15 minutes.';
        return;
      }
      if (error || !data) {
        output.textContent = {
          '22023':'Check your email and choose a date within the next 90 days.',
          'P0001':'This email has reached the daily request limit.',
        }[error?.code] || 'Your request could not be confirmed. Please try again later.';
        return;
      }
      form.reset();
      const saved = saveReference(data);
      const receipt = container.querySelector('[data-receipt]');
      const heading = document.createElement('h3');
      heading.tabIndex = -1;
      heading.textContent = 'Request received';
      const description = document.createElement('p');
      description.textContent = saved ? 'Your reference is saved in My on this browser.' : 'Copy your reference before leaving this page.';
      receipt.replaceChildren(heading, description, referenceCard(data));
      form.hidden = true;
      heading.focus();
    } catch {
      output.textContent = 'Your request could not be confirmed. Please try again later.';
    } finally {
      submit.disabled = false;
    }
  });
}
