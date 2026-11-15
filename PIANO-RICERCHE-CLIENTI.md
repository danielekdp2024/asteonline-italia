# AsteOnline Italia — Fase 2: ricerche dei clienti

> Piano da approvare prima di scrivere codice (15/11/2026).
> Si appoggia sul motore di raccolta già in funzione (README): stesso progetto Supabase,
> stesse tabelle `aste` e `caratteristiche`, nessun dato duplicato.

---

## 1. Cosa fa l'app

1. **Schede clienti**: anagrafica, contatti, consenso privacy, note, chi lo segue (Daniele / Alfonso).
2. **Ricerche salvate**: ogni cliente può avere più ricerche ("trilocale a Viterbo sotto 120.000 €",
   "negozio a Roma Nord libero").
3. **Abbinamenti automatici**: ogni notte, dopo la raccolta, il motore confronta le aste nuove o
   cambiate con tutte le ricerche attive e scrive gli abbinamenti. Lo stesso confronto parte
   subito quando una ricerca viene creata o modificata (così si vedono le aste già presenti).
4. **Scheda cliente → aste compatibili**: elenco da valutare, con stato
   `nuova → proposta al cliente → scartata` (e motivo dello scarto).
5. **Bozza email al cliente**: con le aste scelte l'app prepara il testo (dati oggettivi:
   comune, tipologia, mq, prezzo base, offerta minima, data asta, link PVP). Si rivede e si invia.
6. **Area clienti**: il cliente entra con la sua email, vede le sue ricerche e **solo le aste che
   gli abbiamo proposto**, può chiedere di modificare i criteri o chiedere informazioni su un'asta.

Coerente con la linea già decisa per il sito: **verso il cliente solo dati oggettivi**, nessuna
valutazione automatica (comparabili, prezzo di rivendita). Gli abbinamenti sono una scrematura,
la proposta resta una scelta umana.

---

## 2. Criteri di ricerca

| Criterio | Campo usato | Note |
|---|---|---|
| Zona | `sigla_provincia`, `cod_comune` | elenco di province e/o comuni |
| Zona a raggio (facoltativa) | `lat`, `lon` | "entro 15 km da Viterbo" |
| Categoria | `categoria` | residenziale, commerciale, box, terreni, industriale |
| Prezzo massimo | `offerta_minima` (default) o `prezzo_base` | da scegliere per ricerca |
| Prezzo minimo | idem | utile per investitori |
| Mq minimi / massimi | `caratteristiche.mq` | solo aste con perizia letta |
| Camere, bagni minimi | `caratteristiche.camere`, `bagni` | idem |
| Ascensore obbligatorio | `caratteristiche.ascensore` | idem |
| Escludi abusi | `caratteristiche.abusi` | idem |
| Data asta entro / non prima di | `data_ora_vendita` | per lasciare tempo a visita e offerta |

**Stato di occupazione: attenzione.** Il campo letto dalle perizie descrive la situazione
*fisica* (libero, occupato dal debitore, locato, occupato senza titolo). Per l'aggiudicatario conta
quella *giuridica*: senza un contratto opponibile alla procedura l'immobile è da considerare libero,
anche se occupato dal debitore. Il filtro proposto quindi è
**"escludi locati con contratto opponibile"**, non "solo liberi" (che scarterebbe aste buone).
Da confermare.

**Aste senza perizia letta** (box, terreni, capannoni, perizie illeggibili): per i criteri che
dipendono dalla perizia (mq, camere…) l'asta compare come "da verificare" invece di essere scartata.

---

## 3. Database (nuova migrazione `0003_clienti.sql`)

