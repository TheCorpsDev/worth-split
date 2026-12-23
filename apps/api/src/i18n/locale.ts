import { z } from 'zod';

/** Le lingue dell'app e delle email. Vivono in `user_settings.locale`. */
export const locales = ['it-IT', 'en-GB'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'it-IT';
export const localeSchema = z.enum(locales);

/** Lingua dell'account, da aggiungere a una lettura (o a un RETURNING) di `users`. */
export const localeColumn = `COALESCE((SELECT s.locale FROM user_settings s WHERE s.user_id=users.id),'${defaultLocale}') AS locale`;
/** La stessa colonna dove `users` si chiama `u`. */
export const localeColumnU = localeColumn.replace('users.id', 'u.id');

/**
 * I testi del server nelle due lingue. L'italiano fa da modello: una chiave che
 * manca, o è di troppo, in inglese non passa il controllo dei tipi.
 */
export function bilingual<T extends object>(texts: { it: T; en: NoInfer<T> }): (locale: Locale) => T {
  return (locale) => (locale === 'en-GB' ? texts.en : texts.it);
}
