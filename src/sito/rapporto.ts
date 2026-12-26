/**
 * Rapporto giornaliero di controllo del sito (Daniele, 26/12/2026): AAAA-MM-GG_CONTROLLO_SITO.json.
 *
 * Confronta quello che è ONLINE (dati/indice.json letto dal sito) con il database e scrive un file con:
 *   - il giro del giorno: inizio, fine, esito, errori, aste nuove, aggiornate, uscite;
 *   - le aste visibili che non dovrebbero esserlo: termine delle offerte passato, sospese o revocate (numero e id);
 *   - per categoria: totale, con foto, senza foto, senza perizia, senza mq, senza stima, senza occupazione,
 *     vendita entro 30 giorni e senza foto; per ogni mancanza il motivo: «assente alla fonte», «manca da noi»,
 *     «non ancora verificato»;
 *   - la catena delle foto: campi previsti, «non misurato» finché i dati non ci sono;
 *   - 5 aste di campione con foto, termine e data attesi.
 * Nel file non entrano mai dati di clienti, nomi di persone o segreti: solo numeri d'asta, conteggi, date e stati.
 *
 * Il programma legge soltanto (database in sola lettura, sito via HTTP) e scrive un solo file nella cartella indicata.
 * Lo lancia il Mac mini (scripts/mac/controllo-sito.sh), che scrive nella cartella di Drive: le credenziali Drive del
 * giro su GitHub vedono solo i file creati dal programma e in quella cartella non possono scrivere.
 *
 *   npm run sito:rapporto                          → stampa il rapporto
 *   npm run sito:rapporto -- --uscita <cartella>   → scrive il file quando il giro del giorno è concluso
 *   … --comunque                                   → lo scrive anche a giro non concluso o fallito (entro le 10:00)
 *   SITO_URL (predefinito https://www.asteonlineitalia.it), GIRI_GITHUB (facoltativa: JSON di «gh run list»)
 */
import "dotenv/config";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ASTA_IN_VENDITA, connettiPostgres, E_PERIZIA, type Query } from "../db/repo.js";
import { occupazione } from "./dati.js";

export const SITO_PREDEFINITO = "https://www.asteonlineitalia.it";
export const MOTIVI = ["assente alla fonte", "manca da noi", "non ancora verificato"] as const;
export type Motivo = (typeof MOTIVI)[number];
export const MANCANZE = ["foto", "perizia", "mq", "stima", "occupazione"] as const;
export type Mancanza = (typeof MANCANZE)[number];
const NON_MISURATO = "non misurato";
const ADESSO = "(now() at time zone 'Europe/Rome')";

/** Nome del file del giorno (data di Roma). */
export function nomeFile(data: string): string {
  return `${data}_CONTROLLO_SITO.json`;
}

/** Data e ora di Roma: { data: "2026-12-26", ora: "09:41" }. */
export function quandoRoma(d: Date): { data: string; ora: string } {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d)) p[x.type] = x.value;
  return { data: `${p.year}-${p.month}-${p.day}`, ora: `${p.hour === "24" ? "00" : p.hour}:${p.minute}` };
}

// ───────────── il giro del giorno ─────────────

export interface Raccolta {
  id: number;
  inizio: string;
  fine: string | null;
  stato: string; // in_corso | ok | errore | interrotta
  richieste: number;
  nuove: number;
  aggiornate: number;
  variazioni: number;
  errori: number;
}
export type EsitoGiro = "riuscito" | "raccolta riuscita, sito non ancora aggiornato" | "in corso" | "fallito" | "non partito";

/**
 * Esito del giro dalle raccolte di oggi e dall'indice online. «Riuscito» solo se l'ultima raccolta è finita bene E
 * l'indice online è stato scritto dopo: il 25/12 la raccolta era riuscita ma il caricamento su Aruba no.
 */
