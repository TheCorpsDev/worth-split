import { bilingual } from './locale.js';

/**
 * Note che l'app scrive da sola nel registro, quando l'utente non ne mette una.
 * Si salvano nella lingua di quel momento e non si riscrivono più.
 */
export const noteTexts = bilingual({
  it: {
    rebalance: 'Ribilanciamento smart',
    plannedPayment: (name: string) => `Spesa prevista: ${name}`,
    plannedCorrection: (name: string) => `Rettifica spesa prevista: ${name}`,
    plannedCancellation: (name: string) => `Annullamento spesa prevista: ${name}`,
    fullCancellation: 'Annullamento completo',
  },
  en: {
    rebalance: 'Smart rebalance',
    plannedPayment: (name) => `Planned expense: ${name}`,
    plannedCorrection: (name) => `Planned expense adjustment: ${name}`,
    plannedCancellation: (name) => `Planned expense cancelled: ${name}`,
    fullCancellation: 'Cancelled in full',
  },
});

/** Intestazioni, tipi e nome del file CSV. Separatori e numeri restano quelli italiani in entrambe le lingue. */
export const csvTexts = bilingual({
  it: {
    fileName: 'movimenti',
    header: ['Data', 'Ora', 'Tipo', 'Bucket', 'Importo', 'Saldo dopo', 'Nota'],
    kinds: { transfer: 'Trasferimento', distribution: 'Distribuzione', adjustment: 'Rettifica', rebalance: 'Ribilanciamento' } as Record<string, string>,
  },
  en: {
    fileName: 'operations',
    header: ['Date', 'Time', 'Type', 'Bucket', 'Amount', 'Balance after', 'Note'],
    kinds: { transfer: 'Transfer', distribution: 'Distribution', adjustment: 'Adjustment', rebalance: 'Rebalance' },
  },
});
