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
- Mesi e giorni sono quelli italiani: il pool PostgreSQL apre ogni sessione in `Europe/Rome`, così `date_trunc` e `CURRENT_DATE` cambiano mese alla mezzanotte italiana.
- L'autenticazione usa cookie HttpOnly con token di sessione opaco; nel database è memorizzato solo l'hash SHA-256. Non esiste registrazione pubblica.

## Spese pianificate

- Le spese pianificate sono implementate nelle tabelle `planned_expenses`, `planned_expense_occurrences`, `planned_expense_payments` e `planned_expense_estimated_total_visibility`; devono essere incluse e validate in backup/import.
- Supportano importo fisso o stimato, categorie, frequenza mensile/bimestrale/trimestrale/semestrale/annuale/una tantum e regole di scadenza. Le occorrenze e i pagamenti sono separati per mantenere traccia degli addebiti effettivi.
- Una spesa può essere esclusa dal totale stimato a partire da un mese. La home mostra, per bucket, il saldo al netto delle spese pianificate aperte del mese.
- Per una spesa aperta, stimata o fissa riaperta, il valore **da pagare** è il residuo `max(previsto − addebiti già registrati, 0)`, lo stesso che il server riserva dal bucket. Con almeno un addebito si può sempre richiudere senza registrarne un altro. Il riepilogo, il dettaglio per bucket e l'ordinamento usano il residuo; la card mostra il residuo in grande e, con un pallino verde, il totale già registrato. Non usare l'importo iniziale al posto del residuo in questi punti.
- Non eliminare un bucket che abbia spese pianificate attive: l'API restituisce `BUCKET_HAS_ACTIVE_PLANNED_EXPENSES`.

## Tipi di bucket

- Il tipo (`spending`, `saving`, `goal`, `investment`, `pension`, `cash`, `other`) è solo un'etichetta con icona e colore di partenza: non cambia saldi, totali o calcoli. L'elenco vive in `apps/api/src/services/bucketTypes.ts` e in `apps/web/src/lib/bucketTypes.ts`; un test verifica che coincida con l'enum `bucket_type` delle migrazioni. Per aggiungerne uno serve `ALTER TYPE bucket_type ADD VALUE` in una nuova migrazione (compatibile all'indietro) più i due elenchi.

## Logo dei bucket

- Il logo è opzionale (`logo`, `logo_mime`, `logo_updated_at` su `buckets`), solo raster, massimo 64 KB. Nei JSON compare solo `logoVersion`; l'immagine si legge da `GET /api/buckets/:id/logo`, riservato al proprietario (nessuna eccezione per l'amministratore).
- `POST`/`PATCH /api/buckets` trattano `logo` assente come "invariato" e `null` come "rimuovi": non riscrivere mai il logo con un valore di default. Il logo è incluso in backup/import. Lo sfondo della tessera è una scelta dell'utente (`logo_background`: `auto`, `white`, `black`, `color`; assente nelle PATCH = invariato): con `auto` il client sceglie bianco, o scuro se il logo è bianco su trasparente. Creazione e modifica del bucket passano entrambe dall'editor completo in Impostazioni → Bucket (`/impostazioni/bucket/nuovo` o `/:id`).

## Lingua

