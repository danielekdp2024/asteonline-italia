/**
 * Giro dell'interruttore C: foto dai PDF di foto (Daniele, 29/12/2026). Mac mini, launchd alle 04:30, prima della
 * correzione delle 05:15. Che cosa fa e perché: estrazione.ts.
 *
 *   tsx src/foto/estrazione-giro.ts                          → giro (solo con C acceso e la coda di A vuota)
 *   tsx src/foto/estrazione-giro.ts --prova --aste 1,2,3     → prova su quelle aste, SENZA scrivere su Drive né nel
 *                                                              database, anche a interruttore spento: scrive in
 *                                                              --uscita (predefinita AsteControlloFoto/estrazione/<data>)
 *                                                              le foto scelte, lista.json per prova_v4.sh e scelta.json
 *
 * Variabili (facoltative): FOTO_ESTRAZIONE_ASTE=200 (aste per giro), FOTO_ESTRAZIONE_FINO_ALLE=05:05,
 * FOTO_ESTRAZIONE_PRIMA_DEL=2027-02-28 (case «prima»). Credenziali da .env (dotenv): mai lette a mano.
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { connettiPostgres } from "../db/repo.js";
import { asteConFotoOnline, interruttoreAcceso } from "./correzione.js";
import { senzaDoppie } from "./doppie.js";
import { estraiFoto, type FotoEstratta } from "./estrai.js";
import {
  ASTE_C_SQL, CODA_A_SQL, FONTI_DI_ASTE_SQL, FONTI_PROVA_SQL, FOTO_DA_PDF_PER_ASTA, INTERRUTTORE_C_SQL, ordineFotoEstratta, statoFotoEstratta, urlFotoEstratta,
  type FontePdf,
} from "./estrazione.js";
import { lottoDelPdf, type LottoPdf } from "./lotto-pdf.js";
import { ambienteDa, scegliFoto, type Ambiente } from "./scelta-pdf.js";

const SITO = process.env.SITO_URL ?? "https://www.asteonlineitalia.it";
const BASE = join(homedir(), "Library/Application Support/AsteControlloFoto");
const STANZE = join(BASE, "bin/stanze");
const oggi = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
const ora = () => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

/** Il PDF dall'archivio: la copia locale di Drive se c'è (più veloce), altrimenti l'API. */
async function leggiPdf(f: FontePdf, drive: () => Promise<{ scarica: (id: string) => Promise<Buffer> }>): Promise<Buffer> {
  const locali = globSync(join(homedir(), `Library/CloudStorage/GoogleDrive-*/Il mio Drive/AsteOnline Italia/allegati/*/${f.id_annuncio}/*-${f.id_allegato}-*`));
  if (locali.length) return readFileSync(locali[0]);
  return (await drive()).scarica(f.drive_file_id);
}

