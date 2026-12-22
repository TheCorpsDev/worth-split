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

export const kindLabels: Record<string, string> = {
  transfer: 'Trasferimento',
  distribution: 'Distribuzione',
  adjustment: 'Rettifica',
  rebalance: 'Ribilanciamento',
};

export type MovementRow = {
  day: string; time: string; kind: string; bucketName: string; amountCents: string; balanceAfterCents: string; note: string | null;
};

export const movementsHeader = ['Data', 'Ora', 'Tipo', 'Bucket', 'Importo', 'Saldo dopo', 'Nota'];

/** One line per bucket touched by a movement, newest first as in the app. */
export const movementsCsv = (rows: MovementRow[]): string => toCsv(movementsHeader, rows.map((row) => [
  row.day, row.time, csvText(kindLabels[row.kind] ?? row.kind), csvText(row.bucketName), csvAmount(row.amountCents), csvAmount(row.balanceAfterCents), csvText(row.note),
]));
