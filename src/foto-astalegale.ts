/**
 * Foto mancanti sul PVP dalle schede di www.astalegale.net, con la sessione PRO (Daniele, 17/12/2026: il contratto
 * PRO copre acquisizione e pubblicazione delle foto). Gira SOLO sul Mac mini: usa il Chrome dedicato del servizio
 * (porta 9333) dove Daniele ha già fatto l'accesso PRO. Nessun accesso anonimo, nessuna credenziale nel programma.
 *
 *   npm run foto:astalegale -- --prova --ids <file.json>   → sola lettura: apre le schede e CONTA, non legge i file
 *   npm run foto:astalegale -- --disco --limite 5           → salva SOLO sul disco del Mac (.cache/archivio-astalegale):
 *                                                              niente Drive, niente database (salvo turno e contatore)
 *   npm run foto:astalegale -- --limite 20                   → salvataggio vero: Drive + database
 *
 * Cosa si salva (Daniele, 19/12):
 * - foto: solo la galleria (documents.astalegale.net/images/…), nell'ordine della galleria, le prime 8, intere;
 *   in `immagini` con fonte 'astalegale', tipo 'foto';
 * - planimetrie: le immagini della sezione «Planimetria» e gli allegati col nome «planimetria»; il tipo si scopre dai
 *   primi byte del file: immagine → `immagini` tipo 'planimetria' (mai nella galleria); PDF → `allegati` tipo
 *   'PLANIM' (per ora non sul sito);
 * - nient'altro: perizia, avvisi, ordinanze, catastali, «Altro» non si leggono.
 * Ogni file si legge DA DENTRO la scheda aperta (SchedaChrome.carica): nessuna pagina a sé, nessuno scaricamento.
 * A fine giro si controlla che in ~/Downloads non sia comparso nulla.
 *
 * Regole:
 * - aste: senza foto PVP, con la scheda www.astalegale.net in siti[] del PVP, vendita oltre 48 ore; prima il Lazio,
 *   poi le altre, dalla vendita più vicina; ricontrollo dopo 14 giorni di quelle senza galleria;
 * - una richiesta alla volta in tutto il sistema (turno comune nel database, anche il servizio), almeno 6 s tra due
 *   richieste (anche tra un file e l'altro), nessun ritentativo;
 * - prima di ogni asta: portale_lavoro (migrazione 0027) — interruttore acceso, dentro la fascia oraria (vuota = H24),
 *   sotto il tetto del giorno (8.000 richieste), nessuna richiesta di clienti in coda (i clienti hanno la precedenza);
 * - al primo blocco, captcha, avviso di uso eccessivo o sessione PRO scollegata: stop e interruttore SPENTO con motivo
 *   «automatico: …» (il controllo del servizio lo vede e avvisa Daniele); lo riaccende solo Daniele;
 * - un solo giro alla volta (lucchetto in .cache/foto-astalegale.lock).
 *
 * Codici di uscita: 0 finito o fermo per regola (fascia, tetto, clienti, tempo), 2 blocco, 3 sessione PRO assente o
 * Chrome spento, 4 un altro giro è già in corso, 1 altri errori.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { connettiPostgres, Repo } from "./db/repo.js";
import { ArchivioDrive, ArchivioLocale, type Archivio } from "./storage/archivio.js";
import {
  classificaPagina, dividiSchedaAL, eImmagineAl, ESTRAI_CANDIDATI, ESTRAI_SCHEDA_AL, esitoFile, eUrlAstalegale, ePiccolaAl, FOTO_PER_ASTA_AL, idFileAl, LARGHEZZA_MIN_AL,
  ordineFotoAl, ordinePlanimetriaAl, PORTALE_AL, SITO_AL, type SchedaAL,
} from "./fonti/astalegale.js";
import { SchedaChrome } from "./fonti/chrome.js";
import { conTurno, PortaleSpento } from "./fonti/turno.js";

const valore = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const PROVA = process.argv.includes("--prova");
const DISCO = process.argv.includes("--disco");
const LIMITE = Number(valore("--limite") ?? process.env.FOTO_AL_MAX ?? 50);
const MINUTI = Number(valore("--minuti") ?? process.env.FOTO_AL_MINUTI ?? 120);
const FILE_IDS = valore("--ids");
const USCITA = valore("--uscita");
const PAUSA_S = 6;
const MB_MAX = 15;
const CARTELLA_DISCO = valore("--cartella") ?? ".cache/archivio-astalegale";
const LUCCHETTO = ".cache/foto-astalegale.lock";

class Bloccato extends Error {}
class SenzaSessione extends Error {}

type FileSalvato = { u: string; tipo: "foto" | "planimetria-immagine" | "planimetria-pdf"; file: string; kb: number; larghezza?: number; altezza?: number; piccola?: boolean; da?: string };
type Riga = {
  id: number; url: string; regione?: string | null; esito: string; foto: number; planimetrie?: number; esempi?: string[];
  esempiPlanimetrie?: { u: string; da: string; tipo: string }[];
  indiziPl?: string[];
  piccole?: number; dichiarate?: number | null; inPagina?: number; fonteElenco?: string; ignorati?: string[]; senzaSezione?: { u: string; sezione: string }[]; api?: string[];
  salvati?: FileSalvato[]; saltati?: { u: string; motivo: string }[];
};
const DETTAGLIO = process.argv.includes("--dettaglio");

function leggiIds(file: string): number[] {
  const j = JSON.parse(readFileSync(file, "utf8"));
  const arr: unknown[] = Array.isArray(j) ? j : j.aste ?? [];
  return arr.map((x: any) => Number(typeof x === "object" ? x.id ?? x.id_annuncio : x)).filter((n) => Number.isFinite(n) && n > 0);
}

/** Un solo giro alla volta: lucchetto con il numero del processo (se il processo non c'è più, il lucchetto non vale). */
function prendiLucchetto(): boolean {
  mkdirSync(".cache", { recursive: true });
  if (existsSync(LUCCHETTO)) {
    const pid = Number(readFileSync(LUCCHETTO, "utf8"));
    try {
      if (pid) {
        process.kill(pid, 0);
        return false;
      }
    } catch {}
  }
  writeFileSync(LUCCHETTO, String(process.pid));
  return true;
}
function lasciaLucchetto() {
  try {
    if (Number(readFileSync(LUCCHETTO, "utf8")) === process.pid) unlinkSync(LUCCHETTO);
  } catch {}
}