- L'app è in italiano e in inglese (`user_settings.locale`: `it-IT` o `en-GB`, migrazione 040), per account come il tema. Si cambia in Impostazioni e vale subito, senza ricaricare. Prima dell'accesso decide, nell'ordine: il link dell'email (`&lang=en`), la copia sul dispositivo (`worth-split-locale`), il browser. È in backup/import: un backup senza lingua, o con una sconosciuta, torna in italiano. Nelle `PUT /api/settings` assente = invariata.
- Aggiungere un testo nel client: una voce in `apps/web/src/i18n/*` dentro `dictionary({it,en})`, poi `nomeDizionario.voce` nel componente. Una voce mancante in una lingua non passa i tipi. Le frasi con un valore sono funzioni, non pezzi da unire. Mai leggere un dizionario o un formato fuori da una funzione (a livello di modulo): resterebbe fermo alla lingua d'apertura.
- Nel server: `bilingual({it,en})` in `apps/api/src/i18n`, che dà i testi per una lingua. Le email usano sempre quella di chi le riceve (`Recipient.locale`), le risposte quella dell'account (`request.locale`). Gli errori viaggiano come codici e il client li traduce in `i18n/errors.ts`.
- Date e numeri solo con `dateFormat`/`numberFormat` di `lib/language.ts` e le funzioni di `lib/money.ts`. La regola ESLint `scripts/eslint/no-hardcoded-text.mjs` segnala testi scritti nei componenti, letture anticipate e formati fatti a mano.
- Importi scritti dall'utente: nello stato c'è sempre la forma con la virgola; si mostra con `shownDecimal` e si legge con `sanitizeDecimalInput`. Il separatore della lingua attiva è il decimale: `1.250` incollato vale 1250 in italiano e 1,25 in inglese; `1,250` il contrario. Con entrambi i separatori decide l'ultimo. Percentuali e quote: un separatore solo è sempre il decimale. Valuta e fuso non cambiano con la lingua.
- Non si traducono: i dati dell'utente, i testi già nel registro (le note automatiche nascono nella lingua di quel momento e restano così), gli indirizzi delle pagine, il manifest della PWA. Nel CSV cambiano intestazioni, tipi e nome del file; separatore, virgola e date restano quelli di Excel italiano.
- In inglese: ortografia britannica, frasi brevi, gli stessi termini di `README.md` (net worth, buckets, planned expenses, securities, paid in). Dopo un testo nuovo guardare la schermata a 320 px nelle due lingue.

## Navigazione

- «Indietro», la X, «Annulla» e l'uscita dopo un salvataggio tornano alla schermata da cui si è arrivati, mai a un percorso fisso: usare `BackLink`/`FlowHeader` o `useGoBack(fallback)`; il `fallback` serve solo a chi apre la pagina direttamente. Un passo interno alla stessa pagina passa `onBack`. Tornando indietro la pagina riprende dal punto in cui era (`useScrollMemory`); un filtro da ritrovare al ritorno va nell'indirizzo, con `replace`.

## Obiettivi

- I bucket di tipo `goal` possono avere `goal_target_cents` (> 0) e `goal_date` (facoltativa), entrambi su `buckets`. Sono solo informativi: non spostano denaro e non bloccano operazioni. Nelle PATCH un campo assente resta invariato, `null` lo cancella. Sono inclusi in backup/import.
- Progresso e «quanto mettere da parte al mese» si calcolano nel client in `apps/web/src/lib/goal.ts`, con `bigint` e arrotondamento per eccesso al centesimo. La Home mostra la barra sottile al posto del residuo delle spese previste solo se il bucket non ha spese previste nel mese.

## Istituti e riconciliazione

- `institution`, `product_type` e `account_reference` su `buckets` sono facoltativi e indipendenti: in `PATCH /api/buckets/:id` un campo assente resta invariato, `null` o testo vuoto lo cancella. I bucket con lo stesso istituto (nome uguale senza distinguere maiuscole e spazi) formano un gruppo.
- La riconciliazione (`institution_checks`, `GET /api/institutions`, `PUT /api/institutions/check`) confronta il saldo letto in banca con la somma di **tutti** i bucket attivi dell'istituto, anche quelli con `include_in_total=false`. È solo lettura: non cambia saldi e non crea operazioni. Il pulsante «Allinea» (foglio in `InstitutionsSection`) è un passo separato e confermato dall'utente: sceglie un bucket e registra una normale rettifica (`/api/buckets/:id/adjust`, add/subtract della differenza, nota «Allineamento con la banca»); i bucket che andrebbero sotto zero non sono selezionabili. Le verifiche sono incluse in backup/import e azzerate da entrambi i reset.

## Valore di mercato

