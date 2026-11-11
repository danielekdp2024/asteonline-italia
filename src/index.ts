/**
 * Orchestratore della raccolta.
 *
 *   npm run raccolta                    → produzione (DATABASE_URL + Google Drive)
 *   npm run raccolta -- --locale        → prova: DB PGlite in .cache/db, PDF in .cache/archivio
 *   npm run raccolta -- --locale --limite 10   → prova su 10 aste nuove
 *   npm run raccolta -- --senza-file    → non scarica i PDF (solo dati)
 *
 * Esce con codice ≠ 0 se la raccolta fallisce: GitHub Actions lo segnala via email.
 */
import "dotenv/config";
import { FINESTRA_CONTROLLO_GIORNALIERO, GIORNI_DOPO_VENDITA, GIORNI_TRA_CONTROLLI_LONTANI } from "../config/zone.js";
import { connettiPglite, connettiPostgres, Repo } from "./db/repo.js";
import { anagraficaDaFiltri, Geografia } from "./normalizza/geografia.js";
import { ErroreFatale, getJson, statistiche } from "./pvp/client.js";
import { Endpoint } from "./pvp/discovery.js";
import { ErroreSchema } from "./pvp/schemi.js";
import { ArchivioDrive, ArchivioLocale, type Archivio } from "./storage/archivio.js";
import { archiviaAllegati, elaboraAsta } from "./fasi/dettagli.js";
import { trovaNuove } from "./fasi/nuove.js";
import { firmaZone, provinceZona, TempoScaduto, zoneAttive, type Contesto } from "./fasi/contesto.js";

const arg = (n: string) => process.argv.includes(n);
const valore = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const LOCALE = arg("--locale");
const LIMITE = valore("--limite") ? Number(valore("--limite")) : undefined;
const MINUTI_MAX = Number(process.env.MINUTI_MAX ?? valore("--minuti") ?? 330); // GitHub: max 6 ore per job

async function main() {
  const inizio = Date.now();
  const conn = LOCALE
    ? await connettiPglite(".cache/db")
    : await connettiPostgres(process.env.DATABASE_URL ?? errore("Manca DATABASE_URL (vedi README)."));
  const repo = new Repo(conn.q);
  const archivio: Archivio = arg("--senza-file") || LOCALE ? new ArchivioLocale() : new ArchivioDrive();
  if (arg("--notturna")) {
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
  let messaggio: string | undefined;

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

    // anagrafica geografica (comuni, province, regioni) dal PVP
    const filtri = await ctx.ep.usa((e) => getJson(`${e.backoffice}/filtriRicercaVendite`));
    const anag = anagraficaDaFiltri(filtri);
    ctx.geo = new Geografia(anag);
    if (!(await repo.anagraficaPresente())) {
      console.log("🗺️  Carico l'anagrafica di regioni, province e comuni…");
      await repo.caricaAnagrafica(anag);
    }

    // 0. completa le aste rimaste a metà in esecuzioni precedenti
    const incomplete = await repo.asteIncomplete();
    if (incomplete.length) console.log(`\n🧩 Completo ${incomplete.length} aste rimaste a metà`);
    for (const id of incomplete) await archiviaAllegati(ctx, id);

    // 1. nuove aste
    const { candidati, zoneInBackfill } = arg("--solo-ricontrollo")
      ? { candidati: new Map(), zoneInBackfill: [] as string[] }
      : await trovaNuove(ctx);
    const lista = [...candidati.values()].slice(0, LIMITE ?? Infinity);
    console.log(`\n📥 Annunci nuovi da scaricare: ${lista.length}`);
    let i = 0;
    const esiti: Record<string, number> = {};
    const nuoviFuoriZona: number[] = [];
    try {
      for (const el of lista) {
        i++;
        const esito = await sicura(el.id, { elenco: el, conStorico: true });
        esiti[esito] = (esiti[esito] ?? 0) + 1;
        if (esito === "fuori_zona") {
          nuoviFuoriZona.push(el.id);
          console.log(`   · ${el.id}: fuori zona (provincia mancante nell'elenco, verificata dal dettaglio)`);
        }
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
    // il backfill si considera finito solo se nessuna asta è fallita (altrimenti la prossima volta si riprova)
    if (!LIMITE && asteFallite.length === 0)
      for (const z of zoneAttive().filter((z) => zoneInBackfill.includes(z.chiave)))
        await repo.scriviConfig(`backfill:${z.chiave}`, { completato: new Date().toISOString(), province: provinceZona(z) });

    // 2. ricontrollo delle aste note
    const daControllare =
      LIMITE && !arg("--solo-ricontrollo")
        ? []
        : await repo.daRicontrollare(
            FINESTRA_CONTROLLO_GIORNALIERO,
            GIORNI_DOPO_VENDITA,
            GIORNI_TRA_CONTROLLI_LONTANI,
            LIMITE ?? 5000,
            arg("--forza-ricontrollo"),
          );
    console.log(`\n🔁 Aste da ricontrollare: ${daControllare.length}`);
    i = 0;
    for (const id of daControllare) {
      i++;
      await sicura(id, { conStorico: false });
      if (i % 50 === 0) console.log(`   ${i}/${daControllare.length} — variazioni: ${ctx.conta.variazioni}`);
    }
  } catch (err) {
    if (err instanceof TempoScaduto) {
      messaggio = err.message;
      console.warn(`\n⏱️  ${err.message}`);
    } else {
      stato = err instanceof ErroreFatale ? "interrotta" : "errore";
      messaggio = err instanceof Error ? err.message : String(err);
      console.error(`\n❌ ${messaggio}`);
    }
  } finally {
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
      `file ${ctx.conta.file}, richieste PVP ${statistiche.richieste}, errori ${statistiche.errori}`,
  );
  console.table(await repo.contaPerProvincia());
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
