/**
 * Foto mancanti dalle schede di Aste Giudiziarie (www.astegiudiziarie.it) indicate dal PVP.
 *
 *   npm run foto:ag                       → fino a 200 aste o 180 minuti (FOTO_AG_MAX, FOTO_AG_MINUTI)
 *   npm run foto:ag -- --limite 5         → prova su 5 aste
 *   npm run foto:ag -- --prova --limite 3 → legge le schede e conta le foto, senza scaricarle né salvare nulla
 *
 * Regole (Daniele, 6/12 e 17/12/2026):
 * - una richiesta alla volta IN TUTTO IL SISTEMA (turno comune con il servizio delle perizie, migrazione 0023),
 *   almeno 6 secondi tra due richieste, User-Agent dichiarato, nessun ritentativo;
 * - interruttore unico: portali_esterni.acceso per 'astegiudiziarie.it' (npm run portale -- stato|spegni|accendi);
 * - mai tra le 01:00 e le 06:30 (ora di Roma): fuori fascia si esce, e ci si ferma se la fascia arriva durante il lavoro;
 * - al primo blocco (401/403/429, pagina di verifica o captcha) ci si ferma e l'interruttore si SPEGNE
 *   (foto e perizie insieme) finché Daniele non lo riaccende;
 * - solo le foto della galleria del lotto (al massimo 8 per asta): niente planimetrie né PDF.
 * Le foto vanno su Google Drive e in `immagini` (fonte 'astegiudiziarie'); il giro del sito le pubblica.
 *
 * Esce con codice 2 se il sito ha bloccato (GitHub lo segnala via email), 1 per altri errori.
 */
import "dotenv/config";
import { connettiPostgres, Repo } from "./db/repo.js";
import { ArchivioDrive, type Archivio } from "./storage/archivio.js";
import { idEsterno } from "./fasi/fonti.js";
import {
  eImmagineVera, eUrlAg, HOST_AG, inFasciaNotturna, leggiFotoAg, lottoAg, ordineFotoAg, RX_VERIFICA_AG, SITO_AG,
} from "./fonti/astegiudiziarie.js";
import { USER_AGENT } from "./pvp/client.js";
import { conTurno, PortaleSpento } from "./fonti/turno.js";

const PORTALE = "astegiudiziarie.it";

const valore = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const PROVA = process.argv.includes("--prova");
const LIMITE = Number(valore("--limite") ?? process.env.FOTO_AG_MAX ?? 200);
const MINUTI = Number(valore("--minuti") ?? process.env.FOTO_AG_MINUTI ?? 180);
const PAUSA_S = 6;
const FOTO_MAX = 8;
const MB_MAX = 15;
const TIMEOUT_MS = 30000;

class Bloccato extends Error {}
class NonTrovato extends Error {}


