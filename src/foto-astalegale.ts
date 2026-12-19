/**
 * Foto mancanti sul PVP dalle schede di www.astalegale.net, con la sessione PRO (Daniele, 17/12/2026: il contratto
 * PRO copre acquisizione e pubblicazione delle foto). Gira SOLO sul Mac mini: usa il Chrome dedicato del servizio
 * (porta 9333) dove Daniele ha già fatto l'accesso PRO. Nessun accesso anonimo, nessuna credenziale nel programma.
 *
 *   npm run foto:astalegale -- --prova --ids <file.json>   → sola lettura: apre le schede e CONTA le foto, non scarica e non salva
 *   npm run foto:astalegale -- --prova --limite 5           → sola lettura sulle prime 5 aste
 *   npm run foto:astalegale -- --limite 20                   → scarica e salva (su Drive e in `immagini`, fonte 'astalegale')
 *
 * Regole:
 * - parte solo dalle aste senza foto del PVP con la scheda www.astalegale.net in siti[] del PVP;
 * - interruttore unico: portali_esterni 'astalegale.net' (parte SPENTO; npm run portale -- stato|accendi|spegni astalegale.net);
 * - una richiesta alla volta in tutto il sistema (turno comune nel database), almeno 6 secondi tra due richieste
 *   (anche tra una foto e l'altra), nessun ritentativo;
 * - al primo blocco, captcha o avviso di uso eccessivo ci si ferma e l'interruttore si SPEGNE;
 * - se la sessione PRO non c'è (pagina di accesso) ci si ferma: l'accesso lo fa Daniele, mai il programma;
 * - al massimo 8 foto per asta; niente planimetrie né PDF.
 *
 * Codici di uscita: 0 finito, 2 blocco (interruttore spento), 3 sessione PRO assente o Chrome spento, 1 altri errori.
 */
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { connettiPostgres, Repo } from "./db/repo.js";
import { ArchivioDrive, type Archivio } from "./storage/archivio.js";
import { idEsterno } from "./fasi/fonti.js";
import { eImmagineVera } from "./fonti/astegiudiziarie.js";
import {
  classificaPagina, ESTRAI_CANDIDATI, eUrlAstalegale, immaginiDaCandidati, ordineFotoAl, type Planimetria, PORTALE_AL, SITO_AL, type Candidato,
} from "./fonti/astalegale.js";
import { SchedaChrome } from "./fonti/chrome.js";
import { conTurno, PortaleSpento } from "./fonti/turno.js";

const valore = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const PROVA = process.argv.includes("--prova");
const LIMITE = Number(valore("--limite") ?? process.env.FOTO_AL_MAX ?? 50);
const MINUTI = Number(valore("--minuti") ?? process.env.FOTO_AL_MINUTI ?? 120);
const FILE_IDS = valore("--ids");
const USCITA = valore("--uscita");
const PAUSA_S = 6;
const FOTO_MAX = 8;
const MB_MAX = 15;

class Bloccato extends Error {}
class SenzaSessione extends Error {}

type Riga = {
  id: number; url: string; esito: string; foto: number; planimetrie?: number; esempi?: string[];
  esempiPlanimetrie?: Planimetria[];
  /** con --dettaglio: tutte le immagini di documents.astalegale.net con il loro testo, per il controllo a mano */
  immagini?: { u: string; testo: string }[];
};
const DETTAGLIO = process.argv.includes("--dettaglio");