export function riassuntoGiro(raccolte: Raccolta[], indiceAggiornato: string | null, uscite: number | null) {
  const somma = (k: "nuove" | "aggiornate" | "errori") => raccolte.reduce((s, r) => s + r[k], 0);
  const ultima = raccolte[raccolte.length - 1];
  const fineBuona = [...raccolte].reverse().find((r) => r.stato === "ok" && r.fine)?.fine ?? null;
  // l'indice porta l'ora di fine dell'ultima raccolta riuscita: se è quella di oggi (o dopo), il sito è aggiornato
  const sitoAggiornato = !!fineBuona && !!indiceAggiornato && Date.parse(indiceAggiornato) >= Date.parse(fineBuona) - 1000;
  let esito: EsitoGiro;
  if (!ultima) esito = "non partito";
  else if (raccolte.some((r) => r.stato === "in_corso")) esito = "in corso";
  else if (ultima.stato !== "ok") esito = "fallito";
  else esito = sitoAggiornato ? "riuscito" : "raccolta riuscita, sito non ancora aggiornato";
  return {
    esito,
    inizio: raccolte[0]?.inizio ?? null,
    fine: raccolte.some((r) => !r.fine) ? null : (ultima?.fine ?? null),
    errori: somma("errori"),
    aste_nuove: somma("nuove"),
    aste_aggiornate: somma("aggiornate"),
    aste_uscite: uscite,
    sito: { indice_aggiornato_il: indiceAggiornato, aggiornato_dopo_la_raccolta: sitoAggiornato },
    raccolte,
  };
}

/** Esecuzioni di «Raccolta aste PVP» su GitHub di oggi, dal JSON di `gh run list` (solo numeri, stati e orari). */
export function giriGithub(json: string | undefined, data: string) {
  if (!json) return NON_MISURATO;
  try {
    const righe = JSON.parse(json) as { number?: number; event?: string; status?: string; conclusion?: string | null; createdAt?: string; updatedAt?: string }[];
    return righe
      .filter((r) => r.createdAt && quandoRoma(new Date(r.createdAt)).data === data)
      .map((r) => ({ numero: r.number ?? null, avvio: r.event ?? null, stato: r.status ?? null, esito: r.conclusion || null, creato: r.createdAt, aggiornato: r.updatedAt ?? null }))
      .sort((a, b) => String(a.creato).localeCompare(String(b.creato)));
  } catch {
    return NON_MISURATO;
  }
}

// ───────────── le aste online, viste dal database ─────────────

/** Una riga per asta online: quello che serve per contare e per dire perché un dato manca. Nessun testo libero. */
export interface RigaAsta {
  id: number;
  categoria: string;
  in_vendita: boolean; // ASTA_IN_VENDITA: in corso e annuncio non chiuso dal PVP
  stato: string;
  vendita: string | null;
  termine: string | null;
  termine_passato: boolean;
  termine_non_credibile: boolean; // termine precedente alla pubblicazione dell'annuncio: errore di battitura alla fonte
  vendita_passata: boolean;
  entro_30_giorni: boolean;
  foto_fonte: number; // foto del PVP elencate nel database
  foto_altri_portali: number; // foto di altri portali nel database: oggi non si pubblicano
  ha_perizia: boolean; // perizia scaricata
  perizia_elencata: boolean; // un allegato che è una perizia esiste, scaricato o no
  perizia_da_scaricare: boolean; // elencata e non ancora tentata o in attesa
  esito: string | null; // lettura della perizia: ok | lotto_non_trovato | perizia_illeggibile | senza_perizia | errore | null
  mq: number | null;
  stima: boolean;
  stato_occupazione: string | null;
}

export const SQL_RIGHE = `
  select a.id_annuncio::text id, a.categoria, ${ASTA_IN_VENDITA} in_vendita, a.stato,
         to_char(a.data_ora_vendita, 'YYYY-MM-DD"T"HH24:MI') vendita,
         to_char(a.termine_offerte, 'YYYY-MM-DD"T"HH24:MI') termine,
         coalesce(a.termine_offerte < ${ADESSO}, false) termine_passato,
         coalesce(a.termine_offerte::date < a.data_pubblicazione, false) termine_non_credibile,
         coalesce(a.data_ora_vendita < ${ADESSO}, false) vendita_passata,
         coalesce(a.data_ora_vendita < ${ADESSO} + interval '30 days', false) entro_30_giorni,
         (select count(*)::int from immagini i where i.id_annuncio = a.id_annuncio and i.fonte = 'pvp') foto_fonte,
         (select count(*)::int from immagini i where i.id_annuncio = a.id_annuncio and i.fonte <> 'pvp') foto_altri_portali,
         exists (select 1 from allegati l where l.id_annuncio = a.id_annuncio and l.drive_file_id is not null and l.drive_file_id <> 'non-disponibile'
                   and ((l.tipo in ('PERIZ', 'STIMA') or l.nome_file ~* '(perizi|stima)') or ${E_PERIZIA})) ha_perizia,
         exists (select 1 from allegati l where l.id_annuncio = a.id_annuncio
                   and ((l.tipo in ('PERIZ', 'STIMA') or l.nome_file ~* '(perizi|stima)') or ${E_PERIZIA})) perizia_elencata,
         exists (select 1 from allegati l where l.id_annuncio = a.id_annuncio and l.drive_file_id is null
                   and ((l.tipo in ('PERIZ', 'STIMA') or l.nome_file ~* '(perizi|stima)') or ${E_PERIZIA})) perizia_da_scaricare,
         c.esito, c.mq, (c.valore_stima is not null) stima, c.stato_occupazione
    from aste a left join caratteristiche c on c.id_annuncio = a.id_annuncio
   where a.id_annuncio = any($1::bigint[])`;

