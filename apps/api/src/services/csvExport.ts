import type { Locale } from '../i18n/locale.js';
import { csvTexts } from '../i18n/records.js';

// CSV for Italian spreadsheets: semicolon separator, decimal comma, a byte-order
// mark so Excel reads the accents as UTF-8, and CRLF line ends.

const SEPARATOR = ';';
const BOM = '\uFEFF';

/**
 * A text cell. Spreadsheets run a cell that starts with = + - @ (or a tab or
 * carriage return) as a formula, so such text gets a leading apostrophe and is
 * shown as plain text. Quotes are doubled, and a cell with a separator, quote or
 * line break is quoted.
 */
export function csvText(value: string | null | undefined): string {
  let text = value ?? '';
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Cents as a plain number with a decimal comma and no thousands separator: "-1234,50". */
export function csvAmount(cents: string | bigint): string {
  const value = BigInt(cents);
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 100n},${String(absolute % 100n).padStart(2, '0')}`;
}

export function toCsv(header: string[], rows: string[][]): string {
  return BOM + [header, ...rows].map((row) => row.join(SEPARATOR)).join('\r\n') + '\r\n';
}

export type MovementRow = {
  day: string; time: string; kind: string; bucketName: string; amountCents: string; balanceAfterCents: string; note: string | null;
};

/**
 * One line per bucket touched by a movement, newest first as in the app. Only
 * the words follow the language: with a decimal point, or a comma as separator,
 * the same file would no longer open in columns in an Italian spreadsheet.
 */
export function movementsCsv(rows: MovementRow[], locale: Locale): string {
  const { header, kinds } = csvTexts(locale);
  return toCsv(header, rows.map((row) => [
    row.day, row.time, csvText(kinds[row.kind] ?? row.kind), csvText(row.bucketName), csvAmount(row.amountCents), csvAmount(row.balanceAfterCents), csvText(row.note),
  ]));
}
