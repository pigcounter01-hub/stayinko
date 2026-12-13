export const meetupCurrencies = ['KRW','USD','EUR','JPY','GBP'];
const wholeUnitCurrencies = new Set(['KRW','JPY']);

export function meetupFeeMinor(amount,currency) {
  if (!meetupCurrencies.includes(currency)) return null;
  const decimals = !wholeUnitCurrencies.has(currency);
  const pattern = decimals ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/;
  if (!pattern.test(amount)) return null;
  const [units, fraction=''] = amount.split('.');
  const minor = decimals ? Number(units)*100+Number(fraction.padEnd(2,'0')) : Number(units);
  return minor<=10000000 ? minor : null;
}

export function formatMeetupFee(minor,currency,language) {
  const units = wholeUnitCurrencies.has(currency) ? minor : minor/100;
  return new Intl.NumberFormat(language,{style:'currency',currency,currencyDisplay:'code'}).format(units);
}
