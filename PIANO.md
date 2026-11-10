# AsteOnline Italia — Fase 1: motore di raccolta PVP + database

> ⚠️ **Documento storico (superato).** È il piano scritto il 09/11/2026, prima di costruire il motore.
> Le note tecniche sul PVP (sezione 1) restano valide; il resto è stato in parte cambiato in corsa:
> - i documenti vanno su **Google Drive** (non nello Storage di Supabase);
> - la prima raccolta (backfill) è stata fatta sul Mac il 10/11/2026: 2.051 aste (Roma 1.599, Viterbo 303, Rieti 149);
> - la raccolta notturna gira su GitHub Actions con `--notturna` (una volta al giorno, dopo le 03:00 ora di Roma);
> - lo user-agent punta a www.asteonlineitalia.it;
> - gli annunci "fuori zona" già verificati sono ricordati in `pvp_config` (chiave `fuori_zona`).
>
> **Per l'uso quotidiano fa fede il [README](README.md).**


Piano da approvare prima di scrivere codice. Verifiche fatte sul PVP il 09/11/2026.

---

## 1. Cosa ho verificato sul PVP (e cosa cambia rispetto alle ipotesi)

### 1.1 Codici degli endpoint: discovery senza browser
Non serve Playwright per trovare i codici. La catena è tutta HTTP:

1. `GET https://pvp.giustizia.it/pvp/it/lista_annunci.page` → l'HTML contiene i widget con
   `config="{"systemParams":{"api":{"bo-ms":{"url":"/bo-5897bc47-986a1b71/bo-ms"}}}}"`
2. `GET {bo-ms}/fe-config/lista-annunci` → JSON con **tutti** i percorsi:
   ```json
   "host": "https://pvp.giustizia.it",
   "bucketsHost": "https://resource-pvp.giustizia.it",
   "msUrl": {
     "vendite":    "ve-3f723b85-986a1b71/ve-ms",
     "ricerca":    "ric-496b258c-986a1b71/ric-ms",
     "backoffice": "bo-5897bc47-986a1b71/bo-ms", ...
   }
   ```
3. I codici vanno in cache (tabella `pvp_config`). Se una chiamata risponde 404, la discovery
   riparte da capo una sola volta, poi ritenta.

Playwright resta come **piano B** (nel caso la pagina cambii struttura), non come dipendenza
standard. Così l'esecuzione su GitHub Actions resta leggera: niente Chromium da scaricare ogni notte.

### 1.2 Corpo JSON della ricerca (catturato da una ricerca reale)
Ricerca "Immobili, Italia, Lazio, Viterbo" fatta dal sito:
```
POST /ric-…/ric-ms/ricerca/vendite?language=it&page=1&size=12&sort=dataOraVendita,asc&sort=citta,asc
{"tipoLotto":"IMMOBILI","categoriaBene":[],"flagRicerca":1,
 "nazione":"Italia","regione":"Lazio","localita":"Viterbo","indirizzo":""}
```
Campi completi accettati (estratti dal codice del frontend):
`tipoLotto, categoriaLotto, categoriaBene[], tribunale, procedura, anno, prezzoBaseAstaMin,
prezzoBaseAstaMax, numeroInserzione, ricercaLibera, flagRicerca (0=raggio, 1=geografica),
nazione, regione, localita, indirizzo, coordIndirizzo, raggioIndirizzo, disponibilita, filtroAnnunci`.
Ordinamenti: `dataVendita`, `prezzoBaseAsta`, `dataPubblicazione` (asc/desc).

**⚠️ Scoperta importante: il PVP NON ha un filtro per provincia né per data.**
- Geografia: solo regione + comune (`localita`), oppure raggio da coordinate.
- Date: nessun filtro. Per questo "corpo vuoto = vendite del 2010": il Lazio da solo ha
  **22.004 annunci** storici.

