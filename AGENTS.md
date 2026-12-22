# Memoria del progetto

## Prodotto e architettura

- Worth Split è un'app personale, mobile-first e multi-account per gestire l'allocazione virtuale del patrimonio: non è un'app di budgeting.
- Il monorepo npm contiene `apps/web` (React 19, Vite, React Router, TanStack Query e PWA) e `apps/api` (Node.js, Fastify, Zod e PostgreSQL). Entrambe le app sono compilabili e distribuibili separatamente.
- PostgreSQL è la fonte di verità. Gli importi sono sempre centesimi interi: `bigint` nel database e stringhe JSON ai confini dell'API. Non convertire importi in `number` per calcoli finanziari.
- Le migrazioni SQL in `apps/api/src/db/migrations` sono versionate e forward-only; per il deploy devono rimanere backward-compatible.
- Tutti i dati finanziari sono isolati per `user_id`. L'amministratore può gestire gli account, ma non leggere i dati finanziari degli altri utenti. È comunque un ruolo di fiducia: password temporanea e cambio dell'email di accesso gli danno il controllo dell'account, quindi ogni azione del genere chiude le sessioni, revoca i link in sospeso e avvisa l'utente.

## Invarianti di dominio

- I saldi dei bucket sono una cache: ogni mutazione aggiorna il saldo e registra operazioni/voci immutabili nella stessa transazione.
- Trasferimenti, distribuzioni e ribilanciamenti devono essere atomici; il server blocca i bucket interessati e ricalcola i valori critici, senza fidarsi delle anteprime client.
- I totali della dashboard considerano solo bucket attivi, non archiviati e con `include_in_total=true`.
- L'autenticazione usa cookie HttpOnly con token di sessione opaco; nel database è memorizzato solo l'hash SHA-256. Non esiste registrazione pubblica.

## Spese pianificate

- Le spese pianificate sono implementate nelle tabelle `planned_expenses`, `planned_expense_occurrences`, `planned_expense_payments` e `planned_expense_estimated_total_visibility`; devono essere incluse e validate in backup/import.
- Supportano importo fisso o stimato, categorie, frequenza mensile/bimestrale/trimestrale/semestrale/annuale/una tantum e regole di scadenza. Le occorrenze e i pagamenti sono separati per mantenere traccia degli addebiti effettivi.
- Una spesa può essere esclusa dal totale stimato a partire da un mese. La home mostra, per bucket, il saldo al netto delle spese pianificate aperte del mese.
- Per una spesa stimata aperta, il valore **da pagare** è il residuo `max(stima − addebiti già registrati, 0)`. Il riepilogo, il dettaglio per bucket e l'ordinamento usano il residuo; la card mostra il residuo in grande e, con un pallino verde, il totale già registrato. Non usare l'importo iniziale al posto del residuo in questi punti.
- Non eliminare un bucket che abbia spese pianificate attive: l'API restituisce `BUCKET_HAS_ACTIVE_PLANNED_EXPENSES`.

## Tipi di bucket

- Il tipo (`spending`, `saving`, `goal`, `investment`, `pension`, `cash`, `other`) è solo un'etichetta con icona e colore di partenza: non cambia saldi, totali o calcoli. L'elenco vive in `apps/api/src/services/bucketTypes.ts` e in `apps/web/src/lib/bucketTypes.ts`; un test verifica che coincida con l'enum `bucket_type` delle migrazioni. Per aggiungerne uno serve `ALTER TYPE bucket_type ADD VALUE` in una nuova migrazione (compatibile all'indietro) più i due elenchi.

## Logo dei bucket

- Il logo è opzionale (`logo`, `logo_mime`, `logo_updated_at` su `buckets`), solo raster, massimo 64 KB. Nei JSON compare solo `logoVersion`; l'immagine si legge da `GET /api/buckets/:id/logo`, riservato al proprietario (nessuna eccezione per l'amministratore).
- `POST`/`PATCH /api/buckets` trattano `logo` assente come "invariato" e `null` come "rimuovi": non riscrivere mai il logo con un valore di default. Il logo è incluso in backup/import. Lo sfondo della tessera è una scelta dell'utente (`logo_background`: `auto`, `white`, `black`, `color`; assente nelle PATCH = invariato): con `auto` il client sceglie bianco, o scuro se il logo è bianco su trasparente. Creazione e modifica del bucket passano entrambe dall'editor completo in Impostazioni → Bucket (`/impostazioni/bucket/nuovo` o `/:id`, con `state.from` per tornare al punto di partenza).

## Istituti e riconciliazione

