/**
 * Simulazione dei tempi della raccolta, notte per notte, con le date vere del database: PRIMA (ricontrolli a ondate,
 * perizie solo se avanza tempo) e DOPO (parti uguali e 20 minuti per le perizie, src/fasi/ricontrolli.ts).
 *
 *   npx tsx scripts/simula-ricontrolli.ts                      → legge il database (DATABASE_URL), 14 notti
 *   npx tsx scripts/simula-ricontrolli.ts --notti 21 --md tabella.md
 *   npx tsx scripts/simula-ricontrolli.ts --salva dati.json    → salva anche i dati letti (solo numeri e date)
 *   npx tsx scripts/simula-ricontrolli.ts --da dati.json       → rifà i conti senza database
 *   npx tsx scripts/simula-ricontrolli.ts --dal 2              → nel DOPO la regola nuova parte dalla seconda notte
 *
 * NON lancia la raccolta, non chiama il PVP né l'AI e non scrive nel database: ogni lettura gira in una transazione
 * «read only». Il DOPO usa le stesse funzioni del giro (scegliRicontrolli, pianoTempi, manutenzione) con un orologio finto.
 *
 * Che cosa è vero e che cosa è stimato:
 *  - vere: le aste future, la data dell'ultimo controllo e la data di vendita di ognuna;
 *  - misurati sui giri del 26, 27, 29 e 30/12/2026: 2,8 secondi per ricontrollo, 24 per un'asta nuova con i suoi
 *    file, 3 per una perizia, 8 minuti per l'elenco del PVP;
 *  - stimati: le aste nuove di ogni notte (la media delle ultime 14 notti, con la distanza vera tra arrivo e vendita),
 *    le perizie da leggere (il 59% delle aste nuove, come nelle ultime 14 notti) e le aste non più nell'elenco del PVP,
 *    che si riaprono ogni notte (circa 300, come nelle notti del 24 e del 28/12).
 *  Le aste «cambiate» secondo l'elenco (una ventina per notte) non sono contate.
 */
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { GIORNI_TRA_CONTROLLI, TIPI_LOTTO } from "../config/zone.js";
import { TempoScaduto } from "../src/fasi/contesto.js";
import { manutenzione, MINUTI_PERIZIE, pianoTempi, scegliRicontrolli, TETTO_RICONTROLLI } from "../src/fasi/ricontrolli.js";

const valore = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const MIN = 60_000;
const GIORNO = 24 * 60 * MIN;
// tempi misurati (vedi sopra)
const MS_RICONTROLLO = 2_800;
const MS_NUOVA = 24_000;
const MS_PERIZIA = 3_000;
const MIN_ELENCO = 8;
const MINUTI_MAX = 330;
const MINUTI_NUOVE = 210;
const QUOTA_PERIZIE = 0.59;
const SPARITE_PER_NOTTE = 300;
/** Il giro parte alle 05:00:30 (avvio dal Mac mini). */
const PARTENZA = 5 * 60 * MIN + 30_000;

/** Dati letti dal database. Le date sono ore di Roma scritte come «2026-12-30T05:08:40». */
interface Dati {
  adesso: string;
  aste: { id: number; ultimo: string | null; vendita: string; creata: string; chiusa: boolean }[];
  /** Aste arrivate nelle ultime 14 notti: giorni tra l'arrivo e la vendita. */
  distanze: number[];
}