/** Aste uscite dalle condizioni di pubblicazione dopo `da`: per data (vendita passata) o per stato (sospese, revocate…). */
export const SQL_USCITE = `
  select count(*)::int n from aste a
   where a.dettaglio_completo and a.categoria not in ('beni_mobili', 'crediti_societa')
     and not (${ASTA_IN_VENDITA} and a.data_ora_vendita >= ${ADESSO})
     and a.data_ora_vendita >= ($1::timestamptz at time zone 'Europe/Rome')
     and (${ASTA_IN_VENDITA} or exists (select 1 from variazioni v where v.id_annuncio = a.id_annuncio
            and v.campo in ('stato', 'stato_annuncio_pvp') and v.rilevato_il >= $1::timestamptz))`;

export const SQL_RACCOLTE = `
  select id::int, inizio, fine, stato, richieste, nuove, aggiornate, variazioni, errori from esecuzioni
   where (inizio at time zone 'Europe/Rome')::date = ${ADESSO}::date order by inizio`;

/** Elenco delle aste pubblicabili secondo il database: si usa solo se l'indice online non si legge. */
export const SQL_PUBBLICABILI = `
  select a.id_annuncio::text id from aste a
   where ${ASTA_IN_VENDITA} and a.dettaglio_completo and a.categoria not in ('beni_mobili', 'crediti_societa')
     and a.data_ora_vendita >= ${ADESSO}`;

// ───────────── perché un dato manca ─────────────

/** Motivo per cui manca la perizia (o null se c'è). */
function motivoPerizia(r: RigaAsta): Motivo | null {
  if (r.ha_perizia) return null;
  if (!r.perizia_elencata) return "assente alla fonte"; // l'annuncio non ha nessun allegato che sia una perizia
  if (r.perizia_da_scaricare) return "manca da noi"; // c'è, non l'abbiamo ancora scaricata
  return "non ancora verificato"; // elencata ma segnata «non disponibile»: tolta alla fonte o scaricamento abbandonato
}

/**
 * Motivo per cui manca un dato su un'asta online (null se il dato c'è).
 *  - foto: nessuna foto del PVP nel database = assente alla fonte; ci sono ma online ne risultano 0 = manca da noi;
 *  - perizia: nessun allegato che sia una perizia = assente alla fonte; elencata e da scaricare = manca da noi;
 *    segnata «non disponibile» = non ancora verificato;
 *  - mq, stima, occupazione (dati della perizia): senza perizia vale il motivo della perizia; perizia non ancora letta,
 *    illeggibile o lettura in errore = manca da noi; letta ma il dato non è stato trovato (o il lotto non è stato
 *    riconosciuto) = non ancora verificato: può mancare nella perizia o essere sfuggito alla lettura.
 * `r` nullo: asta online che non è nel database = non ancora verificato.
 */
