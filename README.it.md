<p align="center">
  <img src="apps/web/public/branding/logo.svg" width="88" height="88" alt="Logo WorthSplit">
</p>

<h1 align="center">WorthSplit</h1>

<p align="center"><strong>I tuoi soldi. Finalmente chiari.</strong></p>

<p align="center"><a href="README.md">English</a> · <strong>Italiano</strong></p>

<p align="center">
  <img src="https://img.shields.io/badge/stato-attivo-c6f24e?style=flat-square&labelColor=0f0f10" alt="Stato: attivo">
  <img src="https://img.shields.io/badge/PWA-installabile-c6f24e?style=flat-square&labelColor=0f0f10" alt="PWA installabile">
  <img src="https://img.shields.io/badge/uso-personale-c6f24e?style=flat-square&labelColor=0f0f10" alt="Uso personale">
</p>

WorthSplit è un’app web personale, mobile-first e installabile, per dividere il patrimonio in **bucket** e tenere sotto controllo dove si trova ogni euro. Non è un’app di budgeting: al centro ci sono i saldi, gli spostamenti tra bucket, le spese che arriveranno e quanto valgono oggi i tuoi investimenti, con una panoramica chiara sia dal telefono sia dal computer.

> L’app è in italiano e in inglese: ogni account sceglie la sua lingua nelle Impostazioni, e le email la seguono.

<p align="center">
  <img src="docs/media/screenshots/dark-home.webp" width="250" alt="Home con patrimonio netto, spese del mese e bucket">
  <img src="docs/media/screenshots/dark-distribute.webp" width="250" alt="Distribuzione di uno stipendio con il template a percentuali">
  <img src="docs/media/screenshots/dark-planned.webp" width="250" alt="Spese previste del mese con il residuo da pagare">
</p>

## Perché WorthSplit

Il denaro ha destinazioni diverse: spese correnti, fondo emergenza, vacanze, investimenti. WorthSplit le rappresenta come bucket separati e ti mostra sempre tre cose: quanto hai, dove si trova e quanto ti resta davvero dopo le spese già previste.

- Un patrimonio leggibile a colpo d’occhio, con la composizione per bucket.
- Ogni spostamento tracciato in uno storico che non si riscrive.
- Le spese previste del mese sottratte in anticipo, bucket per bucket.
- Obiettivi e investimenti seguiti accanto ai soldi versati, senza confondere le due cose.
- Dati privati, sincronizzati tra dispositivi, senza analytics né pubblicità.

## Funzionalità

### Home

- Patrimonio netto con andamento recente, variazione del mese e barra di composizione.
- Riepilogo del mese: quanto resta da pagare e quanto ti rimane **poi**.
- Card dei bucket con saldo, quota sul totale e una barra che mostra la parte già impegnata dalle spese previste, con sotto quanto **resta** una volta pagate. Se nel mese non ci sono spese, la card mostra quanto manca all’obiettivo o quanto vale l’investimento.
- Promemoria per i bucket con il saldo da aggiornare.
- Riordino dei bucket con trascinamento, anche da touch.
- Su desktop: vista a griglia con trasferimento rapido, ultimi movimenti e prossime scadenze.

### Bucket e obiettivi

- Sette tipi, ognuno con icona e colore: spesa, risparmio, **obiettivo**, investimento, fondo pensione, contanti e altro.
- **Obiettivi** con una cifra da raggiungere e, se vuoi, una data: l’avanzamento, quanto manca e quanto mettere da parte ogni mese.
- **Logo del bucket** (per esempio quello della banca), con colore suggerito dal logo e sfondo a scelta.
- **Istituti**: per ogni bucket indichi banca, tipo di prodotto e un riferimento. La pagina Istituti raggruppa i bucket per banca e confronta la loro somma con il saldo che leggi nell’app della banca. Se non torna, **Allinea** corregge il bucket che scegli tu, solo dopo la tua conferma.
- Bucket **protetti**: una conferma in più prima di togliere denaro, per evitare errori.
- Un bucket si può escludere dal patrimonio totale.

### Spostare denaro

- **Trasferisci** tra due bucket con il tastierino, le scorciatoie 25%, 50% e Tutto, e i saldi prima e dopo per entrambi.
- **Distribuisci** un’entrata su più bucket a importi fissi o in percentuale, con la quota assegnata e la rimanenza in tempo reale. Con un tocco assegni quello che avanza, e scegli tu a quale bucket vanno i centesimi in più.
- **Template** di distribuzione salvati, da applicare con un tocco (per esempio «Stipendio» o «Tredicesima»).
- **Ribilancia** i bucket con il saldo reale del conto: scegli l’ordine di utilizzo e vedi per ogni bucket il saldo prima, quello dopo e la variazione.
- Nel dettaglio di un bucket: aggiungi, sottrai o imposta direttamente il saldo.

### Investimenti e fondi pensione