- Un bucket può avere, accanto al saldo, il valore di mercato (`bucket_valuations`, migrazione 034, `routes/valuations.ts`): uno al giorno, con il saldo di quel momento (`balance_cents`). Il saldo è il **versato** e resta l'unico che conta in patrimonio, percentuali, movimenti e Andamento; il valore è solo informativo e non crea operazioni. È in backup/import; entrambi i reset lo cancellano.
- Il valore mostrato (`lib/marketValue.ts`, sempre `bigint`) è l'ultimo inserito più quanto il saldo si è mosso da allora, mai sotto zero: un versamento non è un guadagno. «Imposta» (`/adjust` con `set`) invece corregge il versato, quindi sposta anche il `balance_cents` dell'ultimo valore. Con versato zero non c'è percentuale.
- `/bucket/:id/valore` mostra soltanto (totale, grafico, elenco, uguale per i due modi); si scrive in una schermata a parte, `/bucket/:id/valore/aggiorna`, dove porta anche il promemoria: non rimettere tastierino e grafico insieme. Salvarlo risponde anche al promemoria di aggiornamento, che per questi bucket chiede il valore e non il saldo. In Home la riga «Vale…» prende il posto di «Nessuna spesa prevista»: prima vengono le spese previste, poi l'obiettivo. La barra del colore del bucket resta. Il valore di mercato si propone (testata, menu «…») solo a investimenti e fondi pensione, o dove è già seguito.
- Il modo si sceglie sul bucket (`value_tracking`, migrazione 036: `manual`, `automatic` o `null` = non seguito), in Impostazioni → Bucket → Generale o, la prima volta, dalla pagina del valore. Nelle PATCH assente = invariato. Cambiarlo non cancella nulla: titoli e valori restano da parte; solo «Smetti di seguire il valore» li elimina. Il primo valore o il primo titolo salvato impostano il modo se manca. È in backup/import.
- Titoli (`bucket_holdings`, migrazione 035, `routes/holdings.ts`): un bucket automatico ha ETF e azioni con ISIN, quote (`numeric`, 8 decimali, stringhe in JSON) e quanto ci è stato messo (`cost_cents`). Il valore del bucket è la somma di quote × prezzo più il versato non ancora investito (`max(saldo − somma dei costi, 0)`), scritto da `revalueHoldings` come valore di oggi in `bucket_valuations` a ogni prezzo o modifica. Un titolo senza prezzo lascia fermo l'ultimo valore: mai inventarne uno. Il server rifiuta un valore a mano su un bucket automatico (`VALUE_IS_AUTOMATIC`) e i titoli su uno a mano (`VALUE_IS_MANUAL`); senza titoli un bucket automatico non ha valore. Nel modulo del titolo si inseriscono valore iniziale (il costo) e valore attuale, guadagno compreso, da cui il server ricava le quote; se il valore attuale non viene toccato si rimandano le quote esatte. `marketValue.investedCents` è la somma dei costi (`null` = valore a mano) e il promemoria torna a chiedere il versato. Se il saldo cambia dopo l'ultimo prezzo, il client sposta il valore solo della parte non investita: un versamento che copre un acquisto già registrato non è valore in più. In Home le due frecce accanto a «Vale» segnano solo questi bucket. Titoli e acquisti non toccano mai saldo e movimenti; un acquisto porta il costo visto dal client (`HOLDING_CHANGED` se è cambiato). L'acquisto ricorda come è stato diviso (`last_purchase_cents`, migrazione 037), ma la pagina si apre senza importi assegnati: la divisione precedente si applica solo toccando «Come l'ultima volta». La pagina usa lo stesso editor di Distribuisci (`lib/useSplit.ts`, `components/SplitEditor.tsx`): totale, % o €, «Assegna» e avanzo di centesimi; parte dai soldi da investire e si conferma solo a rimanenza zero. Una modifica alla divisione vale per entrambe le schermate. Lo storico dei titoli (`holding_movements`, migrazione 038, `GET …/holdings/movements`, pagina `/bucket/:id/valore/movimenti` con filtro `?titolo=ISIN`) lo scrive solo `changeBucket`, confrontando i titoli prima e dopo la modifica: per ogni titolo la somma delle quote è uguale alle quote possedute e quella degli importi, cashback escluso, al costo. Ogni nuova rotta che cambia i titoli deve passare da lì. Resta separato dallo Storico, che riguarda i saldi; è in backup/import e cancellato dai reset e da «Smetti di seguire il valore». Il cashback (`cashback_cents`, `POST …/cashback`) aggiunge quote ma non costo né saldo: è guadagno.
- Prezzi (`services/marketPrices.ts`, `instrument_prices`): fonti pubbliche gratuite e non ufficiali, Borsa di Francoforte per ISIN e poi Yahoo Finance, in ritardo di circa 15 minuti. Verso l'esterno va solo l'ISIN o il simbolo, mai quote o importi. Ogni risposta è validata, i prezzi più vecchi di 10 giorni si scartano e uno vecchio non sostituisce uno nuovo. `services/priceJob.ts` gira ogni 15 minuti nei giorni feriali dalle 9 alle 18:15 ora italiana, solo da `server.ts`. I titoli sono in backup/import e cancellati dai reset; i prezzi no, si riscaricano.
- Loghi dei titoli (`instrument_logos`, migrazione 039, `services/instrumentLogos.ts`, `components/HoldingLogo.tsx`): il server li prende dall'archivio pubblico di Trade Republic con il solo ISIN, uno per tema, la prima volta che `GET /api/instruments/:isin/logo?theme=dark|light` li chiede, e li tiene nel database. Così li trovano da soli anche i titoli già presenti o importati. Un logo inesistente si richiede dopo 30 giorni, un errore della fonte non si salva; senza logo restano le iniziali. Sono SVG di terzi: `isSafeSvg` accetta solo forme e colori e si mostrano solo dentro `<img>`, mai nel markup. Sono marchi altrui: nel repository nessun file di logo, né nel codice né nei test; compaiono solo dentro gli screenshot del README. Fuori da backup e reset, come i prezzi.
- La riconciliazione confronta la banca con il versato: su un conto investimenti la differenza può essere il guadagno, e «Allinea» lo segnala.

