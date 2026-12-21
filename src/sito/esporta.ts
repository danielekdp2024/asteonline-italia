/**
 * Esporta i dati del sito: dopo la raccolta notturna scrive in `sito/dati/`
 *   - indice.json        tutte le aste immobiliari future ancora in vendita (card, ricerca, occasioni, numeri):
 *                        niente sospese, rinviate, revocate o chiuse dal PVP (ASTA_IN_VENDITA)
 *   - aste/{id}.json     la scheda completa di ogni asta
 *   - foto/{id}/{n}.webp le foto, ridotte (1200 px e 480 px per le card)
 * Il sito è statico: legge questi file e non tocca mai il database (che resta privato).
 *
 *   npm run sito:esporta                 → dati + foto in sito/dati
 *   npm run sito:esporta -- --senza-foto → solo i dati
 *   npm run sito:esporta -- --pubblica   → e poi carica su Aruba (FTP_HOST, FTP_UTENTE, FTP_PASSWORD, FTP_CARTELLA)
 *   npm run sito:esporta -- --pubblica --solo-dati → carica solo dati/ (i file del sito sul server restano come sono)
 *   FOTO_PER_NOTTE=500 → foto nuove di al massimo 500 aste per giro, prima quelle con la vendita più vicina (12/12);
 *                        vuota o non valida vale 500 (per togliere il limite: senza-limite)
 *   FOTO_VERIFICA_PER_NOTTE=1500 → aste già online di cui contare le foto sul server a ogni giro (0 = nessuna)
 *   SITO_CALO_MASSIMO=20 → con --pubblica il giro si ferma se le aste esportate sono oltre il 20% in meno di quelle online
 *
 * Nell'indice e nella scheda «foto» è il numero di foto ONLINE: 0 finché le foto dell'asta non sono sul sito,
 * così la pagina non mostra immagini né link verso file che non esistono. Le foto si numerano in fila (1, 2, 3…)
 * contando solo quelle riuscite, e si dichiarano solo quelle che esistono davvero (14/12).
 *
 * Con --pubblica il giro si FERMA senza toccare il server (e avvisa con avviso-sito.md) se il manifest sul server non
 * si legge o se l'esportazione è vuota o molto più piccola del sito.
 *
 * Con --pubblica le foto già presenti sul sito non si rigenerano (elenco in dati/manifest.json sul server):
 * su GitHub, dove il disco riparte vuoto ogni notte, si scaricano da Drive solo le foto nuove.
 *
 * Foto dei portali (Daniele 21/12/2026, src/sito/pulite.ts): con FOTO_PULITE=1 le aste senza foto PVP prendono le
 * VERSIONI PULITE di astalegale o, se mancano, di Fallco (elenco su Drive scritto da `npm run pulite:carica`).
 * Spento (default) il sito resta com'è: solo foto PVP. Le aste che hanno sul server foto di altri siti dei giri fino
 * al 17/12 (Fallco col watermark) le sostituiscono con le pulite; quelle senza versioni pulite le tolgono dal server
 * solo con FOTO_TOGLI_ESTERNE=1 (finché è spento restano lì come oggi, non collegate da nessuna pagina).
 * Planimetrie: nel sito solo «plan» (quante), per la voce «Planimetria: Disponibile nella Scheda Analisi».
 */