**Come lo aggiro:**
- Filtro sul server per **regione** (o nessun filtro per tutta Italia), filtro **per provincia
  lato nostro** usando `indirizzo.provincia` di ogni risultato.
- `size=100` funziona: 100 annunci per richiesta invece di 12.
- **Nuove aste**: `sort=dataPubblicazione,desc`, sfoglio finché trovo una pagina interamente già nota.
- **Prima raccolta (backfill)**: `sort=dataVendita,desc`, sfoglio finché `dataOraVendita` < oggi − 30 giorni.
  Senza questo il backfill scaricherebbe 22.000 annunci vecchi.

### 1.3 Dettaglio: `GET /ve-…/ve-ms/vendite/{id}`
Contiene molto più dell'elenco:
- `lotto.idLotto` (serve per lo storico), indirizzo strutturato con **codici ISTAT**:
  `codProvincia: "RM"`, `codComune: 58091`, `descComune`, `descRegione`, lat/lon
- `procedura`: numero/anno RG (`numeRg`, `numeAnnoRg`), rito, registro, tribunale
- `codTipoVendita` (senza incanto…), `codModVendita` (asincrona telematica…), termine offerte
- `beni[]` con dati catastali (foglio, particella, sub), disponibilità (libero/occupato)
- `allegati[]` con tipo: `AVEND` avviso, `ORDIN` ordinanza, `PERIZ` perizia, `ALTRO` (spesso le foto in PDF)
- `eventiSignificativiEstesi[]`: rettifiche, rinvii, sospensioni (es. `AVRET` Avviso di rettifica)
- Esito a vendita conclusa: `codEsito` (`ASDES` deserta, `AGGIU` aggiudicata…), `descEsito`,
  `flgStatoAnnuncio` (`P` pubblicato, `C` concluso…), `dataConclusione`
- `soggetti[]`: custode, delegato (nome, telefono, email, codice fiscale)

Allegati scaricabili da `https://resource-pvp.giustizia.it{linkAllegato}` (verificato: 200, PDF).

**Foto:** negli annunci testati le immagini non sono campi separati: arrivano come PDF di tipo
`ALTRO`. Il campo `immagine` dell'elenco era vuoto su 100 annunci su 100. Gestirò entrambi i
casi: le immagini vere, se ci sono, vanno nel bucket `immagini`; altrimenti si salva il PDF foto tra gli allegati.

### 1.4 Storico: `GET /ve-…/ve-ms/vendite/lotti/{idLotto}/vendite-precedenti`
Funziona. Restituisce le schede complete degli esperimenti precedenti dello stesso lotto
(con esito, prezzo, data). Per un'asta al primo esperimento restituisce `[]`.

---

## 2. Struttura del progetto

```
asteonline-italia/
├─ .claude/settings.json          permessi pre-autorizzati (niente richieste continue)
├─ .github/workflows/raccolta.yml cron notturno + email in caso di errore
├─ config/
│  ├─ zone.ts                     province attive: ["VT","RM","RI"] → tutta Italia = ["*"]
│  └─ tassonomia.ts               mappa categorie PVP → categorie interne
├─ supabase/migrations/0001_schema.sql
├─ src/
│  ├─ pvp/
│  │  ├─ discovery.ts             trova host e codici, cache in DB
│  │  ├─ client.ts                HTTP: 1 richiesta/2s + pausa casuale, retry, stop dopo 3 errori
│  │  ├─ schemi.ts                validazione Zod di ogni risposta (errore chiaro se cambia)
│  │  ├─ ricerca.ts               elenco paginato
│  │  ├─ dettaglio.ts             scheda + allegati
│  │  └─ storico.ts               vendite-precedenti
│  ├─ normalizza/                 categorie, comuni/province/regioni, stato asta
│  ├─ db/                         accesso Supabase (upsert idempotenti)
│  ├─ storage/                    upload allegati su Google Drive (API, OAuth)
│  ├─ fasi/
│  │  ├─ nuove.ts                 1. nuove aste
│  │  ├─ dettagli.ts              2. dettaglio + file
│  │  └─ aggiorna.ts              3. ricontrollo aste future e recenti
│  └─ index.ts                    orchestratore + log esecuzione
├─ scripts/
│  ├─ discovery-playwright.ts     piano B per la discovery
│  └─ verifica-campione.ts        confronto di 5 aste a caso con il PVP
├─ test/                          test unitari (normalizzazione, parser) su risposte reali salvate
└─ README.md                      in italiano
```
Stack: Node 20 + TypeScript, `undici`/fetch, `zod`, `@supabase/supabase-js`, `vitest`.

