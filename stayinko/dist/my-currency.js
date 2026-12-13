import {phrase} from './language.js';

export function mountMyCurrency(container,language) {
  const select = container.querySelector('[data-my-currency]');
  const status = container.querySelector('[data-currency-status]');
  const key = 'stayinko-my-currency';
  const format = new Intl.NumberFormat(language,{style:'currency',currency:'USD'});
  const prices = [...container.querySelectorAll('#my-saved [data-price-krw]')];
  let rate;
  let updateId = 0;
  try {
    select.value = localStorage.getItem(key)==='USD' ? 'USD' : 'KRW';
  } catch {
    select.value = 'KRW';
  }

  async function update() {
    const id = ++updateId;
    for (const estimate of container.querySelectorAll('.my-usd-estimate')) estimate.remove();
    status.textContent = '';
    if (select.value!=='USD') return;
    try {
      if (!rate) {
        const response = await fetch('https://api.frankfurter.dev/v1/latest?base=KRW&symbols=USD',
          {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(5000)});
        if (!response.ok) throw new Error('Rate unavailable');
        const quote = await response.json();
        if (!(Number.isFinite(quote.rates?.USD) && quote.rates.USD>0) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(quote.date)) throw new Error('Invalid rate');
        rate = quote;
      }
      if (id!==updateId) return;
      for (const price of prices) {
        const estimate = document.createElement('span');
        estimate.className = 'my-usd-estimate';
        estimate.textContent = ' · ≈ '+format.format(Number(price.dataset.priceKrw)*rate.rates.USD);
        price.after(estimate);
      }
      status.textContent = phrase('Indicative USD rate',language)+' · '+rate.date;
    } catch {
      if (id===updateId) status.textContent = phrase('USD estimate unavailable. Prices are shown in KRW.',language);
    }
  }
  select.addEventListener('change',()=>{
    try { localStorage.setItem(key,select.value); } catch {}
    update();
  });
  update();
}
