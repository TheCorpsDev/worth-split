import { bilingual } from './locale.js';

/** Testi delle email. Mai importi: una casella di posta è meno riservata dell'app. */
export const emailTexts = bilingual({
  it: {
    greeting: (name: string | null) => (name ? `Ciao ${name},` : 'Ciao,'),
    fallbackLink: 'Se il pulsante non funziona, copia questo link nel browser:',
    openApp: 'Apri Worth Split',
    invite: {
      title: 'Il tuo account è pronto',
      body: 'È stato creato per te un account su Worth Split. Scegli la tua password per iniziare: il link è valido per 7 giorni e può essere usato una sola volta.',
      action: 'Scegli la password',
      footer: 'Se non ti aspettavi questo invito, puoi ignorare questa email.',
    },
    reset: {
      title: 'Reimposta la password',
      body: 'Abbiamo ricevuto una richiesta per reimpostare la password del tuo account. Il link è valido per 1 ora e può essere usato una sola volta.',
      action: 'Reimposta la password',
      footer: 'Se non hai richiesto tu il reset, ignora questa email: la tua password resta invariata.',
    },
    emailChanged: {
      title: 'Email di accesso modificata',
      body: (when: string) => `Il ${when} un amministratore ha cambiato l’indirizzo email con cui accedi al tuo account. Questo indirizzo non è più collegato all’account, tutte le sessioni sono state chiuse e le chiavi degli assistenti AI revocate.`,
      unexpected: 'Se non te lo aspettavi, contatta subito l’amministratore.',
    },
    passwordChanged: {
      title: 'Password modificata',
      byAdmin: (when: string) => `Il ${when} un amministratore ha reimpostato la password del tuo account con una password temporanea. Tutte le sessioni sono state chiuse e le chiavi degli assistenti AI revocate.`,
      byUser: (when: string) => `Il ${when} la password del tuo account è stata modificata.`,
      unexpected: 'Se non sei stato tu, contatta subito l’amministratore.',
    },
    agentKeyCreated: {
      title: 'Nuova chiave per un assistente AI',
      body: (when: string, name: string) => `Il ${when} è stata creata la chiave «${name}». Chi la possiede può leggere i dati del tuo account da un assistente AI, ma non modificarli.`,
      unexpected: 'Se non sei stato tu, cambia subito la password: tutte le chiavi vengono revocate.',
    },
    stale: {
      title: 'Ricordati di aggiornare i tuoi bucket',
      body: (days: number) => `Sono passati almeno ${days} giorni dall’ultimo aggiornamento. Se qualcosa è cambiato, registra i movimenti o controlla il saldo in banca: bastano due minuti.`,
      footer: 'Ricevi questa email perché hai attivato i promemoria. Puoi disattivarli da Impostazioni → Notifiche.',
    },
    plannedDue: {
      title: (count: number) => (count > 1 ? `${count} spese in scadenza` : 'Una spesa in scadenza'),
      body: (count: number): string => (count > 1 ? 'Queste spese previste scadono nei prossimi giorni e risultano ancora da pagare:' : 'Questa spesa prevista scade nei prossimi giorni e risulta ancora da pagare:'),
      today: 'oggi',
      footer: 'Ricevi questa email perché hai attivato gli avvisi sulle scadenze. Puoi disattivarli da Impostazioni → Notifiche.',
    },
    balance: {
      title: (names: string[]) => (names.length > 1 ? `${names.length} bucket da aggiornare` : `È ora di aggiornare ${names[0]}`),
      body: (count: number): string => (count > 1 ? 'È il momento di controllare il saldo di questi bucket:' : 'È il momento di controllare il saldo di questo bucket:'),
      howTo: 'Se è cambiato, correggilo nell’app; se è già giusto, confermalo con un tocco.',
      footer: 'Ricevi questa email perché hai impostato un promemoria sul bucket. Puoi toglierlo dal bucket o spegnere queste email da Impostazioni → Notifiche.',
    },
  },
  en: {
    greeting: (name) => (name ? `Hi ${name},` : 'Hi,'),
    fallbackLink: 'If the button doesn’t work, copy this link into your browser:',
    openApp: 'Open Worth Split',
    invite: {
      title: 'Your account is ready',
      body: 'A Worth Split account has been created for you. Choose your password to get started: the link is valid for 7 days and works only once.',
      action: 'Choose your password',
      footer: 'If you weren’t expecting this invitation, you can ignore this e-mail.',
    },
    reset: {
      title: 'Reset your password',
      body: 'We received a request to reset the password of your account. The link is valid for 1 hour and works only once.',
      action: 'Reset your password',
      footer: 'If you didn’t ask for this, ignore this e-mail: your password stays the same.',
    },
    emailChanged: {
      title: 'Sign-in e-mail changed',
      body: (when) => `On ${when}, an administrator changed the e-mail address you sign in with. This address is no longer linked to the account, all sessions have been closed and the keys of AI assistants revoked.`,
      unexpected: 'If you weren’t expecting this, contact the administrator right away.',
    },
    passwordChanged: {
      title: 'Password changed',
      byAdmin: (when) => `On ${when}, an administrator reset the password of your account to a temporary one. All sessions have been closed and the keys of AI assistants revoked.`,
      byUser: (when) => `On ${when}, the password of your account was changed.`,
      unexpected: 'If this wasn’t you, contact the administrator right away.',
    },
    agentKeyCreated: {
      title: 'New key for an AI assistant',
      body: (when, name) => `On ${when}, the key “${name}” was created. Whoever holds it can read your account’s data from an AI assistant, but not change it.`,
      unexpected: 'If this wasn’t you, change your password right away: every key is revoked.',
    },
    stale: {
      title: 'Remember to update your buckets',
      body: (days) => `It has been at least ${days} days since your last update. If something has changed, record your operations or check the bank balance: it only takes two minutes.`,
      footer: 'You receive this e-mail because you turned on reminders. You can turn them off in Settings → Notifications.',
    },
    plannedDue: {
      title: (count) => (count > 1 ? `${count} expenses due soon` : 'An expense is due soon'),
      body: (count) => (count > 1 ? 'These planned expenses are due in the next few days and are still to be paid:' : 'This planned expense is due in the next few days and is still to be paid:'),
      today: 'today',
      footer: 'You receive this e-mail because you turned on due date alerts. You can turn them off in Settings → Notifications.',
    },
    balance: {
      title: (names) => (names.length > 1 ? `${names.length} buckets to update` : `Time to update ${names[0]}`),
      body: (count) => (count > 1 ? 'It’s time to check the balance of these buckets:' : 'It’s time to check the balance of this bucket:'),
      howTo: 'If it has changed, correct it in the app; if it is already right, confirm it with one tap.',
      footer: 'You receive this e-mail because you set a reminder on the bucket. You can remove it from the bucket, or turn these e-mails off in Settings → Notifications.',
    },
  },
});