import "dotenv/config";
import { appendFileSync, writeFileSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { connettiPostgres, E_PERIZIA } from "../db/repo.js";
import { regioneSulSito } from "../fasi/contesto.js";
import { ASTA_IN_VENDITA } from "../db/repo.js";
import { ArchivioDrive } from "../storage/archivio.js";
import { bandiera, cittaTribunale, fotoDichiarate, limiteFoto, limiteFotoValido, modalita, nomeTipologia, occupazione, parole, senzaNomi } from "./dati.js";
import { fotoLocali, preparaFoto } from "./foto.js";
import { CARTELLA_PULITE, CHIAVE_ELENCO, fonteOnline, fotoVolute, leggiElenco, type ElencoPulite, type FonteFoto } from "./pulite.js";
import { Drive } from "../storage/drive.js";
import { caloMassimo, esportazioneSospetta, GiroBloccato, limiteVerifica, Pubblicazione, TITOLO_CALO } from "./pubblica.js";

const USCITA = process.env.SITO_DATI ?? "sito/dati";
const FOTO_PER_ASTA = 8;


interface Riga {
  id_annuncio: string;
  categoria: string;
  tipologie_pvp: string[];
  comune: string | null;
  sigla_provincia: string | null;
  provincia: string | null;
  regione: string | null;
  regione_stimata: string | null;
  tribunale: string | null;
  procedura: string | null;
  anno_procedura: number | null;
  numero_lotto: string | null;
  indirizzo: string | null;
  descrizione: string | null;
  prezzo_base: string | null;
  offerta_minima: string | null;
  rialzo_minimo: string | null;
  tipo_vendita: string | null;
  modalita_vendita: string | null;
  vendita: string; // ora italiana, "YYYY-MM-DDTHH:MI"
  termine: string | null;
  data_pubblicazione: Date | null;
  ultimo_controllo: Date | null;
  link_pvp: string;
  lat: number | null;
  lon: number | null;
  // perizia letta con l'AI
  esito: string | null;
  tipologia_ai: string | null;
  camere: number | null;
  bagni: number | null;
  locali: number | null;
  vani_catastali: string | null;
  mq: number | null;
  mq_tipo: string | null;
  piano: string | null;
  ascensore: boolean | null;
  stato_occupazione: string | null;
  abusi: boolean | null;
  pertinenze: string[] | null;
  perizia_letta_il: Date | null;
  stato_manutenzione: string | null;
  anno_costruzione: number | null;
  classe_energetica: string | null;
  unita: number | null;
  valore_stima: string | null;
  riscaldamento: string | null;
  piani_edificio: number | null;
  descrizione_ai: string | null;
  perizia_esterna: boolean | null;
  ha_perizia: boolean;
  foto_esterne: boolean;
  foto: string[] | null; // drive_file_id in ordine
}

const num = (x: string | null) => (x == null ? null : Number(x));

async function main() {
  const senzaFoto = process.argv.includes("--senza-foto");
  const pub = process.argv.includes("--pubblica") ? await Pubblicazione.apri() : null;
  let fotoOnline = new Set(pub?.manifest.foto ?? []);
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  const righe = await conn.q<Riga>(
    `select a.id_annuncio, a.categoria, a.tipologie_pvp, a.comune, a.sigla_provincia, a.provincia, a.regione,
            a.tribunale, a.procedura, a.anno_procedura, a.numero_lotto, a.indirizzo, a.descrizione,
            a.prezzo_base, a.offerta_minima, a.rialzo_minimo, a.tipo_vendita, a.modalita_vendita,
            to_char(a.data_ora_vendita, 'YYYY-MM-DD"T"HH24:MI') vendita,
            to_char(a.termine_offerte, 'YYYY-MM-DD"T"HH24:MI') termine,
            a.data_pubblicazione, a.ultimo_controllo, a.link_pvp, a.lat, a.lon,
            c.esito, c.tipologia tipologia_ai, c.camere, c.bagni, c.locali, c.vani_catastali, c.mq, c.mq_tipo,
            c.piano, c.ascensore, c.stato_occupazione, c.abusi, c.pertinenze, c.creato_il perizia_letta_il,
            c.stato_manutenzione, c.anno_costruzione, c.classe_energetica, c.unita,
            c.valore_stima, c.riscaldamento, c.piani_edificio, c.descrizione descrizione_ai,
            -- regione mancante (annuncio senza provincia): la più frequente tra le aste dello stesso tribunale
            coalesce(a.regione, (select b.regione from aste b where b.tribunale = a.tribunale and b.regione is not null
                                  group by b.regione order by count(*) desc limit 1)) regione_stimata,
            -- perizie di QUALUNQUE portale (Daniele 19/12 22:30: PVP, Fallco, Aste Giudiziarie, astalegale… si usano tutte)
            (select bool_or(l.fonte <> 'pvp') from allegati l where l.id_allegato = any(c.perizie)) perizia_esterna,
            exists (select 1 from allegati l where l.id_annuncio = a.id_annuncio and l.drive_file_id is not null and l.drive_file_id <> 'non-disponibile'
                      and ((l.tipo in ('PERIZ', 'STIMA') or l.nome_file ~* '(perizi|stima)') or ${E_PERIZIA})) ha_perizia,
            -- foto pubbliche: SOLO PVP (Daniele, 19/12). Quelle di astalegale, Aste Giudiziarie e Fallco restano
            -- nell'archivio interno e non vanno mai sul sito, nei PDF, nelle mail o su Aruba.
            (select array_agg(i.drive_file_id order by i.ordine) from immagini i
              where i.id_annuncio = a.id_annuncio and i.drive_file_id is not null and i.fonte = 'pvp') foto,
            -- foto di altri siti nel database (Fallco, Aste Giudiziarie…): quelle già sul server non valgono come «online»
            exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.fonte <> 'pvp') foto_esterne
     from aste a
     -- analisi della perizia da qualunque portale (Daniele 19/12 22:30)
     left join caratteristiche c on c.id_annuncio = a.id_annuncio and c.esito = 'ok'
     where ${ASTA_IN_VENDITA} and a.dettaglio_completo
       and a.categoria not in ('beni_mobili', 'crediti_societa')
       and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     order by a.data_ora_vendita`,
  );
  const [ultima] = await conn.q<{ fine: Date }>(
    "select fine from esecuzioni where stato = 'ok' and fine is not null order by fine desc limit 1",
  );
  const oggi = new Date();

  // Aste «online» caricate prima del 14/12: si contano sul server le foto che ci sono davvero, un po' a ogni giro
  // (prima le vendite più vicine). Chi non ha nemmeno la prima foto torna tra quelle da preparare.
  if (pub) {
    const daVerificare = righe.map((r) => Number(r.id_annuncio)).filter((id) => fotoOnline.has(id) && pub.manifest.fotoN?.[id] == null);
    if (daVerificare.length) {
      const v = await pub.verificaFoto(daVerificare, limiteVerifica(process.env.FOTO_VERIFICA_PER_NOTTE));
      console.log(
        `🔎 Foto online contate sul server: ${v.verificate} aste (${v.vuote} senza foto: si preparano di nuovo), ` +
          `${daVerificare.length - v.verificate} restano per i prossimi giri`,
      );
      fotoOnline = new Set(pub.manifest.foto);
    }
  }
  const fotoContate = pub?.manifest.fotoN ?? {};

  await mkdir(join(USCITA, "aste"), { recursive: true });
  const indice = [];
  const archivio = senzaFoto ? null : new ArchivioDrive();
  const pulite = await elencoPulite();
  const fontiPreparate: Record<number, FonteFoto> = {}; // fonte delle foto preparate in questo giro
  const daTogliere: number[] = []; // aste con foto di altri siti sul server e nessuna versione pulita
  let astePulite = 0;
  let fotoNuove = 0;
  const limite = limiteFoto(process.env.FOTO_PER_NOTTE);
  if (archivio && !limiteFotoValido(process.env.FOTO_PER_NOTTE))
    console.warn(`⚠️  FOTO_PER_NOTTE vuota o non valida («${process.env.FOTO_PER_NOTTE ?? ""}»): uso ${limite}`);
  let astePreparate = 0, asteRinviate = 0;

  // Regione in caricamento (sulSito: false): schede e foto si preparano e si caricano un po' alla volta,
  // ma l'asta entra nell'indice (elenco, ricerca, occasioni) solo quando la regione viene pubblicata.
  const tutte: number[] = [];
  for (const r of righe) {
    const id = Number(r.id_annuncio);
    const tipologia = r.tipologia_ai && r.esito === "ok" ? maiuscola(r.tipologia_ai) : nomeTipologia(r.tipologie_pvp, r.categoria);
    // PVP prima di tutto; senza PVP le versioni pulite dei portali (astalegale, poi Fallco), se accese
    const voluta = fotoVolute(r.foto ?? [], pulite?.aste[String(id)]);
    const foto = voluta.foto.slice(0, FOTO_PER_ASTA);
    // un'asta conta come «online» solo se le foto sul server vengono dalla fonte giusta: quelle di altri siti dei giri
    // fino al 17/12 («esterne») non contano, così si preparano e le sostituiscono le PVP o le pulite (19/12, 21/12)
    // Con FOTO_PULITE spento (pulite = null) tutto come prima del 21/12: nessuna sostituzione sul server.
    const sulServer = fotoOnline.has(id) ? fonteOnline(pub?.manifest.fotoFonte, id, r.foto_esterne) : null;
    const online = pulite ? sulServer != null && sulServer === voluta.fonte : fotoOnline.has(id) && !r.foto_esterne;
    if (pulite && sulServer === "esterne" && !voluta.fonte) daTogliere.push(id);
    // le righe arrivano in ordine di data di vendita: il limite lascia per le notti dopo le aste più lontane
    const dirFoto = join(USCITA, "foto", String(id));
    let preparate: number | null = null; // foto pronte in locale per il caricamento
    if (archivio && foto.length && !online) {
      if (astePreparate < limite) {
        astePreparate++;
        // foto da sostituire (fonte cambiata): niente avanzi di una preparazione precedente nella cartella
        if (pulite && sulServer != null) await rm(dirFoto, { recursive: true, force: true });
        const f = await preparaFoto((x) => archivio.leggi(x), dirFoto, foto, (t) => console.warn(`   ⚠️  asta ${id}, ${t}`));
        fotoNuove += f.nuove;
        preparate = f.totale;
        if (pulite && f.totale && voluta.fonte) fontiPreparate[id] = voluta.fonte;
        if (f.totale && voluta.fonte !== "pvp") astePulite++;
      } else asteRinviate++;
    }
    if (preparate == null && !online) preparate = fotoLocali(dirFoto);
    const nFoto = fotoDichiarate(foto.length, { online, manifestNoto: !!pub, contate: online ? (fotoContate[id] ?? null) : null, preparate });
    const occ = occupazione(r.stato_occupazione);
    const rge = r.procedura ? `${r.procedura}${r.anno_procedura ? "/" + r.anno_procedura : ""}` : null;
    const comune = r.comune ?? null;

    const breve = {
      id,
      tip: tipologia,
      cat: r.categoria,
      com: comune,
      pr: r.sigla_provincia,
      prov: r.provincia,
      reg: r.regione,
      trib: cittaTribunale(r.tribunale),
      ind: r.indirizzo,
      term: r.termine,
      rge,
      lotto: r.numero_lotto,
      off: num(r.offerta_minima),
      base: num(r.prezzo_base),
      data: r.vendita,
      foto: nFoto,
      // planimetrie: solo QUANTE (voce «Planimetria: Disponibile nella Scheda Analisi»), mai file né link
      plan: pulite?.aste[String(id)]?.planimetrie ? 1 : 0,
      occ,
      ab: r.esito === "ok" ? r.abusi : null,
      mq: r.mq,
      cam: r.camere,
      bagni: r.bagni,
      kw: parole(r.descrizione, (r.pertinenze ?? []).join(" ")),
      stima: num(r.valore_stima),
      fl: bandiera({ dataVendita: new Date(r.vendita), pubblicata: r.data_pubblicazione, oggi }),
      pub: r.data_pubblicazione ? isoData(r.data_pubblicazione) : null,
    };
    tutte.push(id);
    if (regioneSulSito(r.regione_stimata)) indice.push(breve);

    const scheda = {
      ...breve,
      descr: senzaNomi(r.descrizione?.trim()), // nomi e recapiti di periti, delegati, custodi: via (10/12)
      rialzo: num(r.rialzo_minimo),
      mod: modalita(r.modalita_vendita),
      tipoVendita: r.tipo_vendita,
      termine: r.termine,
      vani: r.vani_catastali != null ? Number(r.vani_catastali) : null,
      loc: r.locali,
      mqTipo: r.mq_tipo,
      piano: r.piano,
      asc: r.ascensore,
      pert: r.pertinenze ?? [],
      stato: r.stato_manutenzione,
      anno: r.anno_costruzione,
      ape: r.classe_energetica,
      unita: r.unita,
      risc: r.riscaldamento,
      pianiEd: r.piani_edificio,
      descrAi: senzaNomi(r.descrizione_ai),
      perizia: r.esito === "ok" ? (r.perizia_letta_il ? isoData(r.perizia_letta_il) : null) : null,
      // perizia presa da un sito di pubblicità: come prima del 19/12, così la frase della scheda resta vera; le citazioni
      // di provenienza si tolgono con la PR dedicata (Daniele 19/12 22:30, punto 2)
      perEst: r.esito === "ok" && !!r.perizia_esterna,
      noPer: !r.ha_perizia, // nessuna perizia pubblicata (né sul PVP né sui siti che usiamo)
      pvp: r.link_pvp,
      geo: r.lat != null && r.lon != null ? [r.lat, r.lon] : null,
      agg: r.ultimo_controllo ? r.ultimo_controllo.toISOString() : null,
    };
    await writeFile(join(USCITA, "aste", `${id}.json`), JSON.stringify(scheda));
  }

  // schede delle aste uscite dall'orizzonte: si tolgono
  const vive = new Set(tutte.map((id) => `${id}.json`));
  for (const f of await readdir(join(USCITA, "aste"))) if (!vive.has(f)) await rm(join(USCITA, "aste", f));

  const unGiorno = 86_400_000;
  const numeri = {
    attive: indice.length,
    nuoveOggi: indice.filter((a) => a.pub && oggi.getTime() - new Date(a.pub).getTime() <= 2 * unGiorno).length,
    settimana: indice.filter((a) => new Date(a.data).getTime() - oggi.getTime() <= 7 * unGiorno).length,
  };
  await writeFile(
    join(USCITA, "indice.json"),
    JSON.stringify({ aggiornato: (ultima?.fine ?? oggi).toISOString(), numeri, aste: indice }),
  );
  console.log(
    `🌐 Sito: ${indice.length} aste nell'elenco (${tutte.length - indice.length} in preparazione, regione non ancora pubblicata) ` +
      `in ${USCITA}${archivio ? `, foto nuove ${fotoNuove} (aste ${astePreparate}${asteRinviate ? `, ${asteRinviate} rinviate al prossimo giro per il limite di ${limite}` : ""})` : ""}`,
  );
  if (pulite) console.log(`🧽 Versioni pulite dei portali: foto preparate per ${astePulite} aste; ${daTogliere.length} aste hanno sul server foto di altri siti senza versione pulita`);
  await conn.chiudi();
  if (pub) {
    // Esportazione vuota o molto più piccola del sito: non si pubblica (cancellerebbe schede e foto dal server).
    const prima = Object.keys(pub.manifest.file).filter((k) => k.startsWith("dati/aste/")).length;
    const limiteCalo = caloMassimo(process.env.SITO_CALO_MASSIMO);
    const motivo = indice.length === 0 ? "L'indice è vuoto: nessuna asta da pubblicare." : esportazioneSospetta(prima, tutte.length, limiteCalo);
    if (motivo)
      throw new GiroBloccato(
        TITOLO_CALO,
        `${motivo}\n\nIl giro si è fermato prima di caricare o cancellare qualcosa: il sito è rimasto com'è.\n` +
          "Di solito vuol dire che la raccolta o il database hanno un problema: controlla l'ultima raccolta.\n" +
          "Se invece il calo è vero, imposta per un giro la variabile del repository SITO_CALO_MASSIMO a 100, " +
          "lancia «Aggiorna sito (solo dati)» e poi toglila.",
      );
    await pub.carica(USCITA, tutte, process.argv.includes("--solo-dati"), {
      fonti: fontiPreparate,
      togli: process.env.FOTO_TOGLI_ESTERNE === "1" ? daTogliere : [],
    });
  }
}

/** Elenco delle versioni pulite da Drive, solo con FOTO_PULITE=1. Se non si legge: nessuna foto dei portali stanotte. */
async function elencoPulite(): Promise<ElencoPulite | null> {
  if (process.env.FOTO_PULITE !== "1") return null;
  try {
    const drive = new Drive(CARTELLA_PULITE);
    const id = await drive.trovaConChiave(CHIAVE_ELENCO);
    if (!id) throw new Error("elenco non trovato su Drive");
    const e = leggiElenco((await drive.scarica(id)).toString("utf8"));
    console.log(`🧽 Versioni pulite dei portali: elenco del ${e.generato}, ${Object.keys(e.aste).length} aste`);
    return e;
  } catch (err) {
    console.warn(`⚠️  Versioni pulite dei portali non lette (${err instanceof Error ? err.message : err}): stanotte solo foto PVP`);
    return null;
  }
}

const maiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isoData = (d: Date) => d.toISOString().slice(0, 10);

main().catch((err) => {
  if (err instanceof GiroBloccato) {
    // sito non toccato. avviso-sito.md (prima riga = titolo) diventa una segnalazione via email: vedi raccolta.yml
    const quando = new Date().toLocaleString("it-IT", { timeZone: "Europe/Rome" });
    console.error(`⛔ ${err.titolo}\n${err.message}`);
    try {
      writeFileSync("avviso-sito.md", `${err.titolo}\n\nGiro del ${quando}.\n\n${err.message}\n`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `⛔ **${err.titolo}**\n\n${err.message}\n`);
    } catch {
      // l'avviso su file è un di più: il giro esce comunque con errore
    }
  } else console.error(err);
  process.exit(1);
});
