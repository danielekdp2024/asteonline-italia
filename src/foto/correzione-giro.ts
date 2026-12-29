/**
 * Giro della correzione automatica delle foto, sul Mac mini (launchd, 05:15). Regole foto di Daniele, 28/12/2026.
 *
 * Interruttori (pvp_config, nati spenti con la migrazione 0035, li accende solo Daniele; Daniele 29/12/2026):
 *  - A «correzione_foto_nuove»: in coda solo le aste SENZA foto online (indice pubblico del sito);
 *  - B «ripasso_gallerie»: in coda le aste con foto online, per il ripasso (ok a parte).
 * Tutti e due spenti → il giro scrive una riga nel log ed esce senza fare nulla. --prova vale come solo A.
 *
 * A ogni lotto (predefinito 300 foto, in ordine: appartamenti con la vendita più vicina, poi il resto, terreni per ultimi):
 *  1. scarica gli originali da Drive in ~/Library/Application Support/AsteControlloFoto/giro/<data>/lotto-<n>/;
 *  2. lancia scripts/controllo-foto/correzione/prova_v4.sh (Haiku, Apple Vision, LaMa, ricontrollo, perizia);
 *  3. carica su Drive le copie corrette delle approvate (cartella «foto corrette»; l'originale non si tocca);
 *  4. scrive nel database stato, copia corretta, ritagli ed esito del controllo.
 * Si ferma a fine coda, al tetto di spesa (giorno e mese) o all'ora limite. Se il Mac è spento le foto restano
 * «da_controllare» e nessuna va online: aspettano il giro dopo.
 *
 *   tsx src/foto/correzione-giro.ts                 → giro (solo se l'interruttore è acceso)
 *   tsx src/foto/correzione-giro.ts --prova [N]     → un lotto di N foto (predefinito 20) SENZA scrivere su Drive né
 *                                                     nel database, anche a interruttore spento
 *   tsx src/foto/correzione-giro.ts --resoconto     → resoconto del mattino (launchd, 08:45), dopo l'esportazione delle 08:00
 *
 * Variabili (facoltative): FOTO_CORREZIONE_LOTTO=300, FOTO_CORREZIONE_TETTO_GIORNO=6 ($), FOTO_CORREZIONE_TETTO_MESE=50 ($, mese di calendario),
 * FOTO_CORREZIONE_FINO_ALLE=23:30, FOTO_CORREZIONE_BATCH=1 (controlli con la Message Batches API, metà prezzo; 0 = chiamate singole). La chiave dell'API e le credenziali vengono da .env (dotenv): mai lette a mano.
 */
import "dotenv/config";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { connettiPostgres } from "../db/repo.js";
import { leggiFotoEscluse } from "../sito/foto.js";
import { Drive } from "../storage/drive.js";
import { astePrima } from "../sito/gallerie-da-rifare.js";
import { asteConFotoOnline, CODA_SQL, decisione, inCoda, INTERRUTTORI_SQL, leggiInterruttori, motivoFermo, nomeFile, oltre, tettoRimasto, type Esito } from "./correzione.js";

const SITO = process.env.SITO_URL ?? "https://www.asteonlineitalia.it";

const BASE = join(homedir(), "Library/Application Support/AsteControlloFoto/giro");
const SCRIPT = new URL("../../scripts/controllo-foto/correzione/prova_v4.sh", import.meta.url).pathname;
const SPESA = join(BASE, "spesa_totale.json");
const oggi = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

type Riga = { id: string; id_annuncio: string; ordine: number; drive_file_id: string; provincia: string; categoria: string; vendita: string };
type Spesa = { totale: number; giorni: Record<string, number>; mesi?: Record<string, number> };
/** Spesa del mese: dal registro dei mesi; per i giorni registrati prima del tetto mensile, la somma dei giorni del mese. */
const spesaMese = (s: Spesa, giorno: string) => s.mesi?.[giorno.slice(0, 7)] ?? Object.entries(s.giorni).filter(([g]) => g.startsWith(giorno.slice(0, 7))).reduce((a, [, v]) => a + v, 0);

