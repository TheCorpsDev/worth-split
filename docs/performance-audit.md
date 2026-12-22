# Audit delle prestazioni dell'API

Data: 2026-12-21 · Codice misurato: `origin/main` (commit `40973c4`). Le misure e l'analisi qui sotto descrivono il codice **prima** delle correzioni; l'esito dopo le correzioni è nella sezione seguente.

## Esito delle correzioni

Le correzioni 1, 2 (pagina, filtro mese, anni disponibili) e 3 sono ora in `apps/api/src/routes/operations.ts`. Un test di integrazione (`apps/api/test/integration/database.test.ts`) tiene le query originali come riferimento e verifica che le nuove rispondano allo stesso modo, anche attorno ai confini di mese e anno in `Europe/Rome` e ai cambi di ora legale. Stesso benchmark, p50 in ms, log operazioni spento:

| Rotta | 10k prima → dopo | 100k prima → dopo | 1M prima → dopo |
|---|---|---|---|
| `GET /api/trends` | 1.274 → 467 | 13.011 → 515 | timeout → 1.230 |
| `GET /api/operations` (prima pagina) | 85 → 4,6 | 674 → 4,4 | 14.850 → 4,5 |
| `GET /api/operations` per bucket | 47 → 9,8 | 512 → 9,5 | 4.581 → 6,0 |
| `GET /api/operations` per mese | 10 → 4,7 | 55 → 5,5 | 643 → 4,7 |
| `GET /api/dashboard` | 43 → 5,8 | 381 → 27 | 645 → 117 |

Con 20 richieste in parallelo (p50): a 100k `dashboard` 1.305 → 155 ms, `operations` 2.985 → 36 ms, `trends` 24.433 ms con 20 richieste scadute su 100 → 1.999 ms senza scadute; a 1M `operations` 30.682 ms con 66 scadute → 33 ms.

Resta da sapere o da fare:
- `trends` costa ancora 0,5 s a 100k e 1,2 s a 1M, perché è proporzionale alle operazioni degli ultimi 36 mesi; a 1M con 20 richieste parallele arriva a 7,4 s e 13 su 40 scadono.
- La paginazione profonda con `OFFSET` resta lineare: 648 ms a metà di uno storico da 1M.
- Il filtro per bucket è migliorato dalla nuova struttura (la pagina si taglia prima di leggere le voci). Il caso estremo di un bucket senza operazioni costa 0,4 ms a 1M perché PostgreSQL parte dall'indice del bucket; i bucket di rarità intermedia non sono stati misurati.
- Le scritture a 1M sono risultate 11-13 ms contro 7 ms del primo giro. Il percorso di scrittura non è stato modificato; la causa probabile è il carico del database appena dopo il caricamento da 1M operazioni (autovacuum, checkpoint), ma non è verificata.
- Il giro da 1M è stato fatto con `--skip-backup`: l'export dell'utente pesante a questa scala fa terminare il processo del benchmark per memoria.

## Come è stato misurato