function leggiIds(file: string): number[] {
  const j = JSON.parse(readFileSync(file, "utf8"));
  const arr: unknown[] = Array.isArray(j) ? j : j.aste ?? [];
  return arr.map((x: any) => Number(typeof x === "object" ? x.id ?? x.id_annuncio : x)).filter((n) => Number.isFinite(n) && n > 0);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Manca DATABASE_URL (vedi README).");
  const conn = await connettiPostgres(url);
  const repo = new Repo(conn.q);
  let scheda: SchedaChrome | null = null;
  const righe: Riga[] = [];
  try {
    if (!PROVA) {
      // BLOCCO (18/12): il salvataggio vero apre ogni foto come pagina a sé, e così Chrome la scarica in Download.
      // Va rifatto come la prova (foto caricate dentro la scheda, nessuno scaricamento) e le planimetrie vanno salvate
      // con un tipo loro (immagini.tipo = 'planimetria'), mai nella galleria. Finché non è fatto, solo --prova.
      console.log("⛔ Il salvataggio delle foto astalegale non è ancora corretto (vedi PR #106): per ora solo --prova.");
      return 1;
    }
    const stato = await repo.portale(PORTALE_AL);
    if (!stato.acceso) {
      console.log(`⛔ astalegale.net è spento (${stato.motivo ?? ""}): lo accende solo Daniele (npm run portale -- accendi astalegale.net).`);
      return 0;
    }
    if (!(await SchedaChrome.attivo())) {
      console.log("⛔ Il Chrome dedicato del servizio (porta 9333) non risponde: niente da fare.");
      return 3;
    }
    const ids = FILE_IDS ? leggiIds(FILE_IDS) : undefined;
    // con --ids senza --limite si leggono tutte le aste dell'elenco; --limite vale sempre se c'è
    const aste = await repo.asteSenzaFotoAstalegale(ids && valore("--limite") === undefined ? ids.length : LIMITE, ids);
    console.log(`📷 astalegale.net: ${aste.length} aste senza foto PVP da controllare${PROVA ? " (prova: sola lettura, nessuno scaricamento né salvataggio)" : ""}`);
    const archivio: Archivio | null = PROVA ? null : new ArchivioDrive();
    if (archivio) await archivio.verifica();
    scheda = await SchedaChrome.apri();
    const s = scheda;
    const apri = (u: string) => conTurno(conn.transazione, PORTALE_AL, PAUSA_S, () => s.vai(u));

    const fine = Date.now() + MINUTI * 60_000;
    const conta = { conFoto: 0, foto: 0, senzaFoto: 0, nonTrovate: 0, errori: 0, planimetrie: 0, conPlanimetrie: 0 };
    let erroriDiFila = 0;
    let verificaGrande: { url: string; status: number | null; w: number; h: number; tipo: string } | null = null;
    let codice = 0;
    let i = 0;
    for (const a of aste) {
      if (Date.now() > fine) {
        console.log(`⏳ Tempo finito (${MINUTI} min): riprendo al prossimo giro.`);
        break;
      }
      if (!eUrlAstalegale(a.url)) continue;
      i++;
      let foto = 0;
      try {
        const nav = await apri(a.url);
        const p = await s.valuta<{ url: string; titolo: string; testo: string; password: boolean; candidati: Candidato[] }>(ESTRAI_CANDIDATI);
        const esito = classificaPagina({ status: nav.status, url: p.url, titolo: p.titolo, testo: p.testo, password: p.password });
        if (esito.tipo === "blocco") throw new Bloccato(`${esito.motivo} su ${a.url}`);
        if (esito.tipo === "senza_sessione") throw new SenzaSessione(a.url);
        if (esito.tipo === "non_trovata") {
          conta.nonTrovate++;
          righe.push({ id: a.id, url: a.url, esito: "non_trovata", foto: 0 });
          if (!PROVA) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AL, url: a.url, esito: "niente", perizie: 0, foto: 0 });
          erroriDiFila = 0;
          continue;
        }
        // planimetrie a parte (Daniele, 18/12): contate in una colonna loro, mai fra le foto né nella galleria;
        // riconosciute dal testo della pagina (19/12)
        const { foto: tutte, planimetrie } = immaginiDaCandidati(p.candidati);
        const elenco = tutte.slice(0, FOTO_MAX);
        conta.planimetrie += planimetrie.length;
        if (planimetrie.length) conta.conPlanimetrie++;
        if (PROVA) {
          foto = elenco.length;
          const immagini = DETTAGLIO
            ? [...new Map(p.candidati.filter((c) => /^https:\/\/documents\.astalegale\.net\//.test(c.u)).map((c) => [c.u.split("?")[0], { u: c.u.split("?")[0], testo: c.testo ?? "" }])).values()]
            : undefined;
          righe.push({ id: a.id, url: a.url, esito: foto ? "con_foto" : "senza_foto", foto, planimetrie: planimetrie.length, esempi: elenco.slice(0, 2),
            esempiPlanimetrie: planimetrie.slice(0, 2), immagini });
          if (!verificaGrande && elenco.length) {
            // una sola volta in tutta la prova: la versione grande della prima foto si carica davvero? La si carica
            // dentro la scheda già aperta (come fa la pagina con le sue foto), senza aprirla come pagina: aprirla
            // la faceva scaricare (18/12)
            const dim = await s.valuta<{ w: number; h: number } | null>(`new Promise((r) => { const i = new Image();
              i.onload = () => r({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => r(null);
              setTimeout(() => r(null), 15000); i.src = ${JSON.stringify(elenco[0])}; })`);
            verificaGrande = { url: elenco[0], status: dim ? 200 : null, ...(dim ? { ...dim, tipo: "immagine" } : { w: 0, h: 0, tipo: "non caricata" }) };
            console.log(`   🔎 foto grande: ${verificaGrande.status} ${verificaGrande.tipo} ${verificaGrande.w}×${verificaGrande.h} — ${elenco[0]}`);
          }
        } else {
          for (const [n, f] of elenco.entries()) {
            const img = await apri(f);
            const pagina = await s.valuta<{ titolo: string; testo: string }>("({ titolo: document.title, testo: document.body ? document.body.innerText.slice(0, 3000) : '' })");
            const blocco = classificaPagina({ status: img.status, url: f.startsWith("https://www.astalegale.net/") ? f : a.url, titolo: pagina.titolo, testo: pagina.testo, password: false });
            if (blocco.tipo === "blocco") throw new Bloccato(`${blocco.motivo} su ${f}`);
            if (!img.requestId || img.status !== 200) continue;   // foto tolta o non raggiungibile: si salta
            const corpo = await s.corpo(img.requestId);
            if (!eImmagineVera(corpo) || corpo.length > MB_MAX * 1e6) continue;
            const ordine = ordineFotoAl(n + 1);
            const nome = decodeURIComponent(new URL(f).pathname.split("/").pop() || `foto-${n + 1}.jpg`).slice(0, 120);
            const salvato = await archivio!.carica({
              idAllegato: idEsterno(a.id, ordine), idAnnuncio: a.id, provincia: a.sigla_provincia ?? "ND", tipo: "FOTO", nome, contenuto: corpo,
            });
            await repo.salvaImmagineEsterna(a.id, ordine, f, salvato.id, salvato.link, SITO_AL);
            foto++;
          }
          righe.push({ id: a.id, url: a.url, esito: foto ? "con_foto" : "senza_foto", foto });
          await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AL, url: a.url, esito: foto ? "trovata" : "niente", perizie: 0, foto });
        }
        if (foto) conta.conFoto++;
        else conta.senzaFoto++;
        conta.foto += foto;
        erroriDiFila = 0;
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        if (err instanceof PortaleSpento) {
          console.log("⛔ astalegale.net è stato spento durante il giro: mi fermo.");
          break;
        }
        if (err instanceof Bloccato) {
          console.warn(`⛔ astalegale.net: ${m}. Mi fermo e spengo l'interruttore finché Daniele non lo riaccende.`);
          await repo.spegniPortale(PORTALE_AL, `blocco automatico (foto:astalegale): ${m}`).catch((e) => console.warn(`   ⚠️  interruttore non spento: ${e}`));
          righe.push({ id: a.id, url: a.url, esito: "blocco", foto });
          codice = 2;
          break;
        }
        if (err instanceof SenzaSessione) {
          console.warn("⛔ La sessione PRO di astalegale non è aperta nel Chrome dedicato: mi fermo. L'accesso lo fa Daniele.");
          righe.push({ id: a.id, url: a.url, esito: "senza_sessione", foto });
          codice = 3;
          break;
        }
        conta.errori++;
        righe.push({ id: a.id, url: a.url, esito: "errore", foto });
        console.warn(`   ⚠️  asta ${a.id}: ${m}`);
        if (!PROVA) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AL, url: a.url, esito: foto ? "trovata" : "errore", perizie: 0, foto }).catch(() => {});
        if (++erroriDiFila >= 3) {
          console.warn("   ⛔ 3 errori di fila su astalegale.net: mi fermo.");
          break;
        }
      }
      if (i % 25 === 0) console.log(`   ${i}/${aste.length} — con foto ${conta.conFoto}, foto ${conta.foto}`);
    }
    if (PROVA) {
      for (const r of righe.filter((r) => r.esempi?.length).slice(0, 5)) console.log(`   esempio asta ${r.id}: ${r.esempi!.join("  ")}`);
    }
    console.log(
      `✅ astalegale.net${PROVA ? " (prova)" : ""}: ${i} aste viste, ${conta.conFoto} con foto (${conta.foto} foto${PROVA ? " contate" : " salvate"}), ` +
        `${conta.senzaFoto} senza foto, planimetrie ${conta.planimetrie} (in ${conta.conPlanimetrie} aste), ${conta.nonTrovate} schede non trovate, ${conta.errori} errori${codice === 2 ? ", BLOCCO" : codice === 3 ? ", SESSIONE PRO ASSENTE" : ""}`,
    );
    return codice;
  } finally {
    if (USCITA) writeFileSync(USCITA, JSON.stringify(righe, null, 1));
    await scheda?.chiudi();
    await conn.chiudi();
  }
}

main().then(
  (codice) => process.exit(codice),
  (e) => {
    console.error(`❌ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  },
);