function leggiSpesa(): Spesa {
  return existsSync(SPESA) ? JSON.parse(readFileSync(SPESA, "utf8")) : { totale: 0, giorni: {} };
}

function leggiJsonl<T>(p: string): T[] {
  return existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}

async function main() {
  const prova = process.argv.includes("--prova");
  if (process.argv.includes("--resoconto")) return resoconto();
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    const letti = leggiInterruttori(await conn.q<{ chiave: string; valore: unknown }>(INTERRUTTORI_SQL));
    const interruttori = prova ? { nuove: true, ripasso: false } : letti;
    if (!interruttori.nuove && !interruttori.ripasso) {
      console.log(`${new Date().toISOString()} correzione foto SPENTA (A foto nuove e B ripasso spenti): nulla da fare`);
      return;
    }
    // quali aste hanno già foto online: dall'indice pubblico. Se non si legge, ci si ferma (Daniele, 29/12: le foto
    // presenti nel sito non si toccano finché non c'è l'ok al ripasso)
    const risposta = await fetch(`${SITO}/dati/indice.json`, { headers: { "user-agent": "correzione-foto" } });
    if (!risposta.ok) throw new Error(`indice del sito non letto (${risposta.status}): non so quali aste hanno foto online`);
    const online = asteConFotoOnline(await risposta.json());
    console.log(`🔀 A foto nuove ${interruttori.nuove ? "accesa" : "spenta"}, B ripasso ${interruttori.ripasso ? "acceso" : "spento"}; ${online.length} aste con foto online`);
    const [col] = await conn.q<{ n: number }>(
      "select count(*)::int n from information_schema.columns where table_name = 'immagini' and column_name in ('stato', 'drive_file_id_corretta', 'ritagli_corretti', 'controllo')",
    );
    if (col.n < 4) throw new Error("migrazione 0035 non applicata: mancano le colonne dello stato delle foto");

    const drive = new Drive();
    const escluse = leggiFotoEscluse(readFileSync(new URL("../../elenchi/foto-escluse.txt", import.meta.url), "utf8"));
    if (!prova) {
      // foto escluse una per una (immagini Google e viste dall'alto): «esclusa» senza passare dal controllo
      const r = await conn.q<{ id: string }>(
        `update immagini set stato = 'esclusa', controllata_il = now(), controllo = '{"motivo":"elenchi/foto-escluse.txt"}'::jsonb
          where stato = 'da_controllare' and drive_file_id = any($1::text[]) returning id`, [[...escluse]]);
      if (r.length) console.log(`🚫 ${r.length} foto dell'elenco delle escluse segnate «esclusa»`);
    }

    const lotto = prova ? num(process.argv[process.argv.indexOf("--prova") + 1], 20) : num(process.env.FOTO_CORREZIONE_LOTTO, 300);
    const tettoGiorno = num(process.env.FOTO_CORREZIONE_TETTO_GIORNO, 6);
    const tettoMese = num(process.env.FOTO_CORREZIONE_TETTO_MESE, 50);
    const fino = process.env.FOTO_CORREZIONE_FINO_ALLE ?? "23:30";
    const giorno = oggi();
    for (let n = 1; ; n++) {
      const spesa = leggiSpesa();
      const resto = prova ? 1 : tettoRimasto({ spesaOggi: spesa.giorni[giorno] ?? 0, spesaMese: spesaMese(spesa, giorno), tettoGiorno, tettoMese });
      if (resto < 0.05) { console.log(`💰 tetto di spesa raggiunto (oggi ${(spesa.giorni[giorno] ?? 0).toFixed(2)} $, questo mese ${spesaMese(spesa, giorno).toFixed(2)} $): mi fermo`); break; }
      if (!prova && oltre(fino)) { console.log(`🕐 passate le ${fino}: il resto al prossimo giro`); break; }
      const conOnline = new Set(online);
      const righe = (await conn.q<Riga>(CODA_SQL, [lotto, astePrima(), online, interruttori.nuove, interruttori.ripasso]))
        .filter((r) => !escluse.has(r.drive_file_id) && inCoda(conOnline.has(Number(r.id_annuncio)), interruttori));
      if (!righe.length) { console.log("✅ nessuna foto da controllare"); break; }

      const dir = join(BASE, giorno, `${prova ? "prova" : "lotto"}-${n}`);
      mkdirSync(join(dir, "originali"), { recursive: true });
      const lista = [];
      for (const r of righe) {
        const id = `${r.id_annuncio}/${r.id}`;
        const p = join(dir, "originali", `${nomeFile(id)}.jpg`);
        try {
          if (!existsSync(p)) writeFileSync(p, await drive.scarica(r.drive_file_id));
          lista.push({ id, path: p, id_img: Number(r.id), asta: Number(r.id_annuncio), provincia: r.provincia, categoria: r.categoria, vendita: r.vendita, gruppo: "giro" });
        } catch (err) {
          console.warn(`   ⚠️  ${id}: originale non scaricato (${err instanceof Error ? err.message : err})`);
        }
      }
      writeFileSync(join(dir, "lista.json"), JSON.stringify(lista));
      const t0 = Date.now();
      const giro = spawnSync("zsh", [SCRIPT, dir, resto.toFixed(3)], { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, SENZA_FOGLIO: "1", FOTO_CORREZIONE_BATCH: process.env.FOTO_CORREZIONE_BATCH ?? "1",
        // registro dei lotti Batch fuori dalla cartella del lotto: il giro dopo riprende un lotto non finito invece di pagarlo di nuovo
        FOTO_BATCH_REGISTRO: join(BASE, "lotti_batch.json") } });
      const sp = existsSync(join(dir, "spesa.json")) ? JSON.parse(readFileSync(join(dir, "spesa.json"), "utf8")).dollari : 0;
      if (!prova) {
        const s = leggiSpesa();
        const mese = giorno.slice(0, 7);
        s.mesi = { ...(s.mesi ?? {}), [mese]: spesaMese(s, giorno) + sp };
        s.totale += sp; s.giorni[giorno] = (s.giorni[giorno] ?? 0) + sp;
        mkdirSync(BASE, { recursive: true });
        writeFileSync(SPESA, JSON.stringify(s));
      }
      const esiti = leggiJsonl<Esito & { id_img: number; asta: number; provincia: string }>(join(dir, "esiti.jsonl"));
      console.log(`📦 lotto ${n}: ${lista.length} foto, ${esiti.length} esiti, ${sp.toFixed(4)} $, ${Math.round((Date.now() - t0) / 1000)} s (uscita ${giro.status})`);
      const fermo = existsSync(join(dir, "fermo.json")) ? JSON.parse(readFileSync(join(dir, "fermo.json"), "utf8")) : null;
      if (motivoFermo(fermo) === "credito") {
        // credito o conto Anthropic: ci si ferma, le foto del lotto restano «da_controllare» (nessuna «da guardare»)
        // e Daniele riceve l'avviso (Daniele, 29/12, punto C5)
        avvisaCredito(String(fermo.motivo), prova);
        break;
      }
      if (!esiti.length) break; // la correzione non ha prodotto nulla (tetto, errore): le foto restano da controllare
      const perId = new Map(esiti.map((e) => [e.id, e]));
      const caricati = new Map<string, string>(); // file del lotto → id su Drive (le foto uguali riusano lo stesso)
      const carica = async (e: { asta: number; provincia: string; id_img: number }, rel: string, chiave: string) => {
        if (caricati.has(rel)) return caricati.get(rel)!;
        const f = await drive.caricaFotoCorretta({ chiave, idAnnuncio: e.asta, provincia: e.provincia, nome: `${chiave.replace("#", "-r")}.jpg`, contenuto: readFileSync(join(dir, rel)) });
        caricati.set(rel, f.id);
        return f.id;
      };
      const conteggi: Record<string, number> = {};
      for (const e of esiti) {
        const d = decisione(e, perId);
        conteggi[d.stato] = (conteggi[d.stato] ?? 0) + 1;
        if (prova || d.stato === "da_controllare") continue; // errore dell'API: resta com'era, si rifà al prossimo giro
        const orig = righe.find((r) => Number(r.id) === e.id_img)!;
        let corretta: string | null = null;
        const ritagli: string[] = [];
        try {
          if (d.copia === "originale") corretta = orig.drive_file_id;
          else if (d.copia) corretta = await carica(e, d.copia, String(e.id_img));
          for (const [k, rel] of d.ritagli.entries()) ritagli.push(await carica(e, rel, `${e.id_img}#${k + 1}`));
        } catch (err) {
          console.warn(`   ⚠️  ${e.id}: copia corretta non caricata (${err instanceof Error ? err.message : err}): resta da controllare`);
          continue;
        }
        const controllo = { versione: "v4", giro: giorno, fatto: e.fatto ?? [], problemi: e.problemi ?? [], tentativi: e.tentativi ?? null, riusata_da: e.uguale_a ?? null };
        await conn.q(
          `update immagini set stato = $2, drive_file_id_corretta = $3, ritagli_corretti = $4, controllo = $5::jsonb, controllata_il = now()
            where id = $1 and stato = 'da_controllare'`,
          [e.id_img, d.stato, corretta, ritagli.length ? ritagli : null, JSON.stringify(controllo)],
        );
      }
      console.log(`   ${JSON.stringify(conteggi)}${prova ? " (prova: niente scritto su Drive né nel database)" : ""}`);
      if (prova || giro.status !== 0) break;
    }
  } finally {
    await conn.chiudi();
  }
}