export function motivo(campo: Mancanza, r: RigaAsta | null, fotoOnline: number): Motivo | null {
  if (!r) return campo === "foto" && fotoOnline > 0 ? null : "non ancora verificato";
  if (campo === "foto") return fotoOnline > 0 ? null : r.foto_fonte > 0 ? "manca da noi" : "assente alla fonte";
  if (campo === "perizia") return motivoPerizia(r);
  const letta = r.esito === "ok";
  const presente = campo === "mq" ? r.mq != null : campo === "stima" ? r.stima : occupazione(r.stato_occupazione) != null;
  if (letta && presente) return null;
  if (!r.ha_perizia) return motivoPerizia(r);
  if (letta || r.esito === "lotto_non_trovato") return "non ancora verificato";
  return "manca da noi"; // non letta, illeggibile, in errore, o «senza perizia» quando la perizia nel frattempo è arrivata
}

export interface VoceIndice {
  id: number;
  foto: number;
}

function contiVuoti() {
  return {
    totale: 0, con_foto: 0, senza_foto: 0, senza_perizia: 0, senza_mq: 0, senza_stima: 0, senza_occupazione: 0,
    vendita_entro_30_giorni_senza_foto: 0, senza_foto_ma_con_foto_di_altri_portali: 0,
    mancanze: Object.fromEntries(MANCANZE.map((m) => [m, Object.fromEntries(MOTIVI.map((x) => [x, 0]))])) as Record<Mancanza, Record<Motivo, number>>,
  };
}

/** Conteggi per categoria (più «tutte») delle aste online. */
export function perCategoria(indice: VoceIndice[], righe: Map<number, RigaAsta>) {
  const out: Record<string, ReturnType<typeof contiVuoti>> = { tutte: contiVuoti() };
  for (const v of indice) {
    const r = righe.get(v.id) ?? null;
    const cat = r?.categoria ?? "non nel database";
    for (const c of [(out[cat] ??= contiVuoti()), out.tutte]) {
      c.totale++;
      if (v.foto > 0) c.con_foto++;
      else {
        c.senza_foto++;
        if (r?.entro_30_giorni) c.vendita_entro_30_giorni_senza_foto++;
        if (r && r.foto_fonte === 0 && r.foto_altri_portali > 0) c.senza_foto_ma_con_foto_di_altri_portali++;
      }
      for (const m of MANCANZE) {
        const perche = motivo(m, r, v.foto);
        if (!perche) continue;
        c.mancanze[m][perche]++;
        if (m === "perizia") c.senza_perizia++;
        else if (m === "mq") c.senza_mq++;
        else if (m === "stima") c.senza_stima++;
        else if (m === "occupazione") c.senza_occupazione++;
      }
    }
  }
  return out;
}

/** Aste online che non dovrebbero esserlo (numero e id). Il termine non credibile sta a parte: non è un'asta scaduta. */
export function daTogliere(indice: VoceIndice[], righe: Map<number, RigaAsta>) {
  const gruppo = (ids: number[]) => ({ numero: ids.length, id: ids.sort((a, b) => a - b) });
  const con = (f: (r: RigaAsta) => boolean) => indice.filter((v) => { const r = righe.get(v.id); return !!r && f(r); }).map((v) => v.id);
  const nonInVendita = indice.map((v) => righe.get(v.id)).filter((r): r is RigaAsta => !!r && !r.in_vendita);
  return {
    termine_passato: gruppo(con((r) => r.in_vendita && r.termine_passato && !r.termine_non_credibile && !r.vendita_passata)),
    termine_non_credibile: gruppo(con((r) => r.termine_non_credibile)),
    sospese_o_revocate: { ...gruppo(nonInVendita.map((r) => r.id)), per_stato: conta(nonInVendita.map((r) => r.stato)) },
    vendita_passata: gruppo(con((r) => r.in_vendita && r.vendita_passata)),
    non_nel_database: gruppo(indice.filter((v) => !righe.has(v.id)).map((v) => v.id)),
  };
}
const conta = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

/**
 * Cinque aste di campione, diverse ogni giorno ma sempre le stesse nello stesso giorno: in vendita, con il termine
 * ancora aperto e credibile e la vendita non prima di dopodomani; tre con foto (se ci sono) e due qualunque.
 * Per ognuna quello che il sito deve mostrare: foto online, termine e data di vendita.
 */