/** Ambiente di ogni foto con Apple Vision (stanze.swift). Senza il programma: «altro», e la scelta va per pagine. */
function ambienti(percorsi: string[]): Map<string, Ambiente> {
  const out = new Map<string, Ambiente>();
  if (!existsSync(STANZE)) {
    console.warn(`⚠️  manca ${STANZE}: compila scripts/controllo-foto/estrazione/stanze.swift (README)`);
    return out;
  }
  for (let i = 0; i < percorsi.length; i += 40) {
    const righe = execFileSync(STANZE, percorsi.slice(i, i + 40), { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(Boolean);
    for (const r of righe) {
      const j = JSON.parse(r) as { foto: string; etichette?: [string, number][] };
      out.set(j.foto, ambienteDa(j.etichette));
    }
  }
  return out;
}

interface Scelta {
  asta: string;
  categoria: string;
  vendita: string;
  pdf: { id_allegato: string; nome: string; lotto: LottoPdf; estratte: number; scartate: number; daVerificare: number; altriLotti: number }[];
  doppie: number;
  candidate: number;
  lottoCerto: boolean;
  scelte: { chiave: string; file: string; pagina: number; posizione: number; id_allegato: string; ambiente: Ambiente }[];
}

/** Estrae e sceglie le foto di un'asta. Le foto scelte restano in `dir` (una per file). */
async function lavoraAsta(fonti: FontePdf[], dir: string, drive: () => Promise<Drive>): Promise<Scelta> {
  const a = fonti[0];
  const s: Scelta = { asta: a.id_annuncio, categoria: a.categoria, vendita: a.vendita, pdf: [], doppie: 0, candidate: 0, lottoCerto: false, scelte: [] };
  const buone: (FotoEstratta & { id_allegato: string })[] = [];
  for (const f of fonti) {
    const testi = new Map<number, string>();
    let foto: FotoEstratta[] = [];
    try {
      foto = await estraiFoto(f.nome_file, await leggiPdf(f, drive), (t) => console.warn(`   ⚠️  ${f.id_annuncio} ${t}`), testi);
    } catch (err) {
      console.warn(`   ⚠️  ${f.id_annuncio} ${f.nome_file}: ${err instanceof Error ? err.message : err}`);
    }
    const lotto = lottoDelPdf({ nome: f.nome_file, testi, lottoAsta: f.numero_lotto, lottiProcedura: f.lotti_procedura, asteStessoFile: f.aste_stesso_file });
    const delLotto = (x: FotoEstratta) => lotto.esito !== "pagine" || lotto.pagine!.includes(x.pagina);
    s.pdf.push({
      id_allegato: f.id_allegato, nome: f.nome_file, lotto, estratte: foto.length,
      scartate: foto.filter((x) => x.scarto).length, daVerificare: foto.filter((x) => !x.scarto && x.daVerificare).length,
      altriLotti: foto.filter((x) => !x.scarto && !delLotto(x)).length,
    });
    // le foto con un indizio di casa di confronto restano fuori: non si sa se sono l'immobile in asta
    for (const x of foto) if (!x.scarto && !x.daVerificare && delLotto(x)) buone.push({ ...x, id_allegato: f.id_allegato });
  }
  // un PDF di lotto certo basta: le foto dei PDF incerti della stessa asta restano fuori
  const certi = new Set(s.pdf.filter((p) => p.lotto.esito !== "incerto").map((p) => p.id_allegato));
  s.lottoCerto = certi.size > 0;
  const usate = s.lottoCerto ? buone.filter((x) => certi.has(x.id_allegato)) : buone;
  const tenute = await senzaDoppie(usate);
  s.doppie = usate.length - tenute.length;
  s.candidate = tenute.length;
  mkdirSync(dir, { recursive: true });
  const file = (x: (typeof usate)[number]) => join(dir, `${x.id_allegato}_p${String(x.pagina).padStart(3, "0")}-${x.posizione}.jpg`);
  for (const i of tenute) writeFileSync(file(usate[i]), usate[i].jpeg);
  const amb = ambienti(tenute.map((i) => file(usate[i])));
  const perChiave = new Map(tenute.map((i) => [`${usate[i].id_allegato}/p${usate[i].pagina}-${usate[i].posizione}`, usate[i]]));
  // le pagine di PDF diversi non si confrontano: si mettono in fila, un PDF dopo l'altro
  const scarto = new Map<string, number>();
  let base = 0;
  for (const f of fonti) {
    scarto.set(f.id_allegato, base);
    base += 10000;
  }
  const scelte = scegliFoto(
    [...perChiave].map(([chiave, x]) => ({ chiave, pagina: scarto.get(x.id_allegato)! + x.pagina, ambiente: amb.get(file(x)) ?? "altro" })),
    FOTO_DA_PDF_PER_ASTA,
  );
  s.scelte = scelte.map((k) => {
    const x = perChiave.get(k)!;
    return { chiave: k, file: file(x), pagina: x.pagina, posizione: x.posizione, id_allegato: x.id_allegato, ambiente: amb.get(file(x)) ?? "altro" };
  });
  return s;
}

type Drive = import("../storage/drive.js").Drive;

async function main() {
  const prova = process.argv.includes("--prova");
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    // in prova la connessione è in sola lettura: nessuna scrittura possibile, nemmeno per sbaglio
    if (prova) await conn.q("set default_transaction_read_only = on");
    if (!prova) {
      const [c] = await conn.q<{ valore: unknown }>(INTERRUTTORE_C_SQL);
      if (!interruttoreAcceso(c?.valore)) {
        console.log(`${new Date().toISOString()} estrazione dai PDF di foto SPENTA (interruttore C): nulla da fare`);
        return;
      }
    }
    const risposta = await fetch(`${SITO}/dati/indice.json`, { headers: { "user-agent": "estrazione-foto" } });
    if (!risposta.ok) throw new Error(`indice del sito non letto (${risposta.status}): non so quali aste hanno foto online`);
    const online = asteConFotoOnline(await risposta.json());
    let ids: string[];
    if (prova) {
      ids = (arg("--aste") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!ids.length) throw new Error("--prova vuole --aste id1,id2,…");
      const sbagliate = ids.filter((x) => online.includes(Number(x)));
      if (sbagliate.length) throw new Error(`queste aste hanno già foto online e non si toccano: ${sbagliate.join(", ")}`);
    } else {
      const [a] = await conn.q<{ n: number }>(CODA_A_SQL, [online]);
      if (a.n > 0) {
        console.log(`${new Date().toISOString()} estrazione dai PDF: la coda della fase A ha ancora ${a.n} foto, C aspetta`);
        return;
      }
      const quante = Number(process.env.FOTO_ESTRAZIONE_ASTE ?? 200);
      const prima = process.env.FOTO_ESTRAZIONE_PRIMA_DEL ?? "2027-02-28";
      ids = (await conn.q<{ id_annuncio: string }>(ASTE_C_SQL, [quante, online, prima])).map((r) => String(r.id_annuncio));
    }
    const fonti = await conn.q<FontePdf>(prova ? FONTI_PROVA_SQL : FONTI_DI_ASTE_SQL, [ids]);
    const perAsta = new Map<string, FontePdf[]>();
    for (const f of fonti) {
      const k = String(f.id_annuncio);
      if (!perAsta.has(k)) perAsta.set(k, []);
      perAsta.get(k)!.push({ ...f, id_annuncio: k, id_allegato: String(f.id_allegato) });
    }
    const uscita = arg("--uscita") ?? join(BASE, "estrazione", oggi());
    mkdirSync(uscita, { recursive: true });
    let driveApi: Drive | null = null;
    const drive = async () => (driveApi ??= new (await import("../storage/drive.js")).Drive());
    const fino = process.env.FOTO_ESTRAZIONE_FINO_ALLE ?? "05:05";
    const tutte: Scelta[] = [];
    const lista: object[] = [];
    const t0 = Date.now();
    for (const id of ids) {
      if (!prova && ora() >= fino) {
        console.log(`⏰ ${fino}: il giro si ferma, le altre aste domani`);
        break;
      }
      const fs = perAsta.get(id);
      if (!fs?.length) continue;
      const s = await lavoraAsta(fs, join(uscita, "foto", id), drive);
      tutte.push(s);
      console.log(`📄 ${id}: ${s.pdf.length} PDF, ${s.candidate} foto buone (${s.doppie} doppie), scelte ${s.scelte.length}, lotto ${s.lottoCerto ? "certo" : "INCERTO → da guardare"}`);
      if (s.lottoCerto)
        s.scelte.forEach((x, k) =>
          lista.push({ id: `${id}/${String(k + 1).padStart(2, "0")}`, asta: Number(id), n: k + 1, categoria: s.categoria, vendita: s.vendita,
            gruppo: s.categoria, da: `${s.pdf.find((p) => p.id_allegato === x.id_allegato)?.nome} p.${x.pagina}`, path: x.file }),
        );
      if (!prova) await registra(conn, s, await drive(), fs[0].provincia);
    }
    writeFileSync(join(uscita, "scelta.json"), JSON.stringify({ secondi: Math.round((Date.now() - t0) / 1000), aste: tutte }, null, 1));
    writeFileSync(join(uscita, "lista.json"), JSON.stringify(lista, null, 1));
    console.log(`✅ ${tutte.length} aste, ${lista.length} foto per il controllo, ${tutte.filter((s) => !s.lottoCerto).length} aste da guardare (lotto incerto); ${Math.round((Date.now() - t0) / 1000)} s. File in ${uscita}`);
  } finally {
    await conn.chiudi();
  }
}

/** Scrive le foto scelte in Drive e in `immagini`, e chiude le fonti (solo nel giro vero, con C acceso). */
async function registra(conn: Awaited<ReturnType<typeof connettiPostgres>>, s: Scelta, drive: Drive, provincia: string) {
  const stato = statoFotoEstratta(s.lottoCerto);
  for (const [k, x] of s.scelte.entries()) {
    const chiave = `${x.id_allegato}p${x.pagina}-${x.posizione}`;
    const f = await drive.caricaFotoEstratta({ chiave, idAnnuncio: Number(s.asta), provincia, nome: `${chiave}.jpg`, contenuto: readFileSync(x.file) });
    const pdf = s.pdf.find((p) => p.id_allegato === x.id_allegato)!;
    await conn.q(
      `insert into immagini (id_annuncio, ordine, url_pvp, drive_file_id, drive_link, fonte, stato, controllo)
       values ($1, $2, $3, $4, $5, 'pvp', $6, $7::jsonb) on conflict (id_annuncio, ordine) do nothing`,
      [s.asta, ordineFotoEstratta(k + 1), urlFotoEstratta(x.id_allegato, x.pagina, x.posizione), f.id, f.link, stato,
        JSON.stringify({ origine: "pdf", id_allegato: x.id_allegato, pagina: x.pagina, posizione: x.posizione, ambiente: x.ambiente, lotto: pdf.lotto.motivo })],
    );
  }
  for (const p of s.pdf) {
    const st = p.estratte === 0 ? "senza foto" : "estratta";
    await conn.q(`update fonti_foto set stato = $2, foto = $3, tentativi = tentativi + 1, aggiornato_il = now() where id_allegato = $1`,
      [p.id_allegato, st, s.scelte.filter((x) => x.id_allegato === p.id_allegato).length]);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