/**
 * Avviso a Daniele quando il credito o il conto Anthropic fermano la correzione: notifica sul Mac e segnalazione su
 * GitHub (arriva per email al proprietario del repository), una sola finché resta aperta. Nella prova solo il log.
 */
function avvisaCredito(motivo: string, prova: boolean) {
  const titolo = "Correzione foto ferma: credito o conto API Anthropic";
  const testo = `La correzione automatica delle foto si è fermata (${motivo}) il ${new Date().toLocaleString("it-IT", { timeZone: "Europe/Rome" })}. ` +
    "Le foto non controllate restano «da controllare» e nessuna è andata online: riparte da sola al giro dopo la ricarica del credito.";
  console.error(`⛔ ${titolo}: ${testo}`);
  if (prova) return;
  spawnSync("osascript", ["-e", `display notification "${testo.replace(/"/g, "'")}" with title "Correzione foto"`]);
  try {
    const aperte = execFileSync("gh", ["issue", "list", "--state", "open", "--search", `"${titolo}" in:title`, "--json", "title", "--jq", "length"], { encoding: "utf8" }).trim();
    if (aperte === "0") execFileSync("gh", ["issue", "create", "--title", titolo, "--body", testo], { encoding: "utf8" });
  } catch (err) {
    console.warn(`   ⚠️  segnalazione su GitHub non aperta (${err instanceof Error ? err.message : err})`);
  }
}