async function leggiDati(): Promise<Dati> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Manca DATABASE_URL (oppure usa --da dati.json).");
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {}, connect_timeout: 30 });
  const ORA = `'YYYY-MM-DD"T"HH24:MI:SS'`;
  try {
    return await sql.begin("read only", async (t) => {
      const [{ adesso }] = await t.unsafe(`select to_char(now() at time zone 'Europe/Rome', ${ORA}) adesso`);
      const aste = await t.unsafe(
        `select id_annuncio::float8 id, to_char(ultimo_controllo at time zone 'Europe/Rome', ${ORA}) ultimo,
                to_char(data_ora_vendita, ${ORA}) vendita, to_char(creato_il at time zone 'Europe/Rome', ${ORA}) creata,
                (stato_annuncio_pvp = 'C') is true chiusa
         from aste
         where dettaglio_completo and stato <> 'rimossa'
           and data_ora_vendita >= (now() at time zone 'Europe/Rome')
           and ($1::text[] is null or tipo_lotto = any($1::text[]))
         order by id_annuncio`,
        [TIPI_LOTTO.length ? TIPI_LOTTO : null],
      );
      const distanze = await t.unsafe(
        `select (extract(epoch from data_ora_vendita - (creato_il at time zone 'Europe/Rome')) / 86400)::float8 g
         from aste
         where creato_il > now() - interval '14 days' and data_ora_vendita is not null
           and ($1::text[] is null or tipo_lotto = any($1::text[]))
         order by id_annuncio`,
        [TIPI_LOTTO.length ? TIPI_LOTTO : null],
      );
      return {
        adesso: adesso as string,
        aste: aste.map((a) => ({ id: Number(a.id), ultimo: a.ultimo, vendita: a.vendita, creata: a.creata, chiusa: !!a.chiusa })),
        distanze: distanze.map((d) => Math.round(Number(d.g) * 100) / 100),
      };
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Le ore di Roma si trattano come se fossero UTC: servono solo differenze e date del calendario. */
const ms = (s: string) => Date.parse(`${s}Z`);
const giornoDi = (t: number) => Math.floor(t / GIORNO);
const dataDi = (t: number) => new Date(t).toISOString().slice(0, 10);

interface Asta {
  id: number;
  ultimo: number; // ms; 0 = mai controllata
  vendita: number;
  sparita: boolean;
  /** Giorno di arrivo, per le aste nuove della simulazione. */
  arrivo?: number;
}

export type { Dati };

export interface Notte {
  data: string;
  /** Aste future a inizio giro. */
  future: number;
  nuove: number;
  ricontrollate: number;
  anticipate: number;
  /** Ricontrolli scelti e non fatti: passano alla notte dopo. */
  rimaste: number;
  minuti: number;
  /** Giorni senza controllo dell'asta rimasta più indietro quella notte (tra quelle riaperte, al momento della riapertura, e le altre a fine giro). */
  attesaMassima: number;
  perizieDaLeggere: number;
  perizieLette: number;
}

/** `dal`: con la regola «dopo», la prima notte (da 1) in cui vale la regola nuova; prima di quella vale la vecchia. */
export async function simula(dati: Dati, notti: number, regola: "prima" | "dopo", dal = 1): Promise<Notte[]> {
  const adesso = ms(dati.adesso);
  // le aste non più nell'elenco del PVP: prima quelle chiuse dal PVP e riaperte nell'ultimo giro, poi altre riaperte nell'ultimo giro
  const ultimoGiro = Math.max(...dati.aste.map((a) => (a.ultimo ? giornoDi(ms(a.ultimo)) : 0)));
  const sparite = new Set(
    dati.aste
      .filter((a) => a.ultimo && giornoDi(ms(a.ultimo)) === ultimoGiro && giornoDi(ms(a.creata)) < ultimoGiro)
      .sort((a, b) => Number(b.chiusa) - Number(a.chiusa) || a.id - b.id)
      .slice(0, SPARITE_PER_NOTTE)
      .map((a) => a.id),
  );

  let aste: Asta[] = dati.aste.map((a) => ({ id: a.id, ultimo: a.ultimo ? ms(a.ultimo) : 0, vendita: ms(a.vendita), sparita: sparite.has(a.id) }));
  const nuovePerNotte = Math.round(dati.distanze.length / 14);
  let prossimaDistanza = 0;
  let prossimoId = -1;
  let perizieInArretrato = 0;
  // prima notte: la prossima partenza delle 05:00 dopo «adesso»
  let giorno = giornoDi(adesso) + (adesso - giornoDi(adesso) * GIORNO < PARTENZA ? 0 : 1);
  const esiti: Notte[] = [];

  for (let n = 0; n < notti; n++, giorno++) {
    const inizio = giorno * GIORNO + PARTENZA;
    const fine = inizio + MINUTI_MAX * MIN;
    let ora = inizio + MIN_ELENCO * MIN;
    // aste nuove: si scaricano per prime, fino a MINUTI_NUOVE
    let nuove = 0;
    for (; nuove < nuovePerNotte && ora <= inizio + MINUTI_NUOVE * MIN; nuove++) {
      const distanza = dati.distanze.length ? dati.distanze[prossimaDistanza++ % dati.distanze.length] : 45;
      aste.push({ id: prossimoId--, ultimo: ora, vendita: ora + distanza * GIORNO, sparita: false, arrivo: giorno });
      ora += MS_NUOVA;
    }
    // le vendite passate escono dall'orizzonte
    const adessoGiro = ora;
    aste = aste.filter((a) => a.vendita >= adessoGiro);
    const perId = new Map(aste.map((a) => [a.id, a]));
    const perizieDaLeggere = perizieInArretrato + Math.round(nuove * QUOTA_PERIZIE);
    let perizieLette = 0;
    let attesa = 0;
    let fatte = 0;
    const riapri = (id: number) => {
      const a = perId.get(id)!;
      if (!a.sparita && a.ultimo) attesa = Math.max(attesa, ora - a.ultimo);
      a.ultimo = ora;
      ora += MS_RICONTROLLO;
      fatte++;
    };
    /** Legge le perizie fino a `limite`; se i minuti non bastano, tempo scaduto come nel giro vero. */
    const leggiPerizie = (limite: number) => {
      while (perizieLette < perizieDaLeggere) {
        if (ora > limite) throw new TempoScaduto("perizie non finite");
        perizieLette++;
        ora += MS_PERIZIA;
      }
    };
    let scelte: number[];
    let anticipate = 0;

    if (regola === "prima" || n < dal - 1) {
      // regola di prima: sparite, oppure ultimo controllo da più di 7 × 24 ore; per vendita; tetto 5.000.
      // Se il tempo finisce durante i ricontrolli il giro chiude lì e le perizie saltano.
      const soglia = ora - GIORNI_TRA_CONTROLLI * GIORNO;
      scelte = aste
        .filter((a) => a.sparita || a.ultimo < soglia)
        .sort((a, b) => a.vendita - b.vendita || a.id - b.id)
        .slice(0, TETTO_RICONTROLLI)
        .map((a) => a.id);
      let scaduto = false;
      for (const id of scelte) {
        if (ora > fine) {
          scaduto = true;
          break;
        }
        riapri(id);
      }
      if (!scaduto) {
        try {
          leggiPerizie(fine);
        } catch (err) {
          if (!(err instanceof TempoScaduto)) throw err;
        }
      }
    } else {
      // regola nuova: le stesse funzioni del giro, con l'orologio finto
      const turno = scegliRicontrolli(
        aste.map((a) => ({
          id: a.id,
          notti: a.ultimo ? giorno - giornoDi(a.ultimo) : null,
          vendita: new Date(a.vendita).toISOString().slice(0, 16).replace("T", " "),
          nuova: a.arrivo === giorno,
        })),
        { giorni: GIORNI_TRA_CONTROLLI, tetto: TETTO_RICONTROLLI, visti: new Set(aste.filter((a) => !a.sparita).map((a) => a.id)) },
      );
      scelte = turno.ids;
      anticipate = turno.anticipate;
      let limite = fine;
      await manutenzione({
        coda: [...scelte],
        tempi: pianoTempi(inizio, MINUTI_MAX, MINUTI_PERIZIE),
        adesso: () => ora,
        scadenza: (t) => {
          limite = t;
        },
        ricontrolla: async (id) => riapri(id),
        perizie: async () => leggiPerizie(limite),
      });
    }
    perizieInArretrato = perizieDaLeggere - perizieLette;
    // l'asta rimasta più indietro: tra quelle riaperte (al momento della riapertura) e le altre (a fine giro)
    for (const a of aste) if (!a.sparita && a.ultimo) attesa = Math.max(attesa, ora - a.ultimo);
    esiti.push({
      data: dataDi(inizio),
      future: aste.length,
      nuove,
      ricontrollate: fatte,
      anticipate,
      rimaste: scelte.length - fatte,
      minuti: Math.round((ora - inizio) / MIN),
      attesaMassima: Math.round((attesa / GIORNO) * 10) / 10,
      perizieDaLeggere,
      perizieLette,
    });
  }
  return esiti;
}

const it = (n: number) => n.toLocaleString("it-IT");
const giorni = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function tabella(prima: Notte[], dopo: Notte[]): string {
  const righe = [
    "| Notte | PRIMA ricontrollate | minuti | attesa massima | rimaste | perizie lette | DOPO ricontrollate | di cui anticipate | minuti | attesa massima | rimaste | perizie lette |",
    "|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|",
  ];
  prima.forEach((p, i) => {
    const d = dopo[i];
    const data = `${p.data.slice(8, 10)}/${p.data.slice(5, 7)}`;
    righe.push(
      `| ${data} | ${it(p.ricontrollate)} | ${p.minuti} | ${giorni(p.attesaMassima)} g | ${it(p.rimaste)} | ${p.perizieLette} su ${p.perizieDaLeggere} ` +
        `| ${it(d.ricontrollate)} | ${it(d.anticipate)} | ${d.minuti} | ${giorni(d.attesaMassima)} g | ${it(d.rimaste)} | ${d.perizieLette} su ${d.perizieDaLeggere} |`,
    );
  });
  return righe.join("\n");
}

export function riepilogo(nome: string, notti: Notte[]): string {
  const r = notti.map((n) => n.ricontrollate);
  return (
    `${nome}: ricontrolli per notte da ${it(Math.min(...r))} a ${it(Math.max(...r))}; giro più lungo ${Math.max(...notti.map((n) => n.minuti))} minuti; ` +
    `attesa massima ${giorni(Math.max(...notti.map((n) => n.attesaMassima)))} giorni; ` +
    `notti con ricontrolli rimasti ${notti.filter((n) => n.rimaste).length}; notti con perizie non lette ${notti.filter((n) => n.perizieLette < n.perizieDaLeggere).length}; ` +
    `ricontrolli in tutto ${it(r.reduce((a, b) => a + b, 0))}.`
  );
}

async function main() {
  const da = valore("--da");
  const dati: Dati = da ? JSON.parse(readFileSync(da, "utf8")) : await leggiDati();
  const salva = valore("--salva");
  if (salva) writeFileSync(salva, JSON.stringify(dati));
  const notti = Number(valore("--notti") ?? 14);
  const dal = Number(valore("--dal") ?? 1);
  const prima = await simula(dati, notti, "prima");
  const dopo = await simula(dati, notti, "dopo", dal);
  const testo = [
    `Dati letti il ${dati.adesso.slice(0, 16).replace("T", " alle ")} (ora di Roma): ${it(dati.aste.length)} aste future, ` +
      `${Math.round(dati.distanze.length / 14)} aste nuove per notte (media di 14 notti).` +
      (dal > 1 ? ` Nel DOPO la regola nuova parte dalla notte ${dal}.` : ""),
    "",
    tabella(prima, dopo),
    "",
    riepilogo("PRIMA", prima),
    riepilogo("DOPO", dopo),
  ].join("\n");
  console.log(testo);
  const md = valore("--md");
  if (md) writeFileSync(md, testo + "\n");
}

// si lancia solo da riga di comando: le prove importano le funzioni senza toccare il database
if (process.argv[1]?.endsWith("simula-ricontrolli.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
