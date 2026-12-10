/** Moedas: código ISO 4217, nome em português e moeda local de cada país */

const EURO = 'AT BE BG HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES MC SM VA AD ME XK';

const BY_COUNTRY: Record<string, string> = {
  ...Object.fromEntries(EURO.split(' ').map((c) => [c, 'EUR'])),
  BR: 'BRL', US: 'USD', GB: 'GBP', CH: 'CHF', LI: 'CHF',
  AR: 'ARS', CL: 'CLP', UY: 'UYU', PY: 'PYG', BO: 'BOB', PE: 'PEN', CO: 'COP', EC: 'USD', VE: 'VES',
  MX: 'MXN', CA: 'CAD', CU: 'CUP', DO: 'DOP', PA: 'USD', CR: 'CRC', GT: 'GTQ', JM: 'JMD', PR: 'USD',
  AU: 'AUD', NZ: 'NZD', FJ: 'FJD',
  JP: 'JPY', CN: 'CNY', KR: 'KRW', TW: 'TWD', HK: 'HKD', MO: 'MOP', TH: 'THB', SG: 'SGD', MY: 'MYR',
  ID: 'IDR', VN: 'VND', PH: 'PHP', KH: 'KHR', IN: 'INR', LK: 'LKR', NP: 'NPR', MV: 'MVR',
  AE: 'AED', QA: 'QAR', SA: 'SAR', OM: 'OMR', BH: 'BHD', KW: 'KWD', IL: 'ILS', JO: 'JOD', LB: 'LBP',
  EG: 'EGP', MA: 'MAD', TN: 'TND', ZA: 'ZAR', KE: 'KES', TZ: 'TZS', NA: 'NAD', MU: 'MUR', CV: 'CVE', AO: 'AOA', MZ: 'MZN',
  TR: 'TRY', CZ: 'CZK', HU: 'HUF', PL: 'PLN', RO: 'RON', DK: 'DKK', SE: 'SEK', NO: 'NOK', IS: 'ISK',
  RS: 'RSD', BA: 'BAM', AL: 'ALL', MK: 'MKD', MD: 'MDL', UA: 'UAH', RU: 'RUB', GE: 'GEL', AM: 'AMD', AZ: 'AZN',
};

/** Moedas oferecidas na lista (as mais comuns em viagem primeiro) */
export const COMMON_CURRENCIES = [
  'BRL', 'USD', 'EUR', 'GBP', 'CHF', 'ARS', 'CLP', 'UYU', 'PEN', 'COP', 'MXN', 'CAD', 'AUD', 'NZD',
  'JPY', 'CNY', 'KRW', 'THB', 'SGD', 'AED', 'ZAR', 'TRY', 'CZK', 'HUF', 'PLN', 'DKK', 'SEK', 'NOK',
  'ISK', 'EGP', 'MAD', 'ILS', 'INR', 'HKD',
];

export const HOME_CURRENCY = 'BRL';

export function currencyForCountry(iso2: string | undefined): string | undefined {
  return iso2 ? BY_COUNTRY[iso2.toUpperCase()] : undefined;
}

let names: Intl.DisplayNames | null = null;
export function currencyName(code: string): string {
  try {
    names ??= new Intl.DisplayNames(['pt-BR'], { type: 'currency' });
    const n = names.of(code) ?? code;
    return n.charAt(0).toUpperCase() + n.slice(1);
  } catch {
    return code;
  }
}

/** Símbolo curto: R$, US$, €, £… */
export function currencySymbol(code: string): string {
  try {
    const part = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code })
      .formatToParts(0)
      .find((p) => p.type === 'currency');
    return part?.value ?? code;
  } catch {
    return code;
  }
}

export function fmtMoney(amount: number, code: string): string {
  try {
    return amount.toLocaleString('pt-BR', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: amount % 1 ? 2 : 0,
    });
  } catch {
    return `${code} ${amount.toLocaleString('pt-BR')}`;
  }
}

/** Soma por moeda: "£ 1.200 + € 800 + R$ 3.500" */
export type MoneyBag = Map<string, number>;

export function addTo(bag: MoneyBag, amount: number | undefined, code: string) {
  if (!amount) return;
  bag.set(code, (bag.get(code) ?? 0) + amount);
}

export function fmtBag(bag: MoneyBag, divideBy = 1): string {
  // reais primeiro, depois as outras moedas em ordem alfabética
  const entries = [...bag].filter(([, v]) => v).sort(([a], [b]) => (a === HOME_CURRENCY ? -1 : b === HOME_CURRENCY ? 1 : a.localeCompare(b)));
  return entries.map(([c, v]) => fmtMoney(v / divideBy, c)).join(' + ');
}
