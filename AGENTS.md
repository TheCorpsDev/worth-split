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

## PIN dell'app

- Il PIN (Impostazioni → Sicurezza) è facoltativo e vale per account e per dispositivo: in `localStorage` c'è solo l'impronta PBKDF2 con sale (`apps/web/src/lib/pinLock.ts`), il server non lo conosce. Protegge dall'uso casuale di un telefono sbloccato, non cifra nulla e non resiste a un attacco al dispositivo: non presentarlo come tale.
- Quando scatta (`usePinLock`, `lib/unlocked.ts`): aprendo l'app da zero con una sessione attiva; mai dopo l'accesso con la password, né ricaricando. Nel browser non scatta cambiando scheda né aprendone una seconda mentre un'altra è sbloccata (Web Locks); nell'app installata scatta anche dopo 5 minuti in secondo piano e le schede del browser non contano. Il segno di sblocco è in `sessionStorage`: va tolto prima di bloccare. Da bloccata, `LockScreen` sostituisce tutta l'app e svuota la cache delle query: non montare schermate con importi fuori da quel controllo in `App.tsx`. In secondo piano la pagina è coperta subito (`data-covered`).
- Dopo ogni errore l'attesa cresce; al quinto si esce dall'account. Il PIN si toglie solo dopo che la sessione è stata chiusa davvero (`usePinExit`): senza connessione l'app resta bloccata.

## Operatività

- Documentazione di riferimento: `README.md` per sviluppo/deploy e `docs/architecture.md` per le decisioni architetturali.
- In locale: `npm run dev`; migrazioni e bootstrap: `npm run migrate -w @worth-split/api` e `npm run bootstrap -w @worth-split/api`.
- La PWA memorizza soltanto la shell statica. Le API sono `NetworkOnly`: nessuna mutazione finanziaria offline o riconciliazione conflitti nell'MVP.

# Contribution checks

Before considering a feature complete, run `npm run check` from the repository root. This runs linting, type checks, tests, and production builds for both workspaces. Fix every failure before handing the feature off.
