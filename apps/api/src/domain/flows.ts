import { z } from 'zod';

/** Come un movimento entra nei totali di Andamento: soldi entrati, spesi o nessuno dei due. */
export const FLOW_CHOICES = ['income', 'expense', 'none'] as const;
export type FlowChoice = (typeof FLOW_CHOICES)[number];
export const flowChoiceSchema = z.enum(FLOW_CHOICES);

/**
 * Se un movimento si può contare così. Ciò che si sposta solo tra bucket non si
 * conta mai, e soldi usciti non possono essere un'entrata. Soldi entrati possono
 * invece stare tra le uscite: è un rimborso, che abbassa quanto è stato speso.
 */
export function canCountAs(netCents: bigint, choice: FlowChoice): boolean {
  if (netCents === 0n) return false;
  return netCents > 0n || choice !== 'income';
}
