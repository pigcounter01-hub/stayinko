import {createDataClient} from './auth.js';

export async function submitHousing(form, fields) {
  const button = form.querySelector('button');
  const output = form.querySelector('output');
  if (button.disabled) return;
  button.disabled = true;
  output.textContent = 'Sending…';
  try {
    const client = await createDataClient({requireHelp:true});
    if (!client) throw new Error('Service unavailable');
    const {data, error} = await client.rpc('submit_housing_inquiry', {
      p_area:fields.area, p_move_in:fields.moveIn, p_months:Number(fields.months),
      p_budget:Number(fields.budget), p_email:fields.email, p_consent:fields.consent === 'yes',
    });
    if (error?.code === 'PT429') {
      output.textContent = error.details === 'daily_limit'
        ? 'This email has reached the 24-hour limit. Try again later.'
        : 'Too many inquiries for this email in a short time. Try again in 15 minutes.';
      return;
    }
    if (error || !data) {
      output.textContent = {
        '22023':'Check your email and choose a move-in date within the next year.',
        'P0001':'This email has reached the daily inquiry limit.',
      }[error?.code] || 'We could not confirm your inquiry. Please try again later.';
      return;
    }
    form.reset();
    output.textContent = `Inquiry received. Keep this reference: ${data}`;
  } catch {
    output.textContent = 'We could not confirm your inquiry. Please try again later.';
  } finally {
    button.disabled = false;
  }
}
