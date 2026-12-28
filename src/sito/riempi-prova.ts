/**
 * Riempie il database di PROVA con dati già pubblici (proposta del 22/12/2026, ok di Daniele il 28/12/2026).
 *
 * Fonte: SOLO i file che chiunque scarica dal sito vero, `dati/indice.json` e `dati/aste/<numero>.json`.
 * Nessuna connessione al database vero: questo programma conosce un solo database, quello di DATABASE_URL, e ci scrive
 * soltanto se si dichiara «prova» (migrazione 0026). Il controllo è ripetuto dentro ogni istruzione di scrittura.
 *
 * Cosa scrive:
 *   · `regioni` e `province`: il Lazio e le sue cinque province (servono alle aste);
 *   · `aste`: tutte le aste del Lazio dell'indice pubblico;
 *   · `caratteristiche`: i dati della perizia che l'indice pubblico riporta (m², camere, bagni, valore di stima) e, per
 *     50 aste scelte, quelli della scheda pubblica (piano, pertinenze, descrizione…).
 * Cosa NON scrive, mai: richieste, crediti, pagamenti, iscritti, consulenze, perizie, allegati, foto. E nemmeno i campi
 * `occ` (occupazione) e `ab` (difformità) che i file pubblici di oggi riportano ancora: nel database di prova
 * `stato_occupazione` e `abusi` restano vuoti.
 *
 * Si può rilanciare: ogni riga si aggiorna, non si duplica. Le aste uscite dall'indice pubblico restano dove sono:
 * passata la data di vendita l'esportazione non le pubblica più.
 */
import { AmbienteSbagliato, statoDatabase } from "../ambiente-db.js";
import { nomeTipologia } from "./dati.js";

/** Da dove si leggono i file pubblici: il sito vero. Sola lettura, come un visitatore. */
export const FONTE_PUBBLICA = "https://www.asteonlineitalia.it/dati";
export const REGIONE = "Lazio";
/** Numerazione del PVP (vedi 0001_schema.sql): Lazio = 8. */
export const COD_REGIONE = 8;
export const PROVINCE: Record<string, string> = { RM: "Roma", VT: "Viterbo", FR: "Frosinone", LT: "Latina", RI: "Rieti" };
export const SCHEDE = 50;
/** Scritto in ogni riga creata qui, per riconoscerla. */
export const SEGNO = "file pubblici del sito (database di prova)";

/** Una riga di `dati/indice.json`. */
export interface AstaIndice {
  id: number; tip: string; cat: string; com: string | null; pr: string | null; prov: string | null; reg: string | null;
  trib: string | null; ind: string | null; term: string | null; rge: string | null; lotto: string | null;
  off: number | null; base: number | null; data: string; mq: number | null; cam: number | null; bagni: number | null;
  stima: number | null; pub: string | null;
  [altro: string]: unknown;
}
/** `dati/aste/<numero>.json`: la riga dell'indice più i dati della scheda. */
export interface SchedaPubblica extends AstaIndice {
  descr?: string | null; rialzo?: number | null; mod?: string | null; tipoVendita?: string | null;
  vani?: number | null; loc?: number | null; mqTipo?: string | null; piano?: string | null; asc?: boolean | null;
  pert?: string[] | null; stato?: string | null; anno?: number | null; ape?: string | null; unita?: number | null;
  risc?: string | null; pianiEd?: number | null; descrAi?: string | null; perizia?: string | null;
  geo?: [number, number] | null; agg?: string | null; scaduta?: boolean;
}

/** Esegue un'istruzione con i suoi parametri e restituisce le righe. */
export type QueryP = (sql: string, parametri?: unknown[]) => Promise<Record<string, unknown>[]>;

export const delLazio = (aste: AstaIndice[]): AstaIndice[] => aste.filter((a) => a.reg === REGIONE && !!a.pr && a.pr in PROVINCE);

/** Ribasso rispetto alla stima, come nella classifica della home: (stima − offerta minima) / stima. null se manca un importo. */
export function ribasso(a: Pick<AstaIndice, "stima" | "off">): number | null {
  return a.stima && a.off && a.off < a.stima ? (a.stima - a.off) / a.stima : null;
}
const lottoUnico = (a: AstaIndice) => ["", "LOTTO UNICO", "UNICO", "1"].includes((a.lotto ?? "").trim().toUpperCase());
/** Ciò che dall'indice pubblico si vede delle regole della classifica: importi coerenti e lotto unico. */
const datiPuliti = (a: AstaIndice) => !!a.base && !!a.off && a.off >= 1000 && a.off / a.base >= 0.5 && a.off / a.base <= 1.001 && lottoUnico(a);

