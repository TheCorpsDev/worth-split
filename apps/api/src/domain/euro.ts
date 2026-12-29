import type { Locale } from '../i18n/locale.js';

/** An amount as the app writes it ("€48.230,50", "−€45,00"), without ever becoming a number. */
export function euroText(cents: bigint, locale: Locale): string {
  const absolute = cents < 0n ? -cents : cents;
  const [thousands, decimal] = locale === 'en-GB' ? [',', '.'] : ['.', ','];
  const whole = (absolute / 100n).toString().replace(/\B(?=(\d{3})+$)/g, thousands);
  return `${cents < 0n ? '−' : ''}€${whole}${decimal}${(absolute % 100n).toString().padStart(2, '0')}`;
}

/** Euros written with a dot before the cents, as `eurosPattern` accepts them: "1200", "49.9", "0.05". */
export const eurosPattern = /^\d{1,12}(\.\d{1,2})?$/;
export function centsFromEuros(euros: string): bigint {
  const [whole = '0', fraction = ''] = euros.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}