- **Valore di mercato** accanto al saldo: quanto hai versato, quanto vale oggi e il guadagno o la perdita in euro e in percentuale. Il saldo resta il versato ed è l’unico che conta nel patrimonio.
- **A mano**, per esempio per un fondo pensione: inserisci il valore quando lo leggi e il grafico lo confronta con il versato.
- **Automatico**, per ETF e azioni: li aggiungi con l’ISIN e il valore segue i prezzi di mercato, aggiornati ogni 15 minuti nei giorni feriali.
- **Acquisti** divisi tra i titoli per importo o percentuale, con la divisione dell’ultima volta a portata di tocco, e **cashback** tenuto distinto da quello che versi.
- Uno storico separato di acquisti, cashback e correzioni, con quote e prezzi, filtrabile per titolo.
- I prezzi arrivano da fonti pubbliche gratuite, con circa 15 minuti di ritardo. Se un prezzo manca, resta l’ultimo valore conosciuto, con la sua data.

### Spese previste

- Spese a importo fisso o stimato, ricorrenti o una tantum, divise per categoria: abbonamenti, rate, una tantum e altro.
- Frequenze mensile, bimestrale, trimestrale, semestrale e annuale, con scadenza a inizio, metà o fine mese oppure in un giorno preciso.
- Vista mese per mese di cosa è aperto e cosa è già pagato. Il **da pagare** è sempre il residuo, e resta visibile quanto è già stato registrato.
- Pagamenti parziali, correzioni e riapertura di una spesa già chiusa.
- Possibilità di escludere una spesa dal totale stimato a partire da un mese.

### Movimenti e andamento

- Storico completo con filtri per tipo di operazione, mese e bucket, più la ricerca, paginato su desktop.
- **Esportazione CSV** di ciò che i filtri mostrano, o di tutti i movimenti, pronta per Excel in formato italiano.
- Andamento su 6 mesi, 1 anno o tutto lo storico, con composizione e variazione per **bucket, istituto o tipo**, con o senza i bucket esclusi dal totale.
- **Entrate, uscite e messi da parte**, nel periodo, mese per mese e movimento per movimento. Gli spostamenti tra bucket non contano mai, i rimborsi abbassano le uscite, e decidi tu come contare un movimento: i soldi che avevi già, per esempio, non sono un’entrata.

### Promemoria

- **Notifiche via email** da accendere o spegnere una per una: nessun aggiornamento da 7 giorni, spese previste in scadenza, bucket da aggiornare. Non contengono mai importi.
- Un **calendario di aggiornamento** per ogni bucket, da ogni mese a una volta all’anno, con il promemoria anche nell’app.

### Assistenti AI

- Colleghi un assistente come **Claude** e chiedi a parole tue: «Quanto mi resta questo mese?», «Posso permettermi un portatile da 1.200 €?», «Sono in tempo per il Giappone?».
- **Sola lettura**: legge e simula, non può mai spostare denaro né modificare nulla. I conti li fa il server, con le stesse regole delle schermate.
- **Spento finché non crei una chiave** nelle Impostazioni, con la tua password. Ogni chiave si vede una volta sola, può avere una scadenza e si revoca con un tocco. Cambiando la password vengono revocate tutte.
- Quello che l’assistente legge arriva a chi lo fornisce: importi, date, nomi, note dei movimenti e quote dei titoli. La tua email, i riferimenti dei conti e le descrizioni di bucket e spese mai.
- Funziona con i programmi che supportano i server MCP remoti e possono inviare una chiave; per Claude Code il comando è pronto da copiare.

### Impostazioni

- Profilo con **foto**, nome e cambio password.
- Gestione di bucket, spese previste e template da pagine dedicate (pannello laterale su desktop).
- Tema chiaro, scuro o automatico, e importi nascosti con un tocco.
- **Backup** completo esportabile in chiaro o cifrato sul dispositivo con AES-256-GCM, con lo storico delle esportazioni. L’import mostra cosa contiene il file e lo confronta con i dati attuali prima di sostituirli.
- **Azzera dati** con reset parziale (movimenti e saldi) o totale, protetto da una parola di conferma.

### Account e privacy

- Più account con patrimoni completamente separati e nessuna registrazione pubblica.
- L’amministratore crea gli account con nome e ruolo, mandando un **invito via email** (l’utente sceglie la password da un link valido 7 giorni) oppure consegnando una password temporanea generata.
- Modifica dei dati, cambio di ruolo, reinvio dell’invito o del link per la password, disattivazione ed eliminazione degli utenti. L’amministratore non vede mai i dati finanziari degli altri.
- Password dimenticata: un link monouso via email, valido un’ora. Un avviso via email segnala ogni cambio o reimpostazione della password e ogni nuova chiave per un assistente AI.
- **PIN** facoltativo di sei cifre, uguale su tutti i tuoi dispositivi: copre l’app se qualcun altro prende in mano un telefono o un computer sbloccato. Non sostituisce la password.
- Password e PIN protetti con Argon2id, sessioni in cookie HttpOnly e link salvati solo come impronta SHA-256.

