/**
 * Orchestratore della raccolta.
 *
 *   npm run raccolta                    → produzione (DATABASE_URL + Google Drive)
 *   npm run raccolta -- --locale        → prova: DB PGlite in .cache/db, PDF in .cache/archivio
 *   npm run raccolta -- --locale --limite 10   → prova su 10 aste nuove
 *   npm run raccolta -- --senza-file    → non scarica i PDF (solo dati)
 *   npm run raccolta -- --solo-perizie --perizie 20  → solo lettura delle perizie con l'AI (20 aste)
 *   npm run raccolta -- --senza-perizie → raccolta senza lettura delle perizie
 *   npm run raccolta -- --leggi-aste 4632708,4632629 → legge a richiesta le perizie di queste aste
 *   npm run raccolta -- --solo-perizie --fonti-esterne --fonti 500 → prima cerca perizie/foto mancanti su Fallco Aste (500 aste)
 *   npm run raccolta -- --senza-fonti   → non cerca perizie e foto sui siti di pubblicità
 *   npm run raccolta -- --senza-abbinamenti → non confronta le aste con le ricerche dei clienti
 *
 * Esce con codice ≠ 0 se la raccolta fallisce: GitHub Actions lo segnala via email.
 */
import "dotenv/config";
import { GIORNI_TRA_CONTROLLI, leggiAvanzamento, TIPI_LOTTO } from "../config/zone.js";
import { connettiPglite, connettiPostgres, Repo } from "./db/repo.js";
import { anagraficaDaFiltri, Geografia } from "./normalizza/geografia.js";
import { ErroreFatale, getJson, primoContatto, statistiche } from "./pvp/client.js";
import { Endpoint } from "./pvp/discovery.js";
import { ErroreSchema } from "./pvp/schemi.js";
import { ArchivioDrive, ArchivioLocale, type Archivio } from "./storage/archivio.js";
import { archiviaAllegati, elaboraAsta } from "./fasi/dettagli.js";
import { leggiElenco } from "./fasi/nuove.js";
import { LimiteSpesa, leggiPerizie } from "./fasi/caratteristiche.js";
import { perizieDaFonti } from "./fasi/fonti.js";
import { appendFileSync, writeFileSync } from "node:fs";
import { firmaZone, TempoScaduto, zoneAttive, type Contesto } from "./fasi/contesto.js";

const arg = (n: string) => process.argv.includes(n);
const valore = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const LOCALE = arg("--locale");
const LIMITE = valore("--limite") ? Number(valore("--limite")) : undefined;
/** Lettura a richiesta: perizie di aste precise, anche fuori dalle regole automatiche (box, terreni…). */
const LEGGI_ASTE = valore("--leggi-aste")
  ?.split(/[,\s]+/)
  .map(Number)
  .filter((n) => Number.isInteger(n) && n > 0);
const SOLO_PERIZIE = arg("--solo-perizie") || !!LEGGI_ASTE;
/** Quante aste leggere con l'AI per esecuzione (tetto di spesa) e quante in parallelo. */
const MAX_PERIZIE = Number(valore("--perizie") ?? process.env.MAX_PERIZIE ?? 1500);
const PERIZIE_PARALLELE = Number(process.env.PERIZIE_PARALLELE ?? 4);
const MINUTI_MAX = Number(process.env.MINUTI_MAX ?? valore("--minuti") ?? 330); // GitHub: max 6 ore per job
/** Minuti dedicati al download delle aste nuove: il resto resta alla manutenzione delle aste già note. */
const MINUTI_NUOVE = Number(process.env.MINUTI_NUOVE ?? valore("--minuti-nuove") ?? Math.max(MINUTI_MAX - 120, MINUTI_MAX / 2));

/** Avviso di limite di spesa: a schermo, nel riepilogo di GitHub e nel file letto dal workflow. */
function avvisoLimiteSpesa(testo: string) {
  console.warn(`\n💸 ${testo}`);
  const corpo =
    `La lettura delle perizie con l'AI si è fermata perché è stato raggiunto il limite di spesa ` +
    `mensile (o il credito) dell'account Anthropic.\n\n` +
    `- La raccolta delle aste è andata avanti normalmente: si è fermata solo la lettura delle perizie.\n` +
    `- Riprende da sola, da dove era rimasta, quando il limite si libera (nuovo mese) ` +
    `o se lo alzi su platform.claude.com → Spesa.\n\n` +
    `Dettaglio tecnico: ${testo}\n`;
  writeFileSync("avviso-perizie.md", corpo);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## 💸 Perizie ferme\n\n${corpo}`);
}