---

## 3. Schema SQL (definitivo, salvo tuo feedback)

```sql
-- Configurazione endpoint in cache
create table pvp_config (
  chiave text primary key,              -- 'ricerca','vendite','backoffice','host','buckets'
  valore text not null,
  aggiornato_il timestamptz default now()
);

-- Tabelle di riferimento per le pagine SEO
create table regioni  (cod_istat int primary key, nome text, slug text unique);
create table province (sigla text primary key, nome text, slug text unique,
                       cod_regione int references regioni);
create table comuni   (cod_istat int primary key, nome text, slug text,
                       sigla_provincia text references province, unique (sigla_provincia, slug));

create type categoria_interna as enum (
  'residenziale','commerciale','terreni','box','industriale','altro_immobile',
  'beni_mobili','crediti_societa');
create type stato_asta as enum (
  'in_corso','rinviata','sospesa','deserta','aggiudicata','revocata','conclusa','sconosciuto');

create table lotti (                     -- il lotto vive tra più esperimenti di vendita
  id_lotto bigint primary key,
  tribunale text, procedura text, anno_procedura int, numero_lotto text,
  creato_il timestamptz default now()
);

create table aste (                      -- un record per annuncio = esperimento di vendita
  id_annuncio bigint primary key,
  id_lotto bigint references lotti,
  tribunale text, cod_tribunale text,
  procedura text, anno_procedura int, rito text, numero_lotto text,
  tipo_lotto text, categoria_pvp text, tipologie_pvp text[],
  categoria categoria_interna,
  descrizione text,
  indirizzo text, cap text,
  cod_comune int references comuni, comune text,
  sigla_provincia text references province, provincia text,
  cod_regione int references regioni, regione text,
  lat double precision, lon double precision,
  prezzo_base numeric(14,2), offerta_minima numeric(14,2), rialzo_minimo numeric(14,2),
  tipo_vendita text, modalita_vendita text,
  data_ora_vendita timestamp, termine_offerte timestamp, data_pubblicazione date,
  stato_occupazione text,
  stato stato_asta default 'in_corso',
  esito_pvp text, data_conclusione date,
  dettaglio_completo boolean default false,  -- false finché scheda+allegati non sono salvati
  link_pvp text generated always as
    ('https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=' || id_annuncio) stored,
  raw_elenco jsonb, raw_dettaglio jsonb,
  hash_dettaglio text,                      -- per rilevare variazioni senza confronti campo per campo
  creato_il timestamptz default now(), aggiornato_il timestamptz default now(),
  ultimo_controllo timestamptz
);
create index on aste (sigla_provincia, data_ora_vendita);
create index on aste (categoria, sigla_provincia);
create index on aste (stato, data_ora_vendita);
create index on aste (data_pubblicazione desc);

create table beni (                        -- dati catastali e disponibilità per bene
  id_bene bigint primary key, id_annuncio bigint references aste on delete cascade,
  tipologia text, descrizione text, disponibilita text,
  foglio text, particella text, subalterno text
);

create table allegati (
  id_allegato bigint primary key, id_annuncio bigint references aste on delete cascade,
  tipo text,                                -- AVEND, ORDIN, PERIZ, ALTRO…
  nome_file text, dimensione bigint, url_pvp text,
  percorso_storage text,                    -- null finché non è caricato
  sha256 text, scaricato_il timestamptz
);

create table immagini (
  id bigserial primary key, id_annuncio bigint references aste on delete cascade,
  ordine int, url_pvp text, percorso_storage text, unique (id_annuncio, ordine)
);

create table eventi (                      -- rettifiche, rinvii, sospensioni dal PVP
  id_evento bigint primary key, id_annuncio bigint references aste on delete cascade,
  data date, cod_tipo text, tipo text, note text
);

create table variazioni (                  -- storico delle nostre rilevazioni
  id bigserial primary key, id_annuncio bigint references aste on delete cascade,
  campo text, valore_prima text, valore_dopo text, rilevato_il timestamptz default now()
);

create table storico_vendite (             -- esperimenti dello stesso lotto
  id_lotto bigint references lotti, id_annuncio bigint,
  data_vendita timestamp, prezzo_base numeric(14,2), offerta_minima numeric(14,2),
  esito text, primary key (id_lotto, id_annuncio)
);

create table esecuzioni (
  id bigserial primary key, inizio timestamptz default now(), fine timestamptz,
  stato text check (stato in ('in_corso','ok','errore','interrotta')),
  zone text[], richieste int default 0,
  nuove int default 0, aggiornate int default 0, variazioni int default 0,
  file_scaricati int default 0, errori int default 0, messaggio_errore text
);
```
Row Level Security attiva su tutte le tabelle: in questa fase scrive solo la service key.
Le colonne `raw_*` e i dati dei soggetti (codici fiscali di custodi e delegati) non saranno mai
esposti al frontend futuro.