### App installabile

- PWA installabile su iPhone e Android, con icona, schermata di avvio e aree sicure curate (anche la sfocatura che iOS 26 aggiunge in alto).
- La struttura dell’app resta disponibile anche offline; i dati finanziari sono sempre letti dal server, mai da una copia locale.
- Un avviso quando è pronta una nuova versione, da installare con un tocco.

## Schermate

### Telefono

| Home | Bucket | Dettaglio bucket |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-home.webp" width="240" alt="Home con patrimonio netto e spese del mese"> | <img src="docs/media/screenshots/dark-home-buckets.webp" width="240" alt="Card dei bucket con spese previste, obiettivo e valori di mercato"> | <img src="docs/media/screenshots/dark-bucket.webp" width="240" alt="Dettaglio di un bucket con aggiunta al saldo"> |

| Obiettivo | Trasferisci | Movimenti |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-goal.webp" width="240" alt="Bucket obiettivo con l’avanzamento verso un viaggio in Giappone"> | <img src="docs/media/screenshots/dark-transfer.webp" width="240" alt="Trasferimento tra due bucket con saldi prima e dopo"> | <img src="docs/media/screenshots/dark-operations.webp" width="240" alt="Storico dei movimenti con filtri"> |

| Valore automatico | Acquisto | Movimenti dei titoli |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-market-value.webp" width="240" alt="Valore di mercato di un bucket con ETF aggiornati da soli"> | <img src="docs/media/screenshots/dark-purchase.webp" width="240" alt="Divisione di un acquisto tra i titoli"> | <img src="docs/media/screenshots/dark-securities-history.webp" width="240" alt="Storico degli acquisti e del cashback dei titoli"> |

| Valore a mano | Istituti | Andamento |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-market-value-manual.webp" width="240" alt="Valore di un fondo pensione inserito a mano, con il grafico"> | <img src="docs/media/screenshots/dark-institutions.webp" width="240" alt="Bucket raggruppati per banca e confrontati con il saldo in banca"> | <img src="docs/media/screenshots/dark-trends.webp" width="240" alt="Andamento del patrimonio su un anno"> |

| Impostazioni | Notifiche | PIN dell’app |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/dark-settings.webp" width="240" alt="Impostazioni"> | <img src="docs/media/screenshots/dark-notifications.webp" width="240" alt="Notifiche via email"> | <img src="docs/media/screenshots/dark-pin.webp" width="240" alt="Schermata del PIN"> |

| Tema chiaro | Previsioni (chiaro) | Accesso |
| :---: | :---: | :---: |
| <img src="docs/media/screenshots/light-home.webp" width="240" alt="Home in tema chiaro"> | <img src="docs/media/screenshots/light-planned.webp" width="240" alt="Spese previste in tema chiaro"> | <img src="docs/media/screenshots/dark-login.webp" width="240" alt="Pagina di accesso"> |

### Desktop

<img src="docs/media/screenshots/desktop-home.webp" alt="Home su desktop con patrimonio, bucket, trasferimento rapido e scadenze">

<p align="center">
  <img src="docs/media/screenshots/desktop-planned.webp" width="49%" alt="Spese previste su desktop">
  <img src="docs/media/screenshots/desktop-trends.webp" width="49%" alt="Andamento su desktop">
</p>

<sub>Le schermate mostrano un account dimostrativo: persone, banche e importi sono inventati.</sub>

## Principi del progetto

- **Precisione prima di tutto.** Gli importi sono gestiti in centesimi interi: nessun arrotondamento involontario nei calcoli.
- **Storico affidabile.** Ogni correzione diventa un nuovo movimento: la storia non viene riscritta.
- **Operazioni atomiche.** Trasferimenti, distribuzioni e ribilanciamenti si completano per intero oppure non avvengono; il server ricalcola tutto senza fidarsi delle anteprime.
- **Mobile prima di tutto.** Tastierino per gli importi, controlli touch ampi, aree sicure di iPhone e finestre pensate per la tastiera virtuale.
- **Autonomia.** Nessun tracker, font remoto, pubblicità o servizio esterno necessario al funzionamento. I prezzi automatici sono facoltativi: verso l’esterno va solo il codice del titolo, mai quote o importi. Anche gli assistenti AI sono facoltativi: i tuoi dati arrivano a uno di loro solo se lo colleghi tu con una chiave.

## Tecnologie

React, TypeScript, Vite, Fastify, PostgreSQL, Docker Compose e PWA.

Per installazione locale, build, test, configurazione e deploy consulta il [README tecnico](README.tecnico.md).

## Licenza

Distribuito con licenza [MIT](LICENSE). Per segnalare una vulnerabilità segui [SECURITY.md](SECURITY.md).

---

WorthSplit è un progetto personale. Usalo come strumento di organizzazione: non costituisce consulenza finanziaria.
