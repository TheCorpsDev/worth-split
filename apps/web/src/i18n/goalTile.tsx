import type { ReactNode } from 'react';
import { dictionary } from './dictionary';

/** Riga stretta della Home: l'importo arriva già composto, perché i centesimi possano sparire quando manca spazio. */
export const goalTile=dictionary({
  it:{missing:(amount:ReactNode)=><>mancano {amount}</>},
  en:{missing:amount=><>{amount} to go</>},
});