/** Resoconto del mattino (08:45): cosa ha fatto la correzione oggi, cosa aspetta Daniele, quanto è costato. */
async function resoconto() {
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    const giorno = oggi();
    const interruttori = leggiInterruttori(await conn.q<{ chiave: string; valore: unknown }>(INTERRUTTORI_SQL));
    const st = await conn.q<{ stato: string; n: number }>(
      `select stato, count(*)::int n from immagini where controllata_il >= (date_trunc('day', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome') group by 1 order by 1`);
    const coda = await conn.q<{ categoria: string; n: number }>(
      `select a.categoria, count(*)::int n from immagini i join aste a on a.id_annuncio = i.id_annuncio
        where i.stato = 'da_controllare' and i.fonte = 'pvp' and a.data_ora_vendita >= now() group by 1 order by 2 desc`);
    const guardare = await conn.q<{ id_annuncio: string; ordine: number; drive_link: string | null; problemi: unknown }>(
      `select id_annuncio, ordine, drive_link, controllo->'problemi' problemi from immagini
        where stato = 'da_guardare' and controllata_il >= now() - interval '1 day' order by id_annuncio, ordine limit 200`);
    const spesa = leggiSpesa();
    // lotti Batch tolti dal registro perché non più leggibili (non esistono più, esiti scaduti): le foto sono tornate in coda
    const fPersi = join(BASE, "lotti_batch_persi.jsonl");
    const persi = (existsSync(fPersi) ? readFileSync(fPersi, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])
      .filter((x: { quando: string }) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date(x.quando)) === giorno);
    let esporta = "non verificata";
    try {
      esporta = execFileSync("gh", ["run", "list", "--workflow", "sito-mattino.yml", "-L", "1", "--json", "conclusion,createdAt", "--jq", ".[0] | \"\\(.conclusion) (\\(.createdAt))\""], { encoding: "utf8" }).trim();
    } catch { /* gh non disponibile: si scrive «non verificata» */ }
    const r = [
      `# Resoconto foto del ${giorno}`, "",
      `- Interruttori: A foto nuove **${interruttori.nuove ? "acceso" : "spento"}**, B ripasso delle gallerie online **${interruttori.ripasso ? "acceso" : "spento"}**`,
      `- Controllate oggi: ${st.map((s) => `${s.stato} ${s.n}`).join(", ") || "nessuna"}`,
      `- Esportazione delle 08:00: ${esporta}`,
      `- Spesa: oggi ${(spesa.giorni[giorno] ?? 0).toFixed(2)} $, questo mese ${spesaMese(spesa, giorno).toFixed(2)} $ (tetto ${num(process.env.FOTO_CORREZIONE_TETTO_MESE, 50)} $ al mese), in tutto ${spesa.totale.toFixed(2)} $`,
      `- In coda: ${coda.map((c) => `${c.categoria} ${c.n}`).join(", ") || "nessuna"}`,
      ...persi.map((x: { lotto: string; foto: number; motivo: string }) => `- ⚠️ Lotto Batch ${x.lotto} non più leggibile (${x.motivo}): tolto dal registro, le sue ${x.foto} foto sono tornate in coda`), "",
      `## Da guardare (${guardare.length})`, "Nessuna va online finché Daniele non decide.", "",
      ...guardare.map((g) => `- [${g.id_annuncio}/${String(g.ordine).padStart(2, "0")}](${g.drive_link ?? ""}) · scheda https://www.asteonlineitalia.it/#asta/${g.id_annuncio} · ${Array.isArray(g.problemi) ? g.problemi.join("; ") : ""}`),
    ].join("\n");
    const locale = join(BASE, giorno, `${giorno}_RESOCONTO_FOTO.md`);
    mkdirSync(join(BASE, giorno), { recursive: true });
    writeFileSync(locale, r + "\n");
    // copia nel Centro progetti su Drive (cartella sincronizzata del Mac), se c'è
    const [centro] = globSync(join(homedir(), "Library/CloudStorage/GoogleDrive-*/Il mio Drive/00_CENTRO_PROGETTI_DANIELE/01_PROGETTI/14_SAAS_ASTE_IMMOBILIARI/03_LAVORI_IN_CORSO"));
    if (centro) {
      mkdirSync(join(centro, "RESOCONTI_FOTO"), { recursive: true });
      copyFileSync(locale, join(centro, "RESOCONTI_FOTO", `${giorno}_RESOCONTO_FOTO.md`));
    }
    console.log(r);
  } finally {
    await conn.chiudi();
  }
}

if (process.argv[1]?.endsWith("correzione-giro.ts")) main().catch((e) => { console.error(e); process.exit(1); });