- **Cosa**: tutte le rotte dell'API (circa 60 casi), chiamate in-process con `app.inject`: si misurano hook, autenticazione, query e serializzazione, non la rete.
- **Dati**: PostgreSQL 18 in Docker con configurazione predefinita (`shared_buffers` 128 MB), su WSL2. Un utente "pesante" con storico distribuito su 10 anni (metà negli ultimi 36 mesi), più 100 utenti di sfondo da 1.000 operazioni ciascuno e 5.000 utenti vuoti. Saldi e `balance_after_cents` verificati coerenti dopo ogni seed.
- **Scale** (operazioni dell'utente pesante, incluse quelle dei pagamenti pianificati): 1,5k · 10,5k · 100k · 1M, tutte con 20 bucket; più uno stress con 202 bucket e 13,6k operazioni.
- **Ripetizioni**: 20-40 richieste sequenziali per rotta, p50/p95 in ms; una prova a 20 richieste in parallelo; ogni scala misurata con log operazioni acceso e spento.
- **Rate limit** aggirati solo nel benchmark (X-Forwarded-For casuale, limite di scrittura per utente alzato); le risposte con stato inatteso sono escluse dalle statistiche.
- **Cautela**: i numeri sono andamenti di crescita, non tempi di produzione (WSL2, memoria condivisa, configurazione di default).

Riproduzione: `scripts/perf/run-tiers.sh <cartella>` (seed + benchmark), `scripts/perf/explain.sql` (piani) e `scripts/perf/proposals.sql` (correzioni provate). Servono solo un PostgreSQL di prova sulla porta 55433 e `PERF_DATABASE_URL`; gli script rifiutano qualunque altro database.

## Verdetto

Le **scritture** e le **spese pianificate** sono veloci e piatte: restano tra 3 e 25 ms da 1,5k a 1M operazioni. I problemi sono nelle **letture che aggregano lo storico**:

| Rotta | Problema | 1,5k | 10k | 100k | 1M |
|---|---|---|---|---|---|
| `GET /api/trends` | già lenta con pochi dati | 400 ms | 1,3 s | **13 s** | timeout (30 s) |
| `GET /api/operations` | cresce con tutto lo storico | 26 ms | 85 ms | 674 ms | **14,9 s** |
| `GET /api/dashboard` | cresce con tutto lo storico | 10 ms | 43 ms | 381 ms | 645 ms |
| `GET /api/backup/export` | cresce linearmente | 77 ms | 203 ms | 1,7 s | errore 500 |

Per un utente realistico (2 operazioni al giorno per 5 anni sono circa 3,6k operazioni) tutto resta sotto i 100 ms tranne `trends`, che è già a 0,4-1,3 s. Un utente molto attivo (10-20 al giorno per 10 anni, 36-73k operazioni) vedrebbe `operations` sui 300-600 ms e `trends` oltre i 5 secondi.

Quasi tutto il tempo delle rotte lente è dentro PostgreSQL (a 100k operazioni: `dashboard` 361 ms su 381, `operations` 731 su 674 perché le query parallele si sommano, `trends` ~100%). Il linguaggio del server non è il collo di bottiglia: riscrivere in Rust non cambierebbe questi numeri, mentre le correzioni qui sotto sì.

## Problemi trovati, in ordine di gravità

### 1. `GET /api/trends`: una somma per ogni mese × bucket (grave)

`apps/api/src/routes/operations.ts`, la `SELECT SUM(...)` correlata dentro il `json_agg`. Per ogni coppia (36 mesi × bucket) scorre tutte le voci del bucket successive a quel mese: a 100k operazioni sono 25,5 milioni di accessi a pagina (`shared hit=25502666`) per 14,4 s.

Con 20 richieste in parallelo: 27 s di p50 a 100k e 20 richieste su 100 scartate per timeout; a 1M la rotta restituisce 500 (`statement_timeout` di 30 s; confermato nel log di PostgreSQL).

**Correzione provata**: una sola passata sulle operazioni degli ultimi 36 mesi, raggruppate per bucket e mese, e il saldo di fine mese come saldo attuale meno le variazioni successive. Risultato identico byte per byte, **13,9 s → 0,51 s** a 100k (restano proporzionali alle sole operazioni degli ultimi 36 mesi). Attenzione: la CTE va resa `MATERIALIZED`, altrimenti PostgreSQL la riespande e il guadagno sparisce (la prima versione provata non migliorava).

### 2. `GET /api/operations`: aggrega tutto lo storico prima del `LIMIT` (grave)

`GROUP BY o.id` con `json_agg` viene eseguito su tutte le operazioni dell'utente (100.506 gruppi, ordinamento esterno su disco di ~22 MB) e solo dopo il `LIMIT 31`. Il costo non dipende da quanto si pagina: la prima pagina costa quanto l'ultima (674 ms contro 835 ms a 100k; 14,9 s contro 16,8 s a 1M).

Altri tre difetti nella stessa rotta:
- il filtro anno/mese usa `EXTRACT(... AT TIME ZONE ...)` e non può usare l'indice: 40-47 ms a 100k per un solo mese;
- la query degli anni disponibili è un `DISTINCT` su tutte le operazioni: 63 ms a 100k, a ogni richiesta;
- il filtro per bucket verifica un `EXISTS` per ogni operazione (512 ms a 100k).

**Correzioni provate** (risultati identici): prendere prima la pagina dall'indice `operations_user_occurred_idx` e poi leggere le voci con una `LATERAL` (**689 ms → 1,6 ms** di esecuzione); filtrare il mese con un intervallo `[inizio, inizio successivo)` costruito con `make_timestamptz(..., 'Europe/Rome')` (**41 → 5 ms**); calcolare gli anni da minimo e massimo più un `EXISTS` per anno (**64 → 3,6 ms**). Il filtro per bucket non è stato toccato direttamente (nota: dopo la correzione di pagina risulta comunque molto più veloce, vedi "Esito delle correzioni"); resta da misurare il caso dei bucket con poche operazioni.

### 3. `GET /api/dashboard`: la variazione del mese scorre tutte le voci di ogni bucket (medio)

La sottoquery `monthlyChangeCents` fa un accesso per ognuna delle ~8.800 voci di ogni bucket (708.445 buffer a 100k) e scarta quasi tutte con il filtro sulla data: 409 ms a 100k, 645 ms a 1M. Sale a 1,4 s con 20 richieste parallele e a 3,9 s a 1M.

**Correzione provata**: partire dalle sole operazioni del mese (indice utente + data) e unirle ai bucket, **382 → 41 ms** a 100k, risultato identico.

### 4. Backup: limite di import, esportazione in memoria, reset che scade (grave per la sicurezza dei dati)

- **Il backup di un utente con molto storico non si può più ripristinare.** Il body è limitato a 2 MiB (`bodyLimit`). Il backup dell'utente pesante misura 1,8 MiB a 1,7k operazioni, 5,3 MiB a 10,7k e 40 MiB a 100k: l'import risponde `413`. Senza logo il backup pesa circa 430 byte per operazione, quindi il limite si raggiunge intorno alle 4-5 mila operazioni (meno se i bucket hanno logo: ognuno può pesare fino a 64 KB, ~85 KB in base64). L'export continua a funzionare, ma il file non si può reimportare: va deciso se alzare il limite per quella sola rotta o importare a pezzi. **Risolto dopo l'audit:** verifica e import accettano 20 MiB, con la sessione controllata prima di leggere il file.
- **L'export costruisce tutto in memoria**: 203 ms a 10k, 1,7 s a 100k (40 MiB), RSS del processo fino a 714 MB a 100k e 2,5 GB a 1M, dove risponde 500 (causa non verificata; probabile superamento della dimensione massima di stringa o della memoria di Node).
- **Il reset totale dei dati scade oltre il milione di operazioni**: 0,7 s a 10k, 5,8 s a 100k, e a 1M `DELETE FROM operations WHERE user_id=$1` supera il `statement_timeout` di 30 s e la rotta risponde 500.
- Il tempo di import di un backup da ~3.000 operazioni è 0,72-0,88 s e fa ~8.200 query (una per riga delle tabelle figlie: l'`INSERT` in blocco con `jsonb_populate_recordset` è già in uso, ma restano molte query di contorno).

### 5. Concorrenza e pool di connessioni (medio)

Il pool è di 10 connessioni. Le rotte lente tengono occupate le connessioni, quindi anche rotte veloci ne risentono. Con 20 richieste in parallelo a 100k: `dashboard` 1,45 s (p50), `operations` 3,3 s, `trends` 27,6 s con 20 scartate; a 1M `operations` arriva a 34 s e 58 richieste su 100 scadono. `planned-expenses` resta a 32-46 ms in ogni scala. Correggere le tre rotte sopra risolve anche questo.

### 6. `GET /api/admin/users`: nessuna paginazione (basso)

5.000 utenti pesano 1,2 MB di JSON per risposta, in ~30 ms; cresce linearmente. Non è un problema oggi, lo diventerebbe con molte migliaia di account.

### 7. Scritture con molte voci: round trip per voce (basso)

`recordOperation` fa due query per voce (aggiornamento del saldo e inserimento). Costo lineare nel numero di voci, non nello storico: distribuzione da 5 voci 9-10 ms, da 20 voci 23 ms (45 query), da 50 voci 61 ms. `PUT /api/buckets/order` fa un `UPDATE` per bucket: 14 ms con 20 bucket, 111 ms con 202. Accettabile, con margine di guadagno se un giorno servono distribuzioni da centinaia di voci.

### 8. Log delle operazioni: una scrittura per ogni risposta (basso)

L'hook `onSend` fa un `INSERT` in `operation_log_outbox` per ogni risposta, anche per le letture (1,3 ms in esecuzione, +1-3 ms di latenza per richiesta nelle prove). Aggiunge un round trip a ogni chiamata ma non cresce con i dati. Da tenere presente se si cercano gli ultimi millisecondi sulle rotte veloci (3-4 ms oggi), che in assoluto sono già ottime. Nelle prove, senza Elasticsearch, le righe non pubblicate si sono accumulate (fino a ~11.700); in produzione è il publisher a svuotarle.

### 9. Altre osservazioni

- **`archiveFinishedPlans`** esegue un `UPDATE` a ogni lettura delle spese pianificate: costa 1,3 ms (il piano è buono) e l'intera rotta resta a ~5 ms; è un'osservazione di stile (una scrittura dentro una `GET`), non di prestazioni.
- **Login (Argon2)**: 67-82 ms singolo; 4 login in parallelo 180-220 ms, perché l'Argon2 usa il thread pool di Node. Va bene per un'app personale. Misurato solo nella scala piccola (vedi limiti sotto).
- **Possibile incoerenza di fuso orario (da verificare, non misurata)**: in `dashboard` la variazione mensile usa `date_trunc('month', now())` nel fuso della sessione PostgreSQL, mentre la parte spese pianificate della stessa query usa `Europe/Rome`. Se il database gira in UTC (default di Docker), nelle prime ore del primo del mese la "variazione del mese" e le spese pianificate sono riferite a mesi diversi.

### Rotte senza problemi

`health`, `auth/me`, `buckets`, `institutions`, `templates`, `settings`, `backup/exports`, logo e avatar (2-4 ms in tutte le scale), tutte le spese pianificate in lettura e scrittura (3-13 ms), trasferimenti, rettifiche, ribilanciamenti, creazione/modifica/archiviazione di bucket, template, impostazioni, profilo: sempre sotto i 25 ms, con il tempo di scrittura piatto anche a 1M operazioni.

## Correzioni proposte, riepilogo (provate in SQL sul tier da 100k)

| Intervento | Prima | Dopo | Esito |
|---|---|---|---|
| `trends`: aggregazione unica degli ultimi 36 mesi (CTE materializzata) | 13,9 s | 0,51 s | identico |
| `operations`: pagina dall'indice, poi `LATERAL` sulle voci | 689 ms | 1,6 ms (5,6 ms totali con pianificazione) | identico |
| `operations`: filtro mese con intervallo | 41 ms | 5 ms | identico |
| `operations`: anni disponibili da min/max + `EXISTS` | 64 ms | 3,6 ms | identico |
| `dashboard`: variazione mensile dalle operazioni del mese | 382 ms | 41 ms | identico |
| `export` backup: variante con `LATERAL` | 590 ms | 1,2 s | peggiore, scartata |

Restano da progettare (non provati): limite di import/export del backup, filtro per bucket nello storico, eliminazione dello storico a blocchi per il reset totale, paginazione degli utenti admin.

## Limiti di questo audit

- Le rotte "utente di sfondo" e il login risultano valide solo nella scala 1,5k: nelle scale successive il seed rigenera solo l'utente pesante e le sessioni di sfondo non venivano ricreate (errore del benchmark, non dell'app). Le misure del login sono quindi del solo tier piccolo.
- L'import di un backup da 3.000 operazioni è valido solo nel primo giro di ogni scala (log spento): nel secondo l'utente usa e getta era già stato azzerato. Il reset parziale è valido solo nel primo giro.
- Con memoria e disco di un PC di sviluppo, le scale da 100k e 1M sono prove di stress, non carichi realistici per questa app.
- Il `GET /api/backup/export` a 1M risponde 500 per una causa che non è un timeout del database; il meccanismo esatto non è stato verificato.