/**
 * Le aste di cui si copia anche la scheda (proposta del 22/12/2026, punto 5): i 12 maggiori ribassi di Roma e i 12 di
 * Viterbo, più 26 che coprono gli altri casi (ribasso sopra il 60%, dati che la classifica esclude, immobili non
 * residenziali, Rieti, Latina, Frosinone). Scelta ripetibile: a parità di indice esce sempre lo stesso elenco.
 */
export function scegliSchede(aste: AstaIndice[], quante = SCHEDE): number[] {
  const lazio = delLazio(aste);
  const scelte: number[] = [];
  const prendi = (candidate: AstaIndice[], n: number) => {
    for (const a of candidate) {
      if (n <= 0 || scelte.length >= quante) return;
      if (!scelte.includes(a.id)) { scelte.push(a.id); n--; }
    }
  };
  const perRibasso = (x: AstaIndice, y: AstaIndice) => ribasso(y)! - ribasso(x)! || x.id - y.id;
  const perData = (x: AstaIndice, y: AstaIndice) => x.data.localeCompare(y.data) || x.id - y.id;
  const conRibasso = lazio.filter((a) => ribasso(a) != null);
  const inClassifica = conRibasso.filter((a) => ribasso(a)! <= 0.6 && datiPuliti(a)).sort(perRibasso);
  prendi(inClassifica.filter((a) => a.pr === "RM"), 12);
  prendi(inClassifica.filter((a) => a.pr === "VT"), 12);
  prendi(conRibasso.filter((a) => ribasso(a)! > 0.6).sort(perRibasso), 6);
  prendi(conRibasso.filter((a) => ribasso(a)! <= 0.6 && !datiPuliti(a)).sort(perRibasso), 6);
  for (const cat of ["box", "commerciale", "terreni", "industriale", "altro"]) prendi(lazio.filter((a) => a.cat === cat).sort(perData), 1);
  for (const pr of ["RI", "LT", "FR"]) prendi(lazio.filter((a) => a.pr === pr && a.cat === "residenziale" && a.mq != null).sort(perData), 3);
  prendi([...lazio].sort(perData), quante); // se un gruppo è scarso: le vendite più vicine
  return scelte;
}

/** Il nome pubblico della tipologia torna uguale partendo da una sola tipologia del PVP? Allora basta quella. */
const TIPOLOGIA_PVP: Record<string, string> = {
  Villa: "VILLA", Villino: "ABITAZIONE_IN_VILLINI", Appartamento: "APPARTAMENTO", Casale: "FABBRICATO_RURALE", Negozio: "NEGOZIO",
  Ufficio: "UFFICIO", Albergo: "ALBERGO", "Immobile commerciale": "FABBRICATI_COMMERCIALI", "Terreno edificabile": "LOTTO_EDIFICABILE",
  Terreno: "TERRENO", Capannone: "OPIFICIO", Laboratorio: "LABORATORIO", Magazzino: "MAGAZZINO", Box: "GARAGE",
  "Posto auto": "POSTO_AUTO", Cantina: "CANTINA", Fabbricato: "FABBRICATO",
};
export function tipologiePvp(tip: string, cat: string): string[] {
  const codice = TIPOLOGIA_PVP[tip];
  return codice && nomeTipologia([codice], cat) === tip ? [codice] : [];
}

const testo = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x : null);
const numero = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const intero = (x: unknown): number | null => (numero(x) != null && Number.isInteger(x) ? (x as number) : null);
const momento = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x) ? x.slice(0, 16) : null);
const giorno = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);

/** La riga di `aste` da un'asta dell'indice pubblico (e dalla sua scheda, se c'è). Mai occupazione. */
export function rigaAsta(a: AstaIndice, s?: SchedaPubblica) {
  const [procedura, anno] = (a.rge ?? "").split("/");
  return {
    id_annuncio: a.id,
    tribunale: a.trib ? `Tribunale di ${a.trib}` : null,
    procedura: procedura || null,
    anno_procedura: /^\d{4}$/.test(anno ?? "") ? Number(anno) : null,
    numero_lotto: testo(a.lotto),
    tipologie_pvp: tipologiePvp(a.tip, a.cat),
    categoria: a.cat,
    descrizione: testo(s?.descr),
    indirizzo: testo(a.ind),
    comune: testo(a.com),
    sigla_provincia: a.pr,
    provincia: testo(a.prov),
    regione: REGIONE,
    lat: numero(s?.geo?.[0]),
    lon: numero(s?.geo?.[1]),
    prezzo_base: numero(a.base),
    offerta_minima: numero(a.off),
    rialzo_minimo: numero(s?.rialzo),
    tipo_vendita: testo(s?.tipoVendita),
    modalita_vendita: testo(s?.mod),
    data_ora_vendita: momento(a.data),
    termine_offerte: momento(a.term),
    data_pubblicazione: giorno(a.pub),
    ultimo_controllo: testo(s?.agg),
  };
}

