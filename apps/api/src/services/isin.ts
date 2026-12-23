import { z } from 'zod';

/** ISIN with its check digit (Luhn over the letters written as numbers), so a typo never reaches a price source. */
export function isValidIsin(value: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(value)) return false;
  const digits = [...value].map((char) => parseInt(char, 36).toString()).join('');
  let sum = 0;
  [...digits].reverse().forEach((digit, index) => {
    const doubled = Number(digit) * (index % 2 === 1 ? 2 : 1);
    sum += doubled > 9 ? doubled - 9 : doubled;
  });
  return sum % 10 === 0;
}

export const isinSchema = z.string().trim().toUpperCase().refine(isValidIsin, 'Invalid ISIN');