export function campione(indice: VoceIndice[], righe: Map<number, RigaAsta>, data: string, sito: string, adesso: string) {
  const traDue = new Date(Date.parse(`${adesso}:00Z`) + 2 * 86_400_000).toISOString().slice(0, 16);
  const peso = (id: number) => { let h = 2166136261; for (const c of `${data}|${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const buone = indice.filter((v) => {
    const r = righe.get(v.id);
    return !!r && r.in_vendita && !r.termine_passato && !r.termine_non_credibile && !!r.vendita && r.vendita >= traDue;
  }).sort((a, b) => peso(a.id) - peso(b.id) || a.id - b.id);
  const conFoto = buone.filter((v) => v.foto > 0).slice(0, 3);
  const scelte = [...conFoto, ...buone.filter((v) => !conFoto.includes(v))].slice(0, 5);
  return scelte.map((v) => {
    const r = righe.get(v.id)!;
    return { id: v.id, foto: v.foto, termine: r.termine, data: r.vendita, pagina: `${sito}/#asta/${v.id}`, dati: `${sito}/dati/aste/${v.id}.json` };
  });
}

/** Catena delle foto: i campi sono previsti, i valori arrivano quando la misura esiste. */
export function catenaFoto() {
  return {
    alla_fonte: NON_MISURATO, // foto che gli annunci dichiarano
    scaricate: NON_MISURATO, // archiviate da noi
    scartate: NON_MISURATO, // tolte perché non sono foto dell'immobile (planimetrie, mappe, pagine di testo)
    convertite: NON_MISURATO, // preparate per il sito
    caricate: NON_MISURATO, // sul server
    dichiarate: NON_MISURATO, // quelle che indice e schede dicono di avere
    verificate_online: NON_MISURATO, // contate davvero sul server
    nota: "Valori «non misurato» finché la misura della catena foto non è disponibile.",
  };
}

export const LEGENDA = {
  "assente alla fonte": "Il dato non c'è nell'annuncio: nessuna foto del PVP (le sole che oggi si pubblicano), nessun allegato che sia una perizia.",
  senza_foto_ma_con_foto_di_altri_portali: "Aste senza foto del PVP per cui nel database ci sono foto di altri portali, oggi non pubblicate.",
  "manca da noi": "Alla fonte c'è, da noi no: foto non ancora online, perizia da scaricare o da leggere (anche illeggibile o lettura in errore).",
  "non ancora verificato": "Non si sa: perizia letta ma dato non trovato, lotto non riconosciuto, perizia segnata non disponibile, asta non nel database.",
  termine_non_credibile: "Termine delle offerte precedente alla pubblicazione dell'annuncio: errore di battitura alla fonte, l'asta non è scaduta.",
  aste_uscite: "Aste uscite dalle condizioni di pubblicazione dall'ultima raccolta riuscita prima di oggi: vendita passata, sospese, revocate, chiuse.",
  definitivo: "true quando il giro di oggi è riuscito e il sito è stato aggiornato dopo la raccolta; altrimenti il file descrive la situazione al momento della scrittura.",
};

// ───────────── composizione ─────────────

export interface Ingressi {
  quando: Date;
  sito: string;
  indice: { aggiornato: string | null; aste: VoceIndice[] } | null; // null = indice online non letto
  righe: RigaAsta[];
  raccolte: Raccolta[];
  uscite: number | null;
  giriGithub?: string;
}

export function componi(i: Ingressi) {
  const { data, ora } = quandoRoma(i.quando);
  const mappa = new Map(i.righe.map((r) => [r.id, r]));
  // senza indice online i conteggi si fanno sulle aste pubblicabili secondo il database (foto online: non note)
  const elenco: VoceIndice[] = i.indice?.aste ?? i.righe.map((r) => ({ id: r.id, foto: 0 }));
  const giro = riassuntoGiro(i.raccolte, i.indice?.aggiornato ?? null, i.uscite);
  return {
    file: nomeFile(data),
    versione: 1,
    data,
    scritto_il: i.quando.toISOString(),
    ora_di_roma: ora,
    definitivo: giro.esito === "riuscito",
    giro: { ...giro, github: giriGithub(i.giriGithub, data) },
    elenco_aste: i.indice ? "indice online" : "database (indice online non letto: foto online non misurate)",
    aste_online: elenco.length,
    visibili_da_togliere: daTogliere(elenco, mappa),
    categorie: perCategoria(elenco, mappa),
    catena_foto: catenaFoto(),
    campione: campione(elenco, mappa, data, i.sito, `${data}T${ora}`),
    legenda: LEGENDA,
  };
}