## Notifiche email

- Per utente; i primi due avvisi sono spenti di default: colonne `notify_stale_reminder` e `stale_reminder_sent_at` su `user_settings` (migrazione 028); `GET`/`PUT /api/notifications` (`emailAvailable` dice se il server ha l'SMTP). Il flag è in backup/import (`notifyStaleReminder`); l'importazione riparte il conteggio dei 7 giorni.
- Promemoria «nessun aggiornamento da 7 giorni»: un lavoro orario in `services/reminders.ts`, avviato solo da `server.ts` (`buildApp(config,{reminders:true})`), solo se l'SMTP è configurato e solo dalle 9 alle 21 ora italiana. «Aggiornamento» = qualsiasi operazione o verifica con la banca; si conta anche l'ultimo promemoria (e l'attivazione dell'interruttore), quindi al massimo una email a settimana. L'email non contiene mai importi e un invio fallito non viene segnato come inviato.
- Scadenze delle spese previste: interruttore `notify_planned_due` (migrazione 029, in backup/import). Lo stesso lavoro orario (`services/reminderJob.ts`) cerca le spese aperte con scadenza da oggi a 3 giorni (calendario italiano), escluse archiviate, escluse dal totale stimato, completate o già coperte dai pagamenti; manda una sola email per utente con nomi e giorni (mai importi). `planned_expense_due_notices` ricorda cosa è già stato annunciato (stato di consegna, non dati utente: fuori dal backup, sparisce con la spesa). Le regole del calendario (`dueDateFor`, `isActiveInMonth`…) stanno in `services/plannedSchedule.ts`, condivise con le rotte.
- Bucket da aggiornare (migrazione 032, `services/balanceReminders.ts`): ogni bucket può avere un calendario (`update_reminder_months` 1/2/3/6/12 e `update_reminder_start_on`, entrambi o nessuno). Le ricorrenze sono sempre `inizio + k × mesi`, calcolate in codice: un aggiornamento in ritardo non sposta la data e il 31 non scivola. Il bucket è «da controllare» se `balance_confirmed_at` è precedente all'ultima ricorrenza. Lo aggiornano solo la rettifica manuale (`/adjust`), la conferma (`POST /api/buckets/:id/confirm-balance`, nessuna operazione), un nuovo valore di mercato e una verifica dell'istituto che quadra; non trasferimenti, distribuzioni, ribilanciamenti o pagamenti previsti (anche questi ultimi sono `adjustment`: non dedurre l'aggiornamento dallo storico). In `POST`/`PATCH` il campo è `updateReminder` (`{everyMonths,startOn}`; assente = invariato, `null` = togli). Calendario e `balance_confirmed_at` sono in backup/import; `update_reminder_notified_on` è stato di consegna e resta fuori. L'interruttore email `notify_balance_reminder` è acceso di default perché senza calendario non parte nulla; l'avviso nell'app c'è anche senza SMTP.
- Le email nuove riusano `message()` di `passwordLinks.ts`, il mailer con i suoi limiti e la pagina Impostazioni → Notifiche.

## Esportazione CSV dei movimenti

- `GET /api/operations/export` restituisce un CSV con una riga per ogni bucket toccato da un movimento (data e ora in `Europe/Rome`, tipo, bucket, importo, saldo dopo, nota). Accetta gli stessi filtri dello Storico (`year`, `month`, `bucketId`) più `kind` e `q` (ricerca in nota e nome bucket); con `bucketId` restano solo le righe di quel bucket. Tutti i valori sono parametri legati; oltre 100.000 righe risponde `EXPORT_TOO_LARGE` (413).
- Formato per Excel italiano: separatore `;`, virgola decimale, importi in centesimi convertiti con `bigint` (mai `number`), BOM UTF-8, righe CRLF. Le celle di testo che iniziano con `=`, `+`, `-`, `@`, tab o CR ricevono un apice iniziale contro la formula injection (`services/csvExport.ts`).
- Non è un backup: non contiene bucket, template né spese previste e non si può importare. Pulsanti in Storico (esporta ciò che i filtri mostrano) e in Backup e dati (tutti i movimenti).

## Distribuzione con percentuali

- I template possono essere a importi fissi o in percentuale (`allocation_mode`, `percentage_basis_points`: centesimi di punto percentuale, somma obbligatoria 10000 = 100%, controllata da API, backup/import e interfaccia). In percentuale si inserisce solo la cifra: l'anteprima per bucket è modificabile e passando da % a € le quote diventano importi da ritoccare.
- Ripartizione in `splitByPercentage` (`apps/web/src/lib/templates.ts`): ogni quota è arrotondata per difetto e i centesimi avanzati vanno al bucket dell'avanzo, così il totale distribuito è sempre uguale alla cifra inserita. Il bucket dell'avanzo è `template_items.receives_remainder` (al massimo uno per template, solo percentuali, indice univoco parziale; assente = primo bucket con una quota). Sotto o sopra il 100% non si aggiunge nulla. Calcoli sempre in `bigint`.
- Il server non fida del calcolo del client: `POST /api/distributions` riceve gli importi in centesimi, verifica che sommino al totale, blocca i bucket e registra l'operazione. Un template può citare bucket poi archiviati: la loro quota non si applica e l'interfaccia lo segnala.

## Grafici per istituto e tipo

- In Andamento la composizione si raggruppa per bucket, istituto o tipo (`apps/web/src/lib/composition.ts`); contano solo i bucket inclusi nel totale. `GET /api/trends` restituisce anche `institution`. Istituto e tipo non hanno storico: i mesi passati usano quelli attuali.
- I colori dei gruppi sono `--chart-1…7` e `--chart-rest` in `foundation.css`, scelti per ciascun tema: non sostituirli con i colori dei tipi di bucket (Pensione e Contanti affiancati sono quasi uguali). I colori da soli non distinguono ogni coppia per chi è daltonico: l'elenco deve restare nello stesso ordine della barra, con nome e percentuale. Il colore di un istituto segue l'ordine alfabetico, quindi non cambia con il mese o l'importo ma può spostarsi se si aggiunge un istituto.

## Sessione nel client

- `['me']` si legge solo con `sessionQuery` (`apps/web/src/lib/session.ts`): `null` = il server ha rifiutato la sessione (401), ed è l'unico caso in cui si mostra l'accesso. Ogni altro errore (rete, 429, 5xx) non dice nulla sulla sessione: chi sta usando l'app resta dov'è, chi la apre vede `ConnectionError` con «Riprova». Dopo un'uscita confermata usare `closeSession`, che non richiede una nuova risposta del server.
- Se una qualsiasi richiesta riceve `UNAUTHENTICATED`, `api()` avvisa `App` (`lib/sessionRefused.ts`), che ricontrolla `['me']`: è sempre quella risposta a decidere se mostrare l'accesso. L'avviso «Nuova versione» non compare in `/reimposta-password`, perché ricaricando si perderebbe il link.

## PIN dell'app

- Il PIN (Impostazioni → Sicurezza) è facoltativo e vale per account, su tutti i dispositivi: `users.pin_hash` (migrazione 033, Argon2id con `SESSION_SECRET` come chiave, `services/accountPin.ts`, `routes/pin.ts`). Protegge dall'uso casuale di un dispositivo sbloccato, non cifra nulla: i dati li protegge la sessione, e le API rispondono a una sessione valida anche senza PIN. Non presentarlo come una sicurezza in più. È una credenziale: fuori da backup/import e mai mostrato all'amministratore. `hasPin` deve stare in ogni risposta che finisce in `['me']` (`hasPinColumn`), altrimenti l'app crede che il PIN non ci sia.
- Gli errori si contano per sessione (`sessions.pin_failures`, `pin_wait_until`): al quinto il server chiude solo quella e il PIN resta. Cambiarlo o toglierlo richiede quello attuale. Il PIN dimenticato si toglie solo con la password giusta (`forgetPinFor` nell'accesso), mai uscendo.
- `lib/devicePin.ts` riconosce il vecchio PIN salvato sul dispositivo: al primo sblocco giusto passa all'account con `adopt`, che il server accetta solo se l'account non ha mai avuto un PIN (`pin_updated_at`). Si cancella dal dispositivo solo a passaggio riuscito o rifiutato, mai per un errore di rete.
- Quando scatta (`usePinLock`, `lib/unlocked.ts`): aprendo l'app da zero con una sessione attiva; mai dopo l'accesso con la password, né ricaricando. Nel browser non scatta cambiando scheda né aprendone una seconda mentre un'altra è sbloccata (Web Locks); nell'app installata scatta anche dopo 5 minuti in secondo piano e le schede del browser non contano. Il segno di sblocco è in `sessionStorage`: va tolto prima di bloccare. Da bloccata, `LockScreen` sostituisce tutta l'app e svuota la cache delle query: non montare schermate con importi fuori da quel controllo in `App.tsx`. In secondo piano la pagina è coperta subito (`data-covered`).
- Dopo ogni errore l'attesa cresce. Uscendo dalla schermata del PIN (`usePinExit`) l'app si apre all'accesso solo dopo che la sessione è stata chiusa davvero: senza connessione resta bloccata.

## Bucket protetto da prelievi

- `withdrawal_protected` su `buckets` (default `false`) è solo un freno contro gli errori, **non una sicurezza**: il server non lo impone e non cambia saldi, totali o registro. `POST`/`PATCH /api/buckets` lo accettano (assente nelle PATCH = invariato); compare in elenco bucket e dashboard ed è incluso in backup/import (i backup vecchi lo importano come `false`).
- Il client chiede una conferma in più (`components/WithdrawalConfirm`, regole in `lib/withdrawal.ts`) quando un bucket protetto perde denaro: sottrai o imposta un saldo più basso nel dettaglio, trasferimento (anche rapido in Home) dal bucket, ribilanciamento che lo riduce. Aggiunte, entrate e distribuzioni passano senza conferma. Ogni nuovo punto dell'interfaccia che toglie denaro da un bucket deve usarla. Lucchetto nella tessera e nel dettaglio; interruttore nella scheda Generale dell'editor.

## Telemetria

- Tutti gli eventi passano dall’outbox verso gli indici `worth-split-operation-logs-*` e si distinguono con `event_dataset`: `worth-split.operation` (richieste), `.job`, `.mail`, `.price_source`, `.system`, `.client`. Un evento nuovo si registra con `Telemetry.record` (`observability/telemetry.ts`), che non fa mai aspettare chi lo chiama, e i suoi campi vanno in `TelemetryFields` e in `indexProperties`.
- Mai importi, titoli (nemmeno quanti), nomi, note, destinatari, testi di errore o SQL: solo codici, durate e conteggi tecnici. `buildTelemetryDocument` scarta ogni testo che non sembra un codice; non allargare quel filtro.
- `systemSnapshot.ts` scatta ogni 5 minuti una fotografia di database, coda, processo e server. Dashboard e avvisi stanno nel repository privato dell’infrastruttura e leggono questi nomi: rinominare un’operazione, un esito o un campo li rompe in silenzio.

## Operatività

- Su telefono il pulsante finale di una pagina o di un foglio resta sempre visibile in basso: nelle pagine va dentro `.flow-foot` (o nel `footer` di `SettingsPanel`), nei fogli dentro `.edit-actions`, `.confirm-actions` o `.flow-foot`, sempre come ultimo elemento. Le regole sono in `components.css`.
- Documentazione di riferimento: `README.md` per sviluppo/deploy e `docs/architecture.md` per le decisioni architetturali.
- Le immagini di produzione aggiornano i pacchetti di sistema a ogni pubblicazione (`apk upgrade`) e quella dell’API non contiene `npm`: comandi, migrazioni e controlli di salute usano `node`. nginx resta sul ramo stabile (numero pari): un ramo dispari smette presto di ricevere correzioni.
- Un riavvio del database non deve spegnere l’API: `db/connectionLoss.ts`, collegato in `server.ts`, ascolta gli errori di ogni connessione del pool, ferma o in uso. Finché il database manca, `/health` risponde 503 e le richieste falliscono; poi l’API si ricollega da sola.
- In locale: `npm run dev`; migrazioni e bootstrap: `npm run migrate -w @worth-split/api` e `npm run bootstrap -w @worth-split/api`.
- La PWA memorizza soltanto la shell statica. Le API sono `NetworkOnly`: nessuna mutazione finanziaria offline o riconciliazione conflitti nell'MVP.

## Animazioni

- I passaggi sono centralizzati: `lib/motion.ts` (schermate, chiusura e scambio delle finestre, evidenziazione dei selettori) e i `@keyframes` in `components.css`. Le finestre restano semplici: si montano e si smontano, l'uscita è una copia inerte senza id, nome e ruolo. La copia non va mai mostrata mentre l'app è coperta o si blocca con il PIN.
- Tutto deve restare fermo con «Riduci movimento». Durate tra 150 e 260 ms.

# Contribution checks

Before considering a feature complete, run `npm run check` from the repository root. This runs linting, type checks, tests, and production builds for both workspaces. Fix every failure before handing the feature off.

Branch names, commit messages, and pull request titles and descriptions are always in English and follow [Conventional Commits](https://www.conventionalcommits.org) (`feat/market-value`, `feat: follow the market value of a bucket`). Names in the code (functions, variables, tables, API routes) and file names are in English too. Code comments, page addresses, `README.it.md`, `README.tecnico.md` and the memory above are in Italian; comments already written in English can stay. Interface strings, e-mails and error messages are always written in both Italian and English (see «Lingua» above).
