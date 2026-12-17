/**
 * npm run avanza → ciclo regione per regione, dopo ogni raccolta (su GitHub, passo «Avanzamento regioni»).
 *
 * 1. Se la raccolta ha finito le aste nuove della regione in caricamento (nessun arretrato, elenco letto
 *    per intero), confronta l'elenco del PVP con il database. Se manca al massimo l'1% (aste pubblicate
 *    nel frattempo), la regione passa tra le pubblicate e parte la prima della coda: config/regioni.json
 *    cambia. Dal 17/12/2026 il giro non scrive più su main (main accetta solo PR): il file nuovo arriva come
 *    segnalazione e va salvato con una PR. Il ciclo è finito il 9/12/2026, quindi non dovrebbe più succedere.
 * 2. Avvisi (segnalazioni GitHub, che arrivano via email): regione pubblicata, confronto con buchi,
 *    caricamento fermo, database quasi pieno, tutta Italia completata.
 * 3. Dice al workflow se ripartire subito con un'altra raccolta (arretrato o regione nuova appena iniziata).
 *
 * Opzioni: --solo-confronto  stampa il confronto e non cambia nulla.
 */
import "dotenv/config";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { FILE_AVANZAMENTO, leggiAvanzamento, TIPI_LOTTO, type Avanzamento } from "../config/zone.js";
import { connettiPostgres, Repo } from "../src/db/repo.js";
import { firmaZone } from "../src/fasi/contesto.js";
import { isoLocaleRoma } from "../src/normalizza/stato.js";
import { statistiche } from "../src/pvp/client.js";
import { cacheSuFile, Endpoint } from "../src/pvp/discovery.js";
import { paginaRicerca } from "../src/pvp/ricerca.js";

export interface StatoRaccolta {
  esecuzione: number;
  stato: string;
  arretrato: number;
  tempoScaduto: boolean;
  elencoCompleto: boolean;
}
export interface Confronto {
  regione: string;
  pvp: number;
  presenti: number;
  mancanti: number[];
}

/** Il caricamento della regione è finito? (nessuna asta nuova rimasta, elenco letto tutto) */
export const caricamentoFinito = (s: StatoRaccolta | null) => !!s && s.stato === "ok" && s.arretrato === 0 && s.elencoCompleto;

/** Tolleranza: le aste pubblicate sul PVP dopo l'elenco letto dalla raccolta. */
export const regioneCompleta = (c: Confronto) => c.pvp > 0 && c.mancanti.length <= Math.max(5, Math.ceil(c.pvp * 0.01));

/** Regione in caricamento → pubblicate; parte la prima della coda. */
export function avanza(a: Avanzamento, oggi: string): Avanzamento {
  if (!a.inCaricamento) return a;
  const [prossima, ...coda] = a.coda;
  return {
    ...a,
    pubblicate: [...a.pubblicate, a.inCaricamento],
    inCaricamento: prossima ?? null,
    coda,
    completata: prossima ? null : oggi,
    ultimoControllo: oggi,
  };
}

const fmt = (n: number) => n.toLocaleString("it-IT");
const oggi = () => isoLocaleRoma().slice(0, 10);

/** Titolo e testo della segnalazione quando config/regioni.json cambia: il giro non lo salva più da solo. */
export const TITOLO_AVANZAMENTO = "Avanzamento regioni da salvare con una PR";
export function testoAvanzamento(nuovo: Avanzamento): string {
  return (
    "Il ciclo delle regioni ha cambiato `config/regioni.json`, ma il giro non scrive più su main.\n" +
    "Finché il file non viene salvato con una PR, il sito non vede il cambiamento e il ciclo lo ripropone a ogni raccolta.\n\n" +
    "Contenuto nuovo di `config/regioni.json`:\n\n```json\n" +
    JSON.stringify(nuovo, null, 2) +
    "\n```"
  );
}