/** Una richiesta (la pausa la dà il turno comune). Nessun ritentativo: chi chiama decide. */
async function scarica(url: string, accetta: string): Promise<{ tipo: string; corpo: Buffer }> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accetta }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 401 || res.status === 403 || res.status === 429) throw new Bloccato(`HTTP ${res.status} su ${url}`);
  if (res.status === 404 || res.status === 410) throw new NonTrovato(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} su ${url}`);
  if (new URL(res.url).hostname !== HOST_AG) throw new Error(`rimandato fuori da Aste Giudiziarie: ${new URL(res.url).hostname}`);
  return { tipo: res.headers.get("content-type") ?? "", corpo: Buffer.from(await res.arrayBuffer()) };
}

async function main() {
  if (inFasciaNotturna()) {
    console.log("⏸️  Tra le 01:00 e le 06:30 non si fanno richieste ad Aste Giudiziarie: nulla da fare.");
    return 0;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Manca DATABASE_URL (vedi README).");
  const conn = await connettiPostgres(url);
  const repo = new Repo(conn.q);
  try {
    const stato = await repo.portale(PORTALE);
    if (!stato.acceso) {
      console.log(`⛔ Aste Giudiziarie è spento${stato.cambiato_il ? " dal " + stato.cambiato_il.toLocaleString("it-IT", { timeZone: "Europe/Rome" }) : ""} (${stato.motivo ?? ""}): lo riaccende solo Daniele.`);
      return 0;
    }
    const prendi = (u: string, accetta: string) => conTurno(conn.transazione, PORTALE, PAUSA_S, () => scarica(u, accetta));
    const archivio: Archivio | null = PROVA ? null : new ArchivioDrive();
    if (archivio) await archivio.verifica();
    const fine = Date.now() + MINUTI * 60_000;
    const aste = await repo.asteSenzaFotoDaSito(SITO_AG, HOST_AG, LIMITE);
    console.log(`📷 Aste Giudiziarie: ${aste.length} aste senza foto da controllare${PROVA ? " (prova: nessun salvataggio)" : ""}`);
    const conta = { trovate: 0, foto: 0, niente: 0, errori: 0 };
    let erroriDiFila = 0;
    let i = 0;
    let codice = 0;
    for (const a of aste) {
      if (Date.now() > fine) {
        console.log(`⏳ Tempo finito (${MINUTI} min): riprendo al prossimo giro.`);
        break;
      }
      if (inFasciaNotturna()) {
        console.log("⏸️  Sono le 01:00: mi fermo, riprendo al prossimo giro.");
        break;
      }
      i++;
      const lotto = eUrlAg(a.url) ? lottoAg(a.url) : null;
      if (!lotto) continue;
      let foto = 0;
      try {
        const pagina = await prendi(a.url, "text/html");
        const html = pagina.corpo.toString("utf8");
        const elenco = leggiFotoAg(html, lotto);
        if (!elenco.length && RX_VERIFICA_AG.test(html)) throw new Bloccato(`pagina di verifica su ${a.url}`);
        for (const f of elenco.slice(0, FOTO_MAX)) {
          if (PROVA) {
            foto++;
            continue;
          }
          const img = await prendi(f.url, "image/*").catch((e) => {
            if (e instanceof NonTrovato) return null; // una foto tolta: si salta
            throw e;
          });
          if (!img) continue;
          if (!eImmagineVera(img.corpo)) {
            if (/html/i.test(img.tipo) && RX_VERIFICA_AG.test(img.corpo.toString("utf8"))) throw new Bloccato(`verifica al posto della foto ${f.url}`);
            continue; // file rotto: si salta
          }
          if (img.corpo.length > MB_MAX * 1e6) continue;
          const ordine = ordineFotoAg(lotto, f.n);
          const nome = f.url.split("/").slice(-2, -1)[0] ?? `foto-${f.n}.jpg`;
          const salvato = await archivio!.carica({
            idAllegato: idEsterno(a.id, ordine), idAnnuncio: a.id, provincia: a.sigla_provincia ?? "ND", tipo: "FOTO", nome, contenuto: img.corpo,
          });
          await repo.salvaImmagineEsterna(a.id, ordine, f.url, salvato.id, salvato.link, SITO_AG);
          foto++;
        }
        const esito = foto ? "trovata" : "niente";
        if (!PROVA) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AG, url: a.url, esito, perizie: 0, foto });
        if (foto) conta.trovate++;
        else conta.niente++;
        conta.foto += foto;
        erroriDiFila = 0;
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        if (err instanceof PortaleSpento) {
          console.log("⛔ Aste Giudiziarie è stato spento durante il giro: mi fermo.");
          break;
        }
        if (err instanceof Bloccato) {
          console.warn(`⛔ Aste Giudiziarie ha bloccato (${m}): mi fermo e spengo l'interruttore (foto e perizie) finché Daniele non lo riaccende.`);
          await repo.spegniPortale(PORTALE, `blocco automatico (foto:ag): ${m}`).catch((e) => console.warn(`   ⚠️  interruttore non spento: ${e}`));
          if (!PROVA) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AG, url: a.url, esito: "blocco", perizie: 0, foto }).catch(() => {});
          codice = 2;
          break;
        }
        if (err instanceof NonTrovato) {
          if (!PROVA) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AG, url: a.url, esito: foto ? "trovata" : "niente", perizie: 0, foto }).catch(() => {});
          conta.niente++;
          continue;
        }
        conta.errori++;
        console.warn(`   ⚠️  asta ${a.id}: ${m}`);
        if (!PROVA) await repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO_AG, url: a.url, esito: foto ? "trovata" : "errore", perizie: 0, foto }).catch(() => {});
        if (++erroriDiFila >= 3) {
          console.warn("   ⛔ 3 errori di fila su Aste Giudiziarie: mi fermo, riprendo al prossimo giro.");
          break;
        }
      }
      if (i % 25 === 0) console.log(`   ${i}/${aste.length} — foto ${conta.foto}`);
    }
    console.log(`✅ Aste Giudiziarie: ${conta.trovate} aste con foto (${conta.foto} foto), ${conta.niente} senza foto, ${conta.errori} errori, ${i} aste viste`);
    return codice;
  } finally {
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