/**
 * La riga di `caratteristiche`: i dati della perizia che i file pubblici riportano. null se non ce n'è nessuno e il nome
 * della tipologia si ricava già dal PVP. `stato_occupazione` e `abusi` non ci sono: restano vuoti.
 */
export function rigaCaratteristiche(a: AstaIndice, s?: SchedaPubblica) {
  const tipologiaDallaPerizia = nomeTipologia(tipologiePvp(a.tip, a.cat), a.cat) !== a.tip;
  const haDati = [a.mq, a.cam, a.bagni, a.stima].some((x) => x != null) || !!s?.perizia || !!testo(s?.descrAi);
  if (!haDati && !tipologiaDallaPerizia) return null;
  return {
    id_annuncio: a.id,
    tipologia: tipologiaDallaPerizia ? a.tip.charAt(0).toLowerCase() + a.tip.slice(1) : null,
    camere: intero(a.cam), bagni: intero(a.bagni), locali: intero(s?.loc), vani_catastali: numero(s?.vani),
    mq: intero(a.mq), mq_tipo: testo(s?.mqTipo), piano: testo(s?.piano), ascensore: typeof s?.asc === "boolean" ? s.asc : null,
    unita: intero(s?.unita), anno_costruzione: intero(s?.anno), classe_energetica: testo(s?.ape),
    stato_manutenzione: testo(s?.stato), pertinenze: (s?.pert ?? []).filter((p) => typeof p === "string"),
    valore_stima: numero(a.stima), riscaldamento: testo(s?.risc), piani_edificio: intero(s?.pianiEd),
    descrizione: testo(s?.descrAi), creato_il: giorno(s?.perizia),
  };
}

// Ogni istruzione scrive solo se il database si dichiara «prova»: la condizione sta DENTRO l'istruzione.
const SOLO_PROVA = "(select nome from ambiente) = 'prova'";

const SQL_ASTE = `
insert into aste (id_annuncio, tribunale, procedura, anno_procedura, numero_lotto, tipo_lotto, tipologie_pvp, categoria, descrizione,
                  indirizzo, comune, sigla_provincia, provincia, cod_regione, regione, lat, lon, prezzo_base, offerta_minima,
                  rialzo_minimo, tipo_vendita, modalita_vendita, data_ora_vendita, termine_offerte, data_pubblicazione, stato,
                  stato_annuncio_pvp, dettaglio_completo, raw_elenco, ultimo_controllo)
select x.id_annuncio, x.tribunale, x.procedura, x.anno_procedura, x.numero_lotto, 'IMMOBILI', x.tipologie_pvp, x.categoria, x.descrizione,
       x.indirizzo, x.comune, x.sigla_provincia, x.provincia, ${COD_REGIONE}, x.regione, x.lat, x.lon, x.prezzo_base, x.offerta_minima,
       x.rialzo_minimo, x.tipo_vendita, x.modalita_vendita, x.data_ora_vendita, x.termine_offerte, x.data_pubblicazione, 'in_corso',
       'P', true, jsonb_build_object('fonte', '${SEGNO}'), coalesce(x.ultimo_controllo, now())
from jsonb_to_recordset($1::text::jsonb) as x(
  id_annuncio bigint, tribunale text, procedura text, anno_procedura int, numero_lotto text, tipologie_pvp text[], categoria text,
  descrizione text, indirizzo text, comune text, sigla_provincia text, provincia text, regione text, lat double precision,
  lon double precision, prezzo_base numeric, offerta_minima numeric, rialzo_minimo numeric, tipo_vendita text, modalita_vendita text,
  data_ora_vendita timestamp, termine_offerte timestamp, data_pubblicazione date, ultimo_controllo timestamptz)
where ${SOLO_PROVA}
on conflict (id_annuncio) do update set
  tribunale = excluded.tribunale, procedura = excluded.procedura, anno_procedura = excluded.anno_procedura,
  numero_lotto = excluded.numero_lotto, tipologie_pvp = excluded.tipologie_pvp, categoria = excluded.categoria,
  -- i dati della sola scheda non si perdono se al giro dopo l'asta non è più tra le 50 scelte
  descrizione = coalesce(excluded.descrizione, aste.descrizione), indirizzo = excluded.indirizzo, comune = excluded.comune,
  sigla_provincia = excluded.sigla_provincia, provincia = excluded.provincia, regione = excluded.regione,
  lat = coalesce(excluded.lat, aste.lat), lon = coalesce(excluded.lon, aste.lon), prezzo_base = excluded.prezzo_base,
  offerta_minima = excluded.offerta_minima, rialzo_minimo = coalesce(excluded.rialzo_minimo, aste.rialzo_minimo),
  tipo_vendita = coalesce(excluded.tipo_vendita, aste.tipo_vendita), modalita_vendita = coalesce(excluded.modalita_vendita, aste.modalita_vendita),
  data_ora_vendita = excluded.data_ora_vendita, termine_offerte = excluded.termine_offerte,
  data_pubblicazione = excluded.data_pubblicazione, ultimo_controllo = excluded.ultimo_controllo, aggiornato_il = now()
returning id_annuncio`;