/** Avviso: un file avviso-<chiave>.md (prima riga = titolo); il workflow ne fa una segnalazione GitHub. */
function avviso(chiave: string, titolo: string, testo: string) {
  writeFileSync(`avviso-${chiave}.md`, `${titolo}\n${testo}\n`);
  console.log(`\n📣 ${titolo}\n${testo}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## 📣 ${titolo}\n\n${testo}\n`);
}
function uscita(chiave: string, valore: string) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${chiave}=${valore}\n`);
  console.log(`→ ${chiave}=${valore}`);
}

async function confronta(repo: Repo, q: (s: string, p?: unknown[]) => Promise<any[]>, regione: string): Promise<Confronto> {
  const ep = new Endpoint(cacheSuFile());
  const limite = isoLocaleRoma().slice(0, 16);
  const ids = new Set<number>();
  for (let pagina = 0; pagina < 2000; pagina++) {
    const p = await paginaRicerca(ep, { regione, tipoLotto: TIPI_LOTTO.length === 1 ? TIPI_LOTTO[0] : undefined }, "dataVendita,desc", pagina);
    let fine = !p.elementi.length;
    for (const e of p.elementi) {
      if (!e.dataOraVendita || e.dataOraVendita.slice(0, 16) < limite) fine = true;
      else if (!TIPI_LOTTO.length || TIPI_LOTTO.includes(e.tipoLotto)) ids.add(e.id);
    }
    if (fine || p.ultima) break;
  }
  const fuoriZona = await repo.fuoriZonaNoti(firmaZone());
  const nelDb = new Set(
    (await q("select id_annuncio from aste where dettaglio_completo and id_annuncio = any($1::bigint[])", [[...ids]])).map((r) => Number(r.id_annuncio)),
  );
  const daContare = [...ids].filter((id) => !fuoriZona.has(id));
  return { regione, pvp: daContare.length, presenti: daContare.filter((id) => nelDb.has(id)).length, mancanti: daContare.filter((id) => !nelDb.has(id)) };
}

async function main() {
  const soloConfronto = process.argv.includes("--solo-confronto");
  const a = leggiAvanzamento();
  const stato: StatoRaccolta | null = existsSync("stato-raccolta.json") ? JSON.parse(readFileSync("stato-raccolta.json", "utf8")) : null;
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  const repo = new Repo(conn.q);
  let nuovo: Avanzamento = a;
  let ripartire = !!stato && stato.stato === "ok" && stato.arretrato > 0;

  console.log(`🗺️  Pubblicate: ${a.pubblicate.join(", ") || "—"} | in caricamento: ${a.inCaricamento ?? "—"} | in coda: ${a.coda.length}`);
  if (stato) console.log(`   Raccolta #${stato.esecuzione}: ${stato.stato}, arretrato ${stato.arretrato}, elenco completo ${stato.elencoCompleto}`);

  // 1. regione in caricamento: è completa?
  if (a.inCaricamento && (soloConfronto || caricamentoFinito(stato))) {
    const c = await confronta(repo, conn.q, a.inCaricamento);
    console.log(`\n🔎 ${c.regione}: sul PVP ${fmt(c.pvp)} aste future, nel database ${fmt(c.presenti)}, mancano ${fmt(c.mancanti.length)}`);
    if (!soloConfronto) {
      if (regioneCompleta(c)) {
        nuovo = avanza(a, oggi());
        avviso(
          "regione",
          nuovo.inCaricamento
            ? `${c.regione} pubblicata sul sito (${fmt(c.presenti)} aste) — inizia ${nuovo.inCaricamento}`
            : `${c.regione} pubblicata sul sito (${fmt(c.presenti)} aste) — tutta Italia completata`,
          `Confronto con il PVP: ${fmt(c.presenti)} aste future su ${fmt(c.pvp)} nel database` +
            (c.mancanti.length ? ` (mancano ${c.mancanti.length} annunci pubblicati nelle ultime ore: entrano alla prossima raccolta).` : ".") +
            `\n\nIl sito si aggiorna al termine di questa esecuzione. Regioni online: ${nuovo.pubblicate.join(", ")}.` +
            (nuovo.inCaricamento ? `\nOra si raccoglie ${nuovo.inCaricamento}; restano in coda: ${nuovo.coda.join(", ") || "nessuna"}.` : ""),
        );
        ripartire = !!nuovo.inCaricamento;
      } else {
        avviso(
          "confronto",
          `${c.regione}: raccolta finita ma mancano aste`, // titolo fisso: una sola segnalazione aperta
          `La raccolta non ha più aste nuove da scaricare, ma il confronto con il PVP trova ${fmt(c.mancanti.length)} aste future ` +
            `assenti dal database su ${fmt(c.pvp)}. La regione NON viene pubblicata: il ciclo riprova alla prossima raccolta.\n\n` +
            `Primi annunci mancanti: ${c.mancanti.slice(0, 20).join(", ")}\n\nServe un controllo: apri una sessione con Claude e incolla questo messaggio.`,
        );
      }
    }
  }

  if (!soloConfronto) {
    // 2. caricamento fermo: le ultime 4 esecuzioni concluse non hanno scaricato nulla e la regione non avanza
    const ultime = await conn.q<{ nuove: number; stato: string }>(
      "select nuove, stato from esecuzioni where stato <> 'in_corso' order by id desc limit 4",
    );
    if (a.inCaricamento && nuovo === a && ultime.length === 4 && ultime.every((e) => Number(e.nuove) === 0)) {
      avviso(
        "fermo",
        `Caricamento di ${a.inCaricamento} fermo`,
        `Le ultime 4 raccolte non hanno scaricato nessuna asta nuova e ${a.inCaricamento} non risulta completa ` +
          `(stati: ${ultime.map((e) => e.stato).join(", ")}). Serve un controllo: apri una sessione con Claude e incolla questo messaggio.`,
      );
    }

    // 3. spazio del database (Supabase): avviso all'80% del limite del piano (variabile DB_LIMITE_MB)
    const limiteMb = Number(process.env.DB_LIMITE_MB || 500);
    const [{ mb }] = await conn.q<{ mb: string }>("select pg_database_size(current_database()) / 1048576 as mb");
    console.log(`\n💾 Database: ${fmt(Number(mb))} MB su ${fmt(limiteMb)} MB del piano`);
    if (Number(mb) > limiteMb * 0.8) {
      avviso(
        "database",
        "Database quasi pieno",
        `Occupati ${fmt(Number(mb))} MB su ${fmt(limiteMb)} MB: superato l'80% dello spazio del piano Supabase. Oltre il limite il database va in sola lettura e la raccolta si ferma.\n` +
          `Se hai già un piano più grande, aggiorna la variabile DB_LIMITE_MB del repository (Settings → Secrets and variables → Actions → Variables).`,
      );
    }

    // 4. Il giro non scrive più su main (17/12/2026). Prima, ogni 30 giorni, il ciclo aggiornava una data in
    //    config/regioni.json e il workflow la salvava, perché GitHub spegne i workflow pianificati dopo 60 giorni senza
    //    attività nel repository: ora ci pensa lo script di riserva del Mac mini (scripts/mac/raccolta-riserva.sh), che a
    //    ogni passaggio riaccende i workflow pianificati se li trova spenti.
    //    Se l'avanzamento cambia davvero, il file nuovo arriva come segnalazione e si salva con una PR.
    if (nuovo !== a) {
      writeFileSync(FILE_AVANZAMENTO, JSON.stringify(nuovo, null, 2) + "\n");
      avviso("avanzamento", TITOLO_AVANZAMENTO, testoAvanzamento(nuovo));
    }
    uscita("cambiato", String(nuovo !== a));
    uscita("ripartire", String(ripartire));
  }
  console.log(`\nRichieste al PVP: ${statistiche.richieste}, errori: ${statistiche.errori}`);
  await conn.chiudi();
}

if (process.argv[1]?.endsWith("avanzamento.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