const DOWNLOADS = join(homedir(), "Downloads");
const elencoDownloads = () => {
  try {
    return new Set(readdirSync(DOWNLOADS));
  } catch {
    return new Set<string>();
  }
};

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Manca DATABASE_URL (vedi README).");
  if (PROVA && DISCO) throw new Error("--prova e --disco insieme non hanno senso: scegline uno.");
  if (!prendiLucchetto()) {
    console.log("⏸️  Un altro giro foto:astalegale è già in corso: esco.");
    return 4;
  }
  const conn = await connettiPostgres(url);
  const repo = new Repo(conn.q);
  let scheda: SchedaChrome | null = null;
  const righe: Riga[] = [];
  const downloadsPrima = elencoDownloads();
  const modo = PROVA ? "prova, sola lettura" : DISCO ? `solo disco del Mac, ${CARTELLA_DISCO}` : "salvataggio vero: Drive + database";
  try {
    const lav = await repo.portaleLavoro(PORTALE_AL);
    if (!lav.puo) {
      console.log(`⏸️  astalegale.net: ${lav.motivo} (richieste oggi ${lav.richieste_oggi}${lav.tetto != null ? ` su ${lav.tetto}` : ""}). Niente da fare ora.`);
      return 0;
    }
    if (!(await SchedaChrome.attivo())) {
      console.log("⛔ Il Chrome dedicato del servizio (porta 9333) non risponde: niente da fare.");
      return 3;
    }
    const ids = FILE_IDS ? leggiIds(FILE_IDS) : undefined;
    // con --ids senza --limite si leggono tutte le aste dell'elenco; --limite vale sempre se c'è
    const aste = await repo.asteSenzaFotoAstalegale(ids && valore("--limite") === undefined ? ids.length : LIMITE, ids);
    console.log(`📷 astalegale.net (${modo}): ${aste.length} aste senza foto PVP da controllare`);
    const archivio: Archivio | null = PROVA ? null : DISCO ? new ArchivioLocale(CARTELLA_DISCO) : new ArchivioDrive();
    if (archivio) await archivio.verifica();
    scheda = await SchedaChrome.apri();
    const s = scheda;
    const apri = (u: string) => conTurno(conn.transazione, PORTALE_AL, PAUSA_S, () => s.vai(u));
    const leggiFile = (u: string) => conTurno(conn.transazione, PORTALE_AL, PAUSA_S, () => s.carica(u, MB_MAX));

    const fine = Date.now() + MINUTI * 60_000;
    const conta = { conFoto: 0, foto: 0, piccole: 0, senzaFoto: 0, nonTrovate: 0, errori: 0, planimetrie: 0, conPlanimetrie: 0, richieste: 0, saltati: 0 };
    const tipiPl = { immagine: 0, pdf: 0, sconosciuto: 0, altro: 0 };
    const larghezze: number[] = [];
    let erroriDiFila = 0;
    let codice = 0;
    let fermo = "";
    let i = 0;
    for (const a of aste) {
      if (Date.now() > fine) {
        fermo = `tempo finito (${MINUTI} min)`;
        break;
      }
      if (i > 0) {
        // fascia, tetto del giorno, clienti in coda, interruttore: si guarda prima di ogni asta
        const l = await repo.portaleLavoro(PORTALE_AL);
        if (!l.puo) {
          fermo = `${l.motivo} (richieste oggi ${l.richieste_oggi}${l.tetto != null ? ` su ${l.tetto}` : ""})`;
          break;
        }
      }
      if (!eUrlAstalegale(a.url)) continue;
      i++;
      let foto = 0;
      const salvati: FileSalvato[] = [];
      const saltati: { u: string; motivo: string }[] = [];
      try {
        conta.richieste++;
        const nav = await apri(a.url);
        const p = await s.valuta<{ url: string; titolo: string; testo: string; password: boolean }>(ESTRAI_CANDIDATI);
        const esito = classificaPagina({ status: nav.status, url: p.url, titolo: p.titolo, testo: p.testo, password: p.password });
        if (esito.tipo === "blocco") throw new Bloccato(`${esito.motivo} su ${a.url}`);
        if (esito.tipo === "senza_sessione") throw new SenzaSessione(a.url);
        if (esito.tipo === "non_trovata") {
          conta.nonTrovate++;
          righe.push({ id: a.id, url: a.url, regione: a.regione, esito: "non_trovata", foto: 0 });
          if (!PROVA && !DISCO) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AL, url: a.url, esito: "niente", perizie: 0, foto: 0 });
          erroriDiFila = 0;
          continue;
        }
        // foto = solo galleria (/images/), tutte trovate; planimetrie = sezione «Planimetria» e allegati col nome;
        // gli altri allegati si ignorano (19/12)
        const sch = await s.valuta<SchedaAL>(ESTRAI_SCHEDA_AL);
        const dv = dividiSchedaAL(sch);
        if (dv.planimetrie.length) conta.conPlanimetrie++;
        conta.planimetrie += dv.planimetrie.length;
        if (PROVA) {
          foto = dv.foto.length;
          for (const x of dv.planimetrie) tipiPl[x.tipo]++;
          righe.push({ id: a.id, url: a.url, regione: a.regione, esito: foto ? "con_foto" : "senza_foto", foto, dichiarate: sch.galleria.dichiarate, inPagina: sch.galleria.inPagina,
            fonteElenco: sch.galleria.fonte, planimetrie: dv.planimetrie.length, esempi: dv.foto.slice(0, 2), esempiPlanimetrie: dv.planimetrie.slice(0, 2),
            ignorati: dv.ignorati.map((x) => x.nome), indiziPl: dv.planimetrie.length ? sch.allegati.filter((x) => dv.planimetrie.some((y) => y.u === x.u)).map((x) => x.indizi ?? "") : undefined, senzaSezione: dv.senzaSezione, api: DETTAGLIO ? sch.api : undefined });
          console.log(`   asta ${a.id}: galleria ${sch.galleria.dichiarate ?? "?"} dichiarate, ${foto} trovate (${sch.galleria.inPagina} in pagina${sch.galleria.fonte ? ", " + sch.galleria.fonte : ""}), ` +
            `planimetrie ${dv.planimetrie.length}, altri allegati ignorati ${dv.ignorati.length}${dv.senzaSezione.length ? `, ${dv.senzaSezione.length} immagini /file/ senza sezione` : ""}`);
        } else {
          const provincia = a.sigla_provincia ?? "ND";
          // un file letto dalla scheda: blocco o sessione caduta fermano tutto; un file tolto o strano si salta
          const leggi = async (u: string) => {
            conta.richieste++;
            const f = await leggiFile(u);
            const e = esitoFile(f.status, f.corpo);
            if (e.tipo === "blocco") throw new Bloccato(`${e.motivo}: ${u}`);
            if (e.tipo === "senza_sessione") throw new SenzaSessione(u);
            if (e.tipo === "salta") {
              saltati.push({ u, motivo: e.motivo });
              conta.saltati++;
              return null;
            }
            return { corpo: f.corpo, file: e.file };
          };
          // 1) foto: le prime 8 della galleria
          let n = 0;
          let piccole = 0;
          let grandi = 0;
          for (const u of dv.foto.slice(0, FOTO_PER_ASTA_AL)) {
            const f = await leggi(u);
            if (!f) continue;
            if (!eImmagineAl(f.file)) {
              saltati.push({ u, motivo: `in galleria ma è ${f.file}` });
              conta.saltati++;
              continue;
            }
            const m: { width?: number; height?: number } = await sharp(f.corpo).metadata().catch(() => ({}));
            // u è già la versione grande (originale, senza parametri di misura): se è sotto gli 800 px non ce n'è una migliore
            const piccola = ePiccolaAl(m.width);
            n++;
            const ordine = ordineFotoAl(n);
            const nome = `foto-${n}${piccola ? "-piccola" : ""}.${f.file}`;
            const salvato = await archivio!.carica({ idAllegato: idFileAl(a.id, ordine), idAnnuncio: a.id, provincia, tipo: "FOTO", nome, contenuto: f.corpo });
            if (!DISCO) await repo.salvaImmagineEsterna(a.id, ordine, u, salvato.id, salvato.link, SITO_AL, "foto", piccola);
            if (m.width) larghezze.push(m.width);
            salvati.push({ u, tipo: "foto", file: salvato.link, kb: Math.round(f.corpo.length / 1024), larghezza: m.width, altezza: m.height, piccola });
            foto++;
            if (piccola) {
              piccole++;
              conta.piccole++;
            } else grandi++;
          }
          // 2) planimetrie: il tipo dal file (immagine → immagini tipo 'planimetria'; PDF → allegati tipo 'PLANIM')
          let k = 0;
          for (const pl of dv.planimetrie) {
            const f = await leggi(pl.u);
            if (!f) continue;
            k++;
            const ordine = ordinePlanimetriaAl(k);
            const idFile = idFileAl(a.id, ordine);
            if (f.file === "pdf") {
              const nome = `planimetria-${k}.pdf`;
              const salvato = await archivio!.carica({ idAllegato: idFile, idAnnuncio: a.id, provincia, tipo: "PLANIM", nome, contenuto: f.corpo });
              if (!DISCO) {
                await repo.salvaAllegatoEsterno({
                  id_allegato: idFile, id_annuncio: a.id, tipo: "PLANIM", nome_file: nome, url: pl.u, fonte: SITO_AL, drive_file_id: salvato.id,
                  drive_link: salvato.link, sha256: createHash("sha256").update(f.corpo).digest("hex"), dimensione: f.corpo.length,
                });
              }
              tipiPl.pdf++;
              salvati.push({ u: pl.u, tipo: "planimetria-pdf", file: salvato.link, kb: Math.round(f.corpo.length / 1024), da: pl.da });
            } else if (eImmagineAl(f.file)) {
              const nome = `planimetria-${k}.${f.file}`;
              const salvato = await archivio!.carica({ idAllegato: idFile, idAnnuncio: a.id, provincia, tipo: "PLANIM", nome, contenuto: f.corpo });
              if (!DISCO) await repo.salvaImmagineEsterna(a.id, ordine, pl.u, salvato.id, salvato.link, SITO_AL, "planimetria");
              tipiPl.immagine++;
              salvati.push({ u: pl.u, tipo: "planimetria-immagine", file: salvato.link, kb: Math.round(f.corpo.length / 1024), da: pl.da });
            } else {
              tipiPl.altro++;
              saltati.push({ u: pl.u, motivo: `planimetria di tipo ${f.file}` });
            }
          }
          righe.push({ id: a.id, url: a.url, regione: a.regione, esito: grandi ? "con_foto" : foto ? "solo_foto_piccole" : "senza_foto", foto, piccole, planimetrie: dv.planimetrie.length,
            dichiarate: sch.galleria.dichiarate, salvati, saltati, ignorati: dv.ignorati.map((x) => x.nome) });
          console.log(`   asta ${a.id}${a.regione ? ` (${a.regione})` : ""}: ${foto} foto salvate su ${dv.foto.length} in galleria${piccole ? ` (${piccole} piccole, fuori dalla galleria del sito)` : ""}, ` +
            `planimetrie ${salvati.filter((x) => x.tipo !== "foto").length} su ${dv.planimetrie.length}, saltati ${saltati.length}, altri allegati ignorati ${dv.ignorati.length}`);
          // solo foto piccole: come «senza foto», si ricontrolla dopo 14 giorni (magari ne mettono di più grandi)
          if (!DISCO) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AL, url: a.url, esito: grandi ? "trovata" : "niente", perizie: 0, foto });
        }
        if (foto) conta.conFoto++;
        else conta.senzaFoto++;
        conta.foto += foto;
        erroriDiFila = 0;
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        if (err instanceof PortaleSpento) {
          fermo = "interruttore spento durante il giro";
          break;
        }
        if (err instanceof Bloccato) {
          console.warn(`⛔ astalegale.net: ${m}. Mi fermo e spengo l'interruttore finché Daniele non lo riaccende.`);
          await repo.spegniPortale(PORTALE_AL, `automatico: blocco (foto:astalegale) — ${m}`).catch((e) => console.warn(`   ⚠️  interruttore non spento: ${e}`));
          righe.push({ id: a.id, url: a.url, esito: "blocco", foto, salvati, saltati });
          codice = 2;
          fermo = "BLOCCO";
          break;
        }
        if (err instanceof SenzaSessione) {
          console.warn("⛔ La sessione PRO di astalegale non è aperta nel Chrome dedicato: mi fermo e spengo l'interruttore. L'accesso lo fa Daniele.");
          await repo.spegniPortale(PORTALE_AL, `automatico: sessione PRO scollegata (foto:astalegale) — ${m}`).catch((e) => console.warn(`   ⚠️  interruttore non spento: ${e}`));
          righe.push({ id: a.id, url: a.url, esito: "senza_sessione", foto, salvati, saltati });
          codice = 3;
          fermo = "SESSIONE PRO ASSENTE";
          break;
        }
        conta.errori++;
        righe.push({ id: a.id, url: a.url, esito: "errore", foto, salvati, saltati });
        console.warn(`   ⚠️  asta ${a.id}: ${m}`);
        if (!PROVA && !DISCO) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AL, url: a.url, esito: foto ? "trovata" : "errore", perizie: 0, foto }).catch(() => {});
        if (++erroriDiFila >= 3) {
          fermo = "3 errori di fila";
          break;
        }
      }
      if (i % 25 === 0) console.log(`   ${i}/${aste.length} — con foto ${conta.conFoto}, foto ${conta.foto}, richieste ${conta.richieste}`);
    }
    const nuoviDownload = [...elencoDownloads()].filter((x) => !downloadsPrima.has(x));
    larghezze.sort((x, y) => x - y);
    console.log(
      `✅ astalegale.net (${modo}): ${i} aste viste, ${conta.conFoto} con foto (${conta.foto} foto${PROVA ? " contate" : " salvate"}), ` +
        `${conta.senzaFoto} senza foto, planimetrie ${conta.planimetrie} (in ${conta.conPlanimetrie} aste), ${conta.nonTrovate} schede non trovate, ` +
        `${conta.errori} errori, ${conta.richieste} richieste${conta.piccole ? `; foto piccole (sotto ${LARGHEZZA_MIN_AL} px, fuori dalla galleria) ${conta.piccole}` : ""}${fermo ? ` — fermo: ${fermo}` : ""}`,
    );
    console.log(PROVA
      ? `   planimetrie per tipo (dalla pagina): immagini ${tipiPl.immagine}, PDF ${tipiPl.pdf}, non determinabile ${tipiPl.sconosciuto}`
      : `   planimetrie per tipo (dal file): immagini ${tipiPl.immagine}, PDF ${tipiPl.pdf}, altro ${tipiPl.altro}; file saltati ${conta.saltati}` +
        (larghezze.length ? `; larghezza foto min ${larghezze[0]} px, mediana ${larghezze[Math.floor(larghezze.length / 2)]} px, max ${larghezze[larghezze.length - 1]} px` : ""));
    console.log(nuoviDownload.length ? `   ⚠️  Nuovi file in Download durante il giro: ${nuoviDownload.join(", ")}` : "   Download: nessun file nuovo.");
    return codice;
  } finally {
    if (USCITA) writeFileSync(USCITA, JSON.stringify(righe, null, 1));
    await scheda?.chiudi();
    await conn.chiudi();
    lasciaLucchetto();
  }
}

main().then(
  (codice) => process.exit(codice),
  (e) => {
    console.error(`❌ ${e instanceof Error ? e.message : String(e)}`);
    lasciaLucchetto();
    process.exit(1);
  },
);