```sql
create table profili (            -- chi accede: staff o cliente (collegato a Supabase Auth)
  id uuid primary key references auth.users on delete cascade,
  ruolo text not null check (ruolo in ('staff','cliente')),
  nome text
);

create table clienti (
  id bigserial primary key,
  utente_id uuid references auth.users,      -- null finché non ha accesso all'area clienti
  nome text not null, cognome text, email text, telefono text,
  tipo text check (tipo in ('privato','investitore')),
  seguito_da uuid references profili,
  consenso_privacy timestamptz, note text,
  creato_il timestamptz default now()
);

create table ricerche (
  id bigserial primary key,
  cliente_id bigint not null references clienti on delete cascade,
  nome text not null,
  attiva boolean default true,
  province text[], comuni int[],
  centro_lat double precision, centro_lon double precision, raggio_km int,
  categorie text[],
  campo_prezzo text default 'offerta_minima' check (campo_prezzo in ('offerta_minima','prezzo_base')),
  prezzo_min numeric(14,2), prezzo_max numeric(14,2),
  mq_min int, mq_max int, camere_min int, bagni_min int,
  ascensore boolean, escludi_abusi boolean default false, escludi_locati boolean default false,
  giorni_minimi_all_asta int default 10,
  creato_il timestamptz default now(), aggiornato_il timestamptz default now()
);

create table abbinamenti (
  ricerca_id bigint references ricerche on delete cascade,
  id_annuncio bigint references aste on delete cascade,
  completo boolean not null,                 -- false = "da verificare" (manca la perizia)
  stato text default 'nuova' check (stato in ('nuova','proposta','scartata')),
  motivo_scarto text, proposta_il timestamptz,
  trovato_il timestamptz default now(),
  primary key (ricerca_id, id_annuncio)
);

create table email_clienti (
  id bigserial primary key,
  cliente_id bigint references clienti on delete cascade,
  oggetto text, testo text, aste bigint[],
  stato text default 'bozza' check (stato in ('bozza','inviata')),
  inviata_il timestamptz, creato_il timestamptz default now()
);
```

Funzione SQL `trova_abbinamenti(ricerca_id)` che fa il confronto, usata sia dal motore di notte
sia dall'app quando si salva una ricerca. Nuova fase nel motore, dopo le perizie:
`5. Abbinamenti` (per le sole aste nuove o cambiate nella notte: pochi millisecondi).

**Sicurezza (Row Level Security):**
- staff: legge e scrive tutto;
- cliente: legge solo il proprio record, le proprie ricerche e gli abbinamenti con stato `proposta`;
  delle aste vede solo le colonne pubbliche (una vista `aste_pubbliche`, senza `raw_*`, senza
  custodi/delegati e codici fiscali).

---

## 4. Interfaccia

Pagine HTML + JavaScript con `supabase-js`, nessun server da mantenere: stesso stile del sito,
pubblicate sullo stesso hosting e dominio (`www.asteonlineitalia.it/gestione` e `/area-clienti`).

**Gestione (staff)**
- Clienti: elenco con ricerca, numero di aste nuove per cliente, scheda cliente.
- Scheda cliente: dati, ricerche (crea/modifica/disattiva), aste compatibili raggruppate per
  ricerca, pulsanti "Proponi" / "Scarta", "Prepara email".
- Email: bozza modificabile, poi **Invia** (o "Copia" per mandarla dalla tua casella).
- Cruscotto: nuove aste abbinate stanotte, per cliente.

**Area clienti**
- Accesso con link via email (niente password da ricordare).
- Le mie ricerche (lettura + "chiedi una modifica"), le aste proposte con scheda e link PVP,
  pulsante "Mi interessa / chiedi informazioni" che arriva allo staff.

---

## 5. Passi di costruzione

1. Migrazione `0003_clienti.sql` + funzione di abbinamento + test su Postgres in memoria (come gli
   altri test del progetto).
2. Fase "Abbinamenti" nel motore notturno.
3. Area **gestione**: clienti, ricerche, aste compatibili, proponi/scarta. → Utilizzabile da subito.
4. Bozze email + invio.
5. Area **clienti** con accesso via email e RLS; prova con un cliente di test.
6. Informativa privacy per i clienti (dati personali e preferenze di investimento: titolare Alfa Capital).

---

## 6. Decisioni aperte

1. **Criteri**: la tabella del punto 2 va bene? Manca qualcosa (es. piano, giardino, box incluso)?
2. **Prezzo**: confronto di default sull'offerta minima (quella che il cliente può davvero offrire)?
3. **Invio email**: dall'app con un indirizzo del dominio (es. ricerche@asteonlineitalia.it, servizio
   tipo Resend, gratis fino a 3.000 email/mese), oppure solo bozza da copiare in Gmail?
4. **Sito**: dove si trova oggi la cartella del sito fatto con Craft Anything e su quale hosting
   andrà? L'area clienti va sotto lo stesso dominio.
5. **Documenti**: il cliente deve poter aprire la perizia? Oggi i PDF su Drive sono privati
   (scope `drive.file`): servirebbe un piccolo passaggio che li serve solo agli utenti autorizzati.