- `institution`, `product_type` e `account_reference` su `buckets` sono facoltativi e indipendenti: in `PATCH /api/buckets/:id` un campo assente resta invariato, `null` o testo vuoto lo cancella. I bucket con lo stesso istituto (nome uguale senza distinguere maiuscole e spazi) formano un gruppo.
- La riconciliazione (`institution_checks`, `GET /api/institutions`, `PUT /api/institutions/check`) confronta il saldo letto in banca con la somma di **tutti** i bucket attivi dell'istituto, anche quelli con `include_in_total=false`. È solo lettura: non cambia saldi e non crea operazioni. Le verifiche sono incluse in backup/import e azzerate da entrambi i reset.

## Notifiche email

- Per utente; i primi due avvisi sono spenti di default: colonne `notify_stale_reminder` e `stale_reminder_sent_at` su `user_settings` (migrazione 028); `GET`/`PUT /api/notifications` (`emailAvailable` dice se il server ha l'SMTP). Il flag è in backup/import (`notifyStaleReminder`); l'importazione riparte il conteggio dei 7 giorni.
- Promemoria «nessun aggiornamento da 7 giorni»: un lavoro orario in `services/reminders.ts`, avviato solo da `server.ts` (`buildApp(config,{reminders:true})`), solo se l'SMTP è configurato e solo dalle 9 alle 21 ora italiana. «Aggiornamento» = qualsiasi operazione o verifica con la banca; si conta anche l'ultimo promemoria (e l'attivazione dell'interruttore), quindi al massimo una email a settimana. L'email non contiene mai importi e un invio fallito non viene segnato come inviato.
- Scadenze delle spese previste: interruttore `notify_planned_due` (migrazione 029, in backup/import). Lo stesso lavoro orario (`services/reminderJob.ts`) cerca le spese aperte con scadenza da oggi a 3 giorni (calendario italiano), escluse archiviate, escluse dal totale stimato, completate o già coperte dai pagamenti; manda una sola email per utente con nomi e giorni (mai importi). `planned_expense_due_notices` ricorda cosa è già stato annunciato (stato di consegna, non dati utente: fuori dal backup, sparisce con la spesa). Le regole del calendario (`dueDateFor`, `isActiveInMonth`…) stanno in `services/plannedSchedule.ts`, condivise con le rotte.
- Bucket da aggiornare (migrazione 032, `services/balanceReminders.ts`): ogni bucket può avere un calendario (`update_reminder_months` 1/2/3/6/12 e `update_reminder_start_on`, entrambi o nessuno). Le ricorrenze sono sempre `inizio + k × mesi`, calcolate in codice: un aggiornamento in ritardo non sposta la data e il 31 non scivola. Il bucket è «da controllare» se `balance_confirmed_at` è precedente all'ultima ricorrenza. Lo aggiornano solo la rettifica manuale (`/adjust`), la conferma (`POST /api/buckets/:id/confirm-balance`, nessuna operazione) e una verifica dell'istituto che quadra; non trasferimenti, distribuzioni, ribilanciamenti o pagamenti previsti (anche questi ultimi sono `adjustment`: non dedurre l'aggiornamento dallo storico). In `POST`/`PATCH` il campo è `updateReminder` (`{everyMonths,startOn}`; assente = invariato, `null` = togli). Calendario e `balance_confirmed_at` sono in backup/import; `update_reminder_notified_on` è stato di consegna e resta fuori. L'interruttore email `notify_balance_reminder` è acceso di default perché senza calendario non parte nulla; l'avviso nell'app c'è anche senza SMTP.
- Le email nuove riusano `message()` di `passwordLinks.ts`, il mailer con i suoi limiti e la pagina Impostazioni → Notifiche.

## Operatività

- Su telefono il pulsante finale di una pagina o di un foglio resta sempre visibile in basso: nelle pagine va dentro `.flow-foot` (o nel `footer` di `SettingsPanel`), nei fogli dentro `.edit-actions`, `.confirm-actions` o `.flow-foot`, sempre come ultimo elemento. Le regole sono in `components.css`.
- Documentazione di riferimento: `README.md` per sviluppo/deploy e `docs/architecture.md` per le decisioni architetturali.
- In locale: `npm run dev`; migrazioni e bootstrap: `npm run migrate -w @worth-split/api` e `npm run bootstrap -w @worth-split/api`.
- La PWA memorizza soltanto la shell statica. Le API sono `NetworkOnly`: nessuna mutazione finanziaria offline o riconciliazione conflitti nell'MVP.

# Contribution checks

Before considering a feature complete, run `npm run check` from the repository root. This runs linting, type checks, tests, and production builds for both workspaces. Fix every failure before handing the feature off.