const SQL_CARATTERISTICHE = `
insert into caratteristiche (id_annuncio, esito, tipologia, camere, bagni, locali, vani_catastali, mq, mq_tipo, piano, ascensore, unita,
                             anno_costruzione, classe_energetica, stato_manutenzione, pertinenze, valore_stima, riscaldamento,
                             piani_edificio, descrizione, dati, fonte, versione, creato_il)
select x.id_annuncio, 'ok', x.tipologia, x.camere, x.bagni, x.locali, x.vani_catastali, x.mq, x.mq_tipo, x.piano, x.ascensore, x.unita,
       x.anno_costruzione, x.classe_energetica, x.stato_manutenzione, coalesce(x.pertinenze, '{}'), x.valore_stima, x.riscaldamento,
       x.piani_edificio, x.descrizione, jsonb_build_object('_fonte', '${SEGNO}'), '${SEGNO}', 2, coalesce(x.creato_il, now())
from jsonb_to_recordset($1::text::jsonb) as x(
  id_annuncio bigint, tipologia text, camere int, bagni int, locali int, vani_catastali numeric, mq int, mq_tipo text, piano text,
  ascensore boolean, unita int, anno_costruzione int, classe_energetica text, stato_manutenzione text, pertinenze text[],
  valore_stima numeric, riscaldamento text, piani_edificio int, descrizione text, creato_il timestamptz)
where ${SOLO_PROVA}
on conflict (id_annuncio) do update set
  tipologia = excluded.tipologia, camere = excluded.camere, bagni = excluded.bagni, mq = excluded.mq, valore_stima = excluded.valore_stima,
  locali = coalesce(excluded.locali, caratteristiche.locali), vani_catastali = coalesce(excluded.vani_catastali, caratteristiche.vani_catastali),
  mq_tipo = coalesce(excluded.mq_tipo, caratteristiche.mq_tipo), piano = coalesce(excluded.piano, caratteristiche.piano),
  ascensore = coalesce(excluded.ascensore, caratteristiche.ascensore), unita = coalesce(excluded.unita, caratteristiche.unita),
  anno_costruzione = coalesce(excluded.anno_costruzione, caratteristiche.anno_costruzione),
  classe_energetica = coalesce(excluded.classe_energetica, caratteristiche.classe_energetica),
  stato_manutenzione = coalesce(excluded.stato_manutenzione, caratteristiche.stato_manutenzione),
  pertinenze = case when cardinality(excluded.pertinenze) > 0 then excluded.pertinenze else caratteristiche.pertinenze end,
  riscaldamento = coalesce(excluded.riscaldamento, caratteristiche.riscaldamento),
  piani_edificio = coalesce(excluded.piani_edificio, caratteristiche.piani_edificio),
  descrizione = coalesce(excluded.descrizione, caratteristiche.descrizione)
returning id_annuncio`;

/** Le tabelle che questo programma non tocca: si contano prima e dopo, e il numero non deve cambiare. */
export const TABELLE_DEI_CLIENTI = ["richieste_annuncio", "crediti", "pagamenti", "contatti_liste", "fatture_da_emettere", "allegati", "immagini"];