**File su Google Drive (scelta dell'utente: tutti i PDF).** Struttura:
`AsteOnline Italia/allegati/{provincia}/{id_annuncio}/{tipo}-{id_allegato}.pdf`.
- Accesso via Google Drive API con OAuth del tuo account (client OAuth + refresh token salvato
  nei secret di GitHub). Un service account non va bene su un account gmail.com personale:
  non ha spazio proprio e non esistono Drive condivisi.
- Nel DB `allegati.percorso_storage` diventa `drive_file_id` (+ `drive_link`).
- Upload idempotente: se `drive_file_id` è già valorizzato, il file non si riscarica né si ricarica.
- Spazio: 8–15 GB per tre province, contro i 15 GB gratuiti condivisi con Gmail/Foto. Probabilmente serve
  Google One da 100 GB (circa 2 €/mese). Il piano gratuito di Supabase basta per il solo database.
- Per il sito futuro: i PDF andranno condivisi "chiunque abbia il link", oppure serviti tramite un
  piccolo proxy. Si decide nella fase frontend.

### Tassonomia interna (bozza, da affinare sui valori reali di `filtriRicercaVendite`)
| PVP | Interna |
|---|---|
| IMMOBILE_RESIDENZIALE | residenziale (box/posto auto se è l'unica tipologia → `box`) |
| IMMOBILE_COMMERCIALE | commerciale |
| TERRENO / TERRENI_* | terreni |
| IMMOBILE_INDUSTRIALE / produttivo | industriale |
| altri immobili | altro_immobile |
| tipoLotto MOBILI | beni_mobili |
| tipoLotto CREDITI/AZIENDE | crediti_societa |

---

## 4. Processo di ogni esecuzione

1. **Avvio**: riga in `esecuzioni` (stato `in_corso`), discovery (cache → verifica → eventuale rifacimento).
2. **Nuove aste**: per ogni regione delle zone configurate, ricerca `dataPubblicazione,desc`, size 100.
   Tengo solo le province configurate. Mi fermo quando una pagina intera è già presente nel DB
   (oppure, per sicurezza, quando `dataPubblicazione` è più vecchia dell'ultima esecuzione riuscita meno 3 giorni).
3. **Dettagli**: per ogni asta con `dettaglio_completo = false`: scheda, beni, eventi, allegati
   e foto, storico del lotto. Prima carico i file sullo Storage, poi scrivo nel DB in **una sola
   transazione** (funzione RPC Postgres). Solo alla fine segno `dettaglio_completo = true`.
   Se il run si interrompe, la volta dopo riprende da lì.
4. **Aggiornamento**: aste con vendita futura o passata da meno di 30 giorni e non controllate
   nelle ultime 20 ore. Riscarico il dettaglio e confronto l'hash. Se cambia, registro le
   differenze in `variazioni` e ricalcolo lo stato
   (`codEsito` → deserta/aggiudicata; eventi rinvio/sospensione/revoca). Se c'è un nuovo
   esperimento dello stesso lotto, lo collego tramite `id_lotto` e `storico_vendite`.
5. **Chiusura**: aggiorno `esecuzioni`. Con 3 errori consecutivi: stato `interrotta`, uscita
   con codice ≠ 0, quindi GitHub Actions fallisce e manda l'email.

**Rispetto del portale**: una richiesta alla volta, minimo 2 s + 0–1,5 s casuali tra una e l'altra
(anche per i PDF). Ritentativi con attesa 5 s → 15 s → 45 s. User-agent:
`AsteOnlineItalia-bot/1.0 (+https://<tuo-dominio>/bot; <email contatto>)`.

**Idempotenza** (seconda esecuzione = nessun duplicato): chiavi primarie = ID del PVP, sempre
`upsert`; allegati identificati da `id_allegato`, quindi un file già caricato non si riscarica.

---

## 5. Stime (VT + RM + RI)

Dai campioni: nel Lazio ci sono circa 2.500–3.000 aste future o recenti, di cui circa il 75% in VT/RM/RI
(Roma pesa molto).
- **Prima raccolta**: circa 2.000 schede + circa 6.000 PDF (avviso, ordinanza, perizia, foto) ≈ 8.000
  richieste × circa 2,7 s ≈ **6 ore**. Su GitHub Actions un job dura al massimo 6 ore: la prima
  raccolta la faccio girare in locale, oppure a tranche. Il processo è riprendibile, quindi
  nessun problema se si interrompe.
- **Esecuzione notturna a regime**: poche decine di nuove aste + circa 2.000 ricontrolli ≈ 1,5–2 ore.
  Per stare più leggeri: ricontrollo giornaliero solo per aste entro ±30 giorni dalla
  vendita, settimanale per le altre (vedi domanda 3).
- **Storage**: circa 6.000 PDF × 1–3 MB ≈ **8–15 GB** solo per tre province. Il piano gratuito
  Supabase ha 1 GB; il piano Pro (25 $/mese) include 100 GB.

---

## 6. Passi di costruzione (ognuno verificabile)

0. `.claude/settings.json` con permessi pre-autorizzati per il progetto.
1. **Discovery** → stampa i codici trovati; test: codice in cache falso → si autocorregge.
2. **Elenco** → conteggio aste per provincia su VT/RM/RI (nessuna scrittura).
3. **Dettaglio** → 3 schede salvate come fixture e validate con Zod.
4. **Database** → migration su Supabase, prima raccolta di prova limitata (es. 50 aste), poi completa.
5. **Aggiornamento** → seconda esecuzione: 0 nuove, 0 duplicati, solo variazioni reali.
6. **Pianificazione** → workflow GitHub Actions alle 03:30 Europe/Rome (due cron UTC per
   ora legale/solare, con controllo dell'ora), email su fallimento.
7. **Test finale** → aste per provincia + `verifica-campione.ts` su 5 aste a caso
   (prezzo, data, tribunale, procedura) confrontate con la scheda pubblica del PVP.

---

## 7. Cosa mi serve da te
Vedi le domande in chat: cartella/repo, progetto Supabase, quali file scaricare, frequenza
dei ricontrolli, canale per l'email di errore.