/** Il file del giorno è già quello definitivo? (allora non si riscrive) */
export function giaDefinitivo(percorso: string): boolean {
  try {
    return existsSync(percorso) && JSON.parse(readFileSync(percorso, "utf8")).definitivo === true;
  } catch {
    return false;
  }
}

async function leggiIndice(sito: string): Promise<Ingressi["indice"]> {
  try {
    const r = await fetch(`${sito}/dati/indice.json`, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = (await r.json()) as { aggiornato?: string; aste?: { id: number; foto?: number }[] };
    if (!Array.isArray(d.aste)) throw new Error("indice senza elenco");
    return { aggiornato: d.aggiornato ?? null, aste: d.aste.map((a) => ({ id: Number(a.id), foto: Math.max(0, Number(a.foto) || 0) })) };
  } catch (err) {
    console.warn(`⚠️  Indice online non letto (${err instanceof Error ? err.message : err}): conto sulle aste del database`);
    return null;
  }
}

async function leggiRighe(q: Query, ids: number[]): Promise<RigaAsta[]> {
  const out: RigaAsta[] = [];
  for (let i = 0; i < ids.length; i += 4000) {
    const pezzo = await q<Omit<RigaAsta, "id"> & { id: string }>(SQL_RIGHE, [ids.slice(i, i + 4000)]);
    for (const r of pezzo) out.push({ ...r, id: Number(r.id) });
  }
  return out;
}

async function main() {
  const arg = process.argv.slice(2);
  const uscita = arg.includes("--uscita") ? arg[arg.indexOf("--uscita") + 1] : null;
  const comunque = arg.includes("--comunque");
  const sito = (process.env.SITO_URL || SITO_PREDEFINITO).replace(/\/+$/, "");
  const quando = new Date();
  const percorso = uscita ? join(uscita, nomeFile(quandoRoma(quando).data)) : null;
  if (percorso && giaDefinitivo(percorso)) {
    console.log(`Il rapporto di oggi è già definitivo: ${nomeFile(quandoRoma(quando).data)}`);
    return;
  }
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    await conn.q("set default_transaction_read_only = on"); // il rapporto legge soltanto
    const indice = await leggiIndice(sito);
    const ids = indice ? indice.aste.map((a) => a.id) : (await conn.q<{ id: string }>(SQL_PUBBLICABILI)).map((r) => Number(r.id));
    const righe = await leggiRighe(conn.q, ids);
    const raccolte = (await conn.q<Omit<Raccolta, "inizio" | "fine"> & { inizio: Date; fine: Date | null }>(SQL_RACCOLTE))
      .map((r) => ({ ...r, inizio: r.inizio.toISOString(), fine: r.fine ? r.fine.toISOString() : null }));
    const [prima] = await conn.q<{ fine: Date }>(
      `select fine from esecuzioni where stato = 'ok' and fine is not null and (inizio at time zone 'Europe/Rome')::date < ${ADESSO}::date order by fine desc limit 1`,
    );
    const da = prima?.fine ?? new Date(quando.getTime() - 86_400_000);
    const [{ n: uscite }] = await conn.q<{ n: number }>(SQL_USCITE, [da.toISOString()]);
    const rapporto = componi({ quando, sito, indice, righe, raccolte, uscite, giriGithub: process.env.GIRI_GITHUB });
    const testo = JSON.stringify(rapporto, null, 1) + "\n";
    if (!percorso) {
      process.stdout.write(testo);
      return;
    }
    if (!rapporto.definitivo && !comunque) {
      console.log(`Giro «${rapporto.giro.esito}»: il rapporto si scrive a giro concluso (o con --comunque).`);
      return;
    }
    writeFileSync(percorso, testo);
    console.log(`📋 Rapporto ${rapporto.definitivo ? "definitivo" : "provvisorio"} scritto: ${rapporto.file} (giro «${rapporto.giro.esito}», ${rapporto.aste_online} aste online)`);
  } finally {
    await conn.chiudi();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    // mai l'indirizzo del database nel registro: si tolgono le credenziali da qualunque indirizzo nel messaggio
    console.error(`Rapporto non riuscito: ${String(err instanceof Error ? err.message : err).replace(/:\/\/[^/\s]*@/g, "://")}`);
    process.exit(1);
  });
}