export interface Esito { aste: number; caratteristiche: number; schede: number; righe: Record<string, number> }

async function conta(q: QueryP, tabelle: string[]): Promise<Record<string, number>> {
  const esistenti = new Set((await q("select table_name from information_schema.tables where table_schema = 'public'")).map((r) => String(r.table_name)));
  const righe: Record<string, number> = {};
  for (const t of tabelle) if (esistenti.has(t)) righe[t] = Number((await q(`select count(*) n from ${t}`))[0].n);
  return righe;
}

/**
 * Scrive nel database di prova le aste del Lazio dell'indice pubblico e le schede indicate.
 * Va chiamata dentro una transazione: se qualcosa non torna lancia un errore e non resta scritto nulla.
 */
export async function riempi(q: QueryP, indice: AstaIndice[], schede: SchedaPubblica[]): Promise<Esito> {
  const stato = await statoDatabase((sql) => q(sql));
  if (stato !== "prova")
    throw new AmbienteSbagliato(`⛔ Il database ${stato === "vuoto" ? "è vuoto" : stato === "senza-dichiarazione" ? "non dichiara il suo ambiente" : `dichiara «${stato}»`}: ` +
      "le aste di prova si scrivono solo in un database che si dichiara «prova». Non è stato scritto nulla.");
  const lazio = delLazio(indice).filter((a) => momento(a.data));
  if (lazio.length < 100) throw new Error(`L'indice pubblico ha solo ${lazio.length} aste del ${REGIONE}: non sembra quello giusto. Non è stato scritto nulla.`);
  const scheda = new Map(schede.filter((s) => !s.scaduta).map((s) => [s.id, s]));
  const prima = await conta(q, TABELLE_DEI_CLIENTI);

  await q(`insert into regioni (cod_regione, nome, slug) select ${COD_REGIONE}, '${REGIONE}', 'lazio' where ${SOLO_PROVA} on conflict do nothing`);
  for (const [sigla, nome] of Object.entries(PROVINCE))
    await q(`insert into province (sigla, nome, slug, cod_regione) select $1, $2, $3, ${COD_REGIONE} where ${SOLO_PROVA} on conflict do nothing`, [sigla, nome, nome.toLowerCase()]);
  const aste = await q(SQL_ASTE, [JSON.stringify(lazio.map((a) => rigaAsta(a, scheda.get(a.id))))]);
  if (aste.length !== lazio.length) throw new Error(`Scritte ${aste.length} aste su ${lazio.length}: il database non ha accettato la scrittura. Non resta scritto nulla.`);
  const caratteristiche = lazio.map((a) => rigaCaratteristiche(a, scheda.get(a.id))).filter((c) => c != null);
  const lette = await q(SQL_CARATTERISTICHE, [JSON.stringify(caratteristiche)]);
  if (lette.length !== caratteristiche.length) throw new Error(`Scritte ${lette.length} letture su ${caratteristiche.length}. Non resta scritto nulla.`);

  const dopo = await conta(q, TABELLE_DEI_CLIENTI);
  for (const t of Object.keys(prima))
    if (prima[t] !== dopo[t]) throw new Error(`La tabella ${t} è cambiata (${prima[t]} → ${dopo[t]} righe): questo programma non deve toccarla. Non resta scritto nulla.`);
  const riservati = Number((await q(`select count(*) n from caratteristiche where fonte = '${SEGNO}' and (stato_occupazione is not null or abusi is not null)`))[0].n)
    + Number((await q(`select count(*) n from aste where raw_elenco->>'fonte' = '${SEGNO}' and stato_occupazione is not null`))[0].n);
  if (riservati) throw new Error(`${riservati} righe con occupazione o difformità: nel database di prova non devono esserci. Non resta scritto nulla.`);
  return { aste: aste.length, caratteristiche: lette.length, schede: lazio.filter((a) => scheda.has(a.id)).length,
    righe: { ...(await conta(q, ["aste", "caratteristiche", "regioni", "province"])), ...dopo } };
}

/** Il riepilogo che finisce nel registro del lavoro. */
export function riepilogo(e: Esito): string {
  return [`✓ Database di prova riempito dai file pubblici: ${e.aste} aste del ${REGIONE}, ${e.caratteristiche} con dati della perizia, ${e.schede} con la scheda.`,
    "Righe per tabella: " + Object.entries(e.righe).map(([t, n]) => `${t} ${n}`).join(", ") + "."].join("\n");
}