async function main() {
  const inizio = Date.now();
  const conn = LOCALE
    ? await connettiPglite(".cache/db")
    : await connettiPostgres(process.env.DATABASE_URL ?? errore("Manca DATABASE_URL (vedi README)."));
  const repo = new Repo(conn.q);
  const archivio: Archivio = arg("--senza-file") || LOCALE ? new ArchivioLocale() : new ArchivioDrive();
  // Raccolta pianificata: una volta al giorno dopo le 03:00. Mentre una regione è in caricamento invece
  // ogni avvio lavora (le raccolte si susseguono senza pause: vedi scripts/avanzamento.ts).
  if (arg("--notturna") && !leggiAvanzamento().inCaricamento) {
    const ora = Number(new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
    if (ora < 3) {
      console.log(`⏸️  Sono le ${ora} a Roma: la raccolta notturna parte dalle 03:00.`);
      await conn.chiudi();
      return;
    }
    if (await repo.esecuzioneGiaFattaOggi()) {
      console.log("⏸️  La raccolta di oggi è già stata fatta (o è in corso): nulla da fare.");
      await conn.chiudi();
      return;
    }
  }
  const altra = arg("--ignora-blocco") ? null : await repo.esecuzioneInCorso();
  if (altra) {
    console.log(
      `⏸️  L'esecuzione #${altra.id} è ancora in corso (avviata ${altra.inizio.toLocaleString("it-IT", { timeZone: "Europe/Rome" })}): ` +
        "non ne avvio un'altra per non raddoppiare le richieste al PVP.",
    );
    await conn.chiudi();
    return;
  }
  const zone = zoneAttive().map((z) => (z.province === "*" ? `${z.chiave}:*` : `${z.chiave}:${z.province.join(",")}`));
  const idEsec = await repo.iniziaEsecuzione(zone);
  console.log(`▶️  Esecuzione #${idEsec} — zone: ${zone.join(" | ")}${LOCALE ? " — MODALITÀ LOCALE" : ""}`);

  const ctx: Contesto = {
    ep: new Endpoint(repo.cacheEndpoint()),
    repo,
    geo: null as unknown as Geografia,
    archivio,
    scadenza: inizio + MINUTI_MAX * 60_000,
    limiteNuove: LIMITE,
    conta: { nuove: 0, aggiornate: 0, variazioni: 0, file: 0, rimosse: 0 },
  };

  let stato: "ok" | "errore" | "interrotta" = "ok";
  /** Per il ciclo regione per regione (npm run avanza): aste nuove rimaste da scaricare. */
  let arretrato = 0;
  let tempoScaduto = false;
  let elencoCompleto = false;
  let messaggio: string | undefined;
  let abbinamenti: number | null = null;

  /**
   * Elabora un'asta isolando gli errori: un'asta problematica viene saltata e registrata.
   * Si ferma tutto solo per: tempo scaduto, schema PVP cambiato, PVP irraggiungibile,
   * oppure 3 aste consecutive fallite.
   */
  const asteFallite: string[] = [];
  let fallimentiConsecutivi = 0;
  async function sicura(id: number, opz: Parameters<typeof elaboraAsta>[2]) {
    try {
      const esito = await elaboraAsta(ctx, id, opz);
      fallimentiConsecutivi = 0;
      return esito;
    } catch (err) {
      if (err instanceof TempoScaduto || err instanceof ErroreFatale || err instanceof ErroreSchema) throw err;
      const m = err instanceof Error ? err.message : String(err);
      asteFallite.push(`${id}: ${m}`);
      console.error(`   ⚠️  asta ${id} saltata: ${m}`);
      if (++fallimentiConsecutivi >= 3) throw new Error(`3 aste consecutive fallite, interrompo. Ultima: ${id} — ${m}`);
      return "errore" as const;
    }
  }
  try {
    if (!LOCALE && !arg("--senza-file")) await archivio.verifica();

    // anagrafica geografica (comuni, province, regioni) dal PVP — non serve per la sola lettura delle perizie
    if (!SOLO_PERIZIE) {
      // è il primo contatto con il PVP: se non risponde si insiste qualche minuto prima di perdere la raccolta del giorno
      const filtri = await primoContatto(() => ctx.ep.usa((e) => getJson(`${e.backoffice}/filtriRicercaVendite`)));
      const anag = anagraficaDaFiltri(filtri);
      ctx.geo = new Geografia(anag);
      if (!(await repo.anagraficaPresente())) {
        console.log("🗺️  Carico l'anagrafica di regioni, province e comuni…");
        await repo.caricaAnagrafica(anag);
      }
    }

    // 0. completa le aste rimaste a metà in esecuzioni precedenti
    const incomplete = SOLO_PERIZIE ? [] : await repo.asteIncomplete();
    if (incomplete.length) console.log(`\n🧩 Completo ${incomplete.length} aste rimaste a metà`);
    for (const id of incomplete) await archiviaAllegati(ctx, id);

    // 1. elenco del PVP (solo aste future): nuove, cambiate, sparite
    const elenco = SOLO_PERIZIE
      ? { candidati: new Map(), cambiate: [] as number[], visti: new Set<number>(), completo: false }
      : await leggiElenco(ctx);
    const lista = arg("--solo-ricontrollo") || SOLO_PERIZIE ? [] : [...elenco.candidati.values()].slice(0, LIMITE ?? Infinity);
    elencoCompleto = elenco.completo;
    arretrato = lista.length; // scende man mano che si scaricano
    console.log(`\n📥 Annunci nuovi da scaricare: ${lista.length}`);
    let i = 0;
    const esiti: Record<string, number> = {};
    const nuoviFuoriZona: number[] = [];
    try {
      for (const el of lista) {
        // tempo riservato alla manutenzione (ricontrollo, siti di pubblicità, perizie): le nuove si fermano
        // a MINUTI_NUOVE e riprendono alla prossima esecuzione (arretrato)
        if (Date.now() > inizio + MINUTI_NUOVE * 60_000) {
          arretrato = lista.length - i;
          console.log(`\n⏳ Tempo per le aste nuove finito: ne restano ${arretrato}, riprendo alla prossima esecuzione.`);
          break;
        }
        i++;
        const esito = await sicura(el.id, { elenco: el, conStorico: true });
        esiti[esito] = (esiti[esito] ?? 0) + 1;
        if (esito === "fuori_zona") {
          nuoviFuoriZona.push(el.id);
          console.log(`   · ${el.id}: fuori zona (provincia mancante nell'elenco, verificata dal dettaglio)`);
        }
        arretrato = lista.length - i;
        if (i % 10 === 0 || i === lista.length) {
          const min = ((Date.now() - inizio) / 60000).toFixed(0);
          console.log(`   ${i}/${lista.length} (${esito}) — file: ${ctx.conta.file}, richieste: ${statistiche.richieste}, ${min} min`);
        }
      }
    } finally {
      // anche se l'esecuzione si interrompe, quelli già verificati non si riscaricano più
      await repo.ricordaFuoriZona(nuoviFuoriZona, firmaZone()).catch((e) => console.error("Impossibile salvare gli annunci fuori zona:", e));
    }
    if (lista.length) console.log(`   esiti: ${JSON.stringify(esiti)}`);
    // 2. ricontrollo delle aste FUTURE già note: cambiate nell'elenco, sparite dall'elenco,
    //    oppure non ricontrollate da più di GIORNI_TRA_CONTROLLI giorni. Le aste passate non si toccano più.
    const daControllare =
      SOLO_PERIZIE || (LIMITE && !arg("--solo-ricontrollo"))
        ? []
        : [
            ...new Set([
              ...elenco.cambiate,
              ...(await repo.daRicontrollare({
                visti: elenco.completo ? elenco.visti : undefined,
                giorni: GIORNI_TRA_CONTROLLI,
                limite: 5000,
                forza: arg("--forza-ricontrollo"),
                tipi: TIPI_LOTTO,
              })),
            ]),
          ];
    if (elenco.cambiate.length) console.log(`\n✏️  Aste cambiate secondo l'elenco del PVP: ${elenco.cambiate.length}`);
    console.log(`\n🔁 Aste da ricontrollare: ${daControllare.length}`);
    i = 0;
    for (const id of daControllare) {
      i++;
      await sicura(id, { conStorico: false });
      if (i % 50 === 0) console.log(`   ${i}/${daControllare.length} — variazioni: ${ctx.conta.variazioni}`);
    }

    // 3. perizie e foto che mancano sul PVP, dai siti di pubblicità (Fallco Aste)
    if (!LIMITE && !LEGGI_ASTE && !arg("--senza-fonti") && !LOCALE && (!SOLO_PERIZIE || arg("--fonti-esterne"))) {
      // tetto per esecuzione: ogni asta sono ~10 richieste lente (scheda, perizia, foto)
      // FONTI_MAX=0 (variabile del repository) spegne la fase: dal 17/12 non si usano Fallco né altri portali
      // 19/12: spenta anche senza la variabile — foto e perizie dei portali vanno solo nell'archivio interno (npm run archivio)
      const limiteFonti = Number(valore("--fonti") ?? (process.env.FONTI_MAX || 0));
      if (limiteFonti > 0) await perizieDaFonti(ctx, { limite: limiteFonti });
      else console.log("\n🔎 Siti di pubblicità (Fallco Aste): fase spenta (FONTI_MAX=0)");
    }

    // 4. caratteristiche degli immobili dalle perizie (AI). Non tocca il PVP: i PDF sono già su Drive.
    if (!arg("--senza-perizie") && (!LIMITE || SOLO_PERIZIE)) {
      try {
        await leggiPerizie(ctx, { massimo: MAX_PERIZIE, parallele: PERIZIE_PARALLELE, ids: LEGGI_ASTE });
      } catch (err) {
        if (!(err instanceof LimiteSpesa)) throw err;
        // non è un errore della raccolta: avviso (su GitHub diventa una segnalazione via email)
        avvisoLimiteSpesa(err.message);
        messaggio = err.message;
      }
    }
  } catch (err) {
    if (err instanceof TempoScaduto) {
      tempoScaduto = true;
      messaggio = err.message;
      console.warn(`\n⏱️  ${err.message}`);
    } else {
      stato = err instanceof ErroreFatale ? "interrotta" : "errore";
      messaggio = err instanceof Error ? err.message : String(err);
      console.error(`\n❌ ${messaggio}`);
    }
  } finally {
    // 5. abbinamenti: le ricerche attive dei clienti contro le aste in corso. Si confrontano TUTTE
    //    le aste, non solo quelle cambiate stanotte: costa pochi millisecondi per ricerca e coglie
    //    anche le perizie lette ora e le aste ormai troppo vicine. Si fa anche se il tempo è scaduto.
    //    Un errore qui non ferma la raccolta né l'aggiornamento del sito: resta nel registro.
    if (stato === "ok" && !LOCALE && !arg("--senza-abbinamenti")) {
      try {
        const a = await repo.trovaAbbinamenti();
        abbinamenti = a.nuovi;
        console.log(`\n🤝 Abbinamenti: ${a.ricerche} ricerche attive, ${a.nuovi} aste nuove da valutare`);
      } catch (err) {
        const m = `Abbinamenti non riusciti: ${err instanceof Error ? err.message : String(err)}`;
        console.error(`\n⚠️  ${m}`);
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ⚠️ Abbinamenti\n\n${m}\n`);
        messaggio = messaggio ? `${messaggio}\n${m}` : m;
      }
    }
    if (asteFallite.length) {
      const elenco = `Aste saltate (${asteFallite.length}): ${asteFallite.slice(0, 20).join(" | ")}`;
      messaggio = messaggio ? `${messaggio}\n${elenco}` : elenco;
    }
    await repo
      .chiudiEsecuzione(idEsec, {
        stato,
        richieste: statistiche.richieste,
        nuove: ctx.conta.nuove,
        aggiornate: ctx.conta.aggiornate,
        variazioni: ctx.conta.variazioni,
        file_caricati: ctx.conta.file,
        errori: statistiche.errori,
        messaggio,
      })
      .catch((e) => console.error("Impossibile registrare la fine dell'esecuzione:", e));
  }

  const min = ((Date.now() - inizio) / 60000).toFixed(1);
  console.log(
    `\n${stato === "ok" ? "✅" : "❌"} Fine esecuzione #${idEsec} (${min} min): nuove ${ctx.conta.nuove}, ` +
      `ricontrollate ${ctx.conta.aggiornate}, variazioni ${ctx.conta.variazioni}, rimosse ${ctx.conta.rimosse}, ` +
      `file ${ctx.conta.file}, richieste PVP ${statistiche.richieste}, errori ${statistiche.errori}` +
      (abbinamenti === null ? "" : `, abbinamenti nuovi ${abbinamenti}`),
  );
  console.table(await repo.contaPerProvincia());
  // letto dal ciclo regione per regione (scripts/avanzamento.ts) e dal workflow per ripartire subito
  if (!LOCALE && !LIMITE)
    writeFileSync("stato-raccolta.json", JSON.stringify({ esecuzione: idEsec, stato, arretrato, tempoScaduto, elencoCompleto }));
  await conn.chiudi();
  if (stato !== "ok") process.exit(1);
}

function errore(m: string): never {
  throw new Error(m);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
