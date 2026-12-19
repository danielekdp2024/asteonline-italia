/**
 * ARCHIVIO INTERNO DEI PORTALI (Daniele, 19/12/2026) — comando unico.
 * Foto di astalegale.net, Aste Giudiziarie e Fallco: solo uso interno, mai sul sito/PDF/mail/Aruba, mai in Supabase.
 *
 *   npm run archivio -- stato
 *   npm run archivio -- autorizzazione <portale> in_attesa|concessa|negata ["nota"] [--data AAAA-MM-GG]
 *   npm run archivio -- accendi <portale> "motivo"        (Aste Giudiziarie e Fallco; astalegale: npm run portale)
 *   npm run archivio -- spegni <portale> "motivo"
 *   npm run archivio -- salva <portale> [--limite N] [--minuti M] [--ids file.json] [--disco cartella] [--prova] [--uscita file.json]
 *                                                          (astalegale: npm run foto:astalegale, serve il Chrome PRO)
 *   npm run archivio -- importa <portale> [--vero]        righe già in Supabase (giri fino al 17/12) → archivio;
 *                                                          senza --vero conta e basta; MAI scritture su Supabase
 *   npm run archivio -- cancella <portale>                tutto ciò che viene dal portale: database locale + cartella
 *                                                          Drive (nel cestino); chiede conferma scrivendo il nome
 * Portali: astalegale.net, astegiudiziarie.it, fallcoaste.it.
 *
 * Uscita di «salva»: 0 finito o fermo per regola, 2 blocco (portale spento, avviso a Daniele), 4 giro già in corso, 1 errore.
 */
import "dotenv/config";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { connettiPostgres, Repo } from "./db/repo.js";
import { CARTELLA_ARCHIVIO, DestinazioneDisco, DestinazioneDrive, notifica, RX_SCHEDA, type Destinazione } from "./archivio/archivio.js";
import { Cortesia, FermoRegola } from "./archivio/cortesia.js";
import { ArchivioDb, ePortale, PORTALI, type Portale, type StatoAutorizzazione } from "./archivio/db.js";
import { Bloccato, salvaAstaHttp, type EsitoAsta } from "./archivio/portali-http.js";

const arg = process.argv.slice(2);
const valore = (n: string) => {
  const i = arg.indexOf(n);
  return i >= 0 ? arg[i + 1] : undefined;
};
const CON_VALORE = new Set(["--limite", "--minuti", "--ids", "--disco", "--uscita", "--data"]);
const posizionali = arg.filter((x, i) => !x.startsWith("--") && !(i > 0 && CON_VALORE.has(arg[i - 1])));

function portaleDa(x: string | undefined): Portale {
  if (!x || !ePortale(x)) throw new Error(`portale «${x ?? ""}»: usa ${PORTALI.join(", ")}`);
  return x;
}
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

function stato(db: ArchivioDb) {
  console.log(`🗄️  Archivio interno dei portali — NON PUBBLICARE (database ${db.percorso}, Drive «${CARTELLA_ARCHIVIO}»)`);
  for (const p of PORTALI) {
    const r = db.portale(p);
    const a = db.autorizzazione(p);
    const c = db.conteggi(p);
    console.log(`\n${p}: autorizzazione ${a.stato.toUpperCase()}${a.data_richiesta ? ` (richiesta del ${a.data_richiesta})` : " (data della richiesta non registrata)"}${a.nota ? ` — ${a.nota}` : ""}`);
    if (p === "astalegale.net") console.log("   interruttore, tetto 8.000 e precedenza clienti: nel turno comune (npm run portale -- stato astalegale.net)");
    else console.log(`   ${r.acceso ? "🟢 ACCESO" : "🔴 SPENTO"} — ${r.motivo ?? ""}; pausa ${r.pausa_s} s, tetto ${r.tetto_giorno ?? "nessuno"} al giorno` +
      `${r.fermo_da ? `, niente fra ${r.fermo_da} e ${r.fermo_a}` : ""}; richieste oggi ${r.giorno === new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date()) ? r.richieste_giorno : 0}`);
    console.log(`   archivio: ${c.aste} aste, ${c.foto} foto (${c.piccole} piccole), ${c.planimetrie} planimetrie, ${c.perizie} perizie, ${mb(c.byte)}`);
  }
}

async function cancella(db: ArchivioDb, p: Portale) {
  const c = db.conteggi(p);
  console.log(`⚠️  CANCELLAZIONE di tutto ciò che viene da ${p}:`);
  console.log(`   ${c.aste} aste, ${c.file} file (${c.foto} foto, ${c.planimetrie} planimetrie, ${c.perizie} perizie), ${mb(c.byte)}`);
  console.log(`   - database locale: righe dei file e delle visite di ${p}`);
  console.log(`   - Drive: la cartella «${CARTELLA_ARCHIVIO}/${p}» va nel cestino (si elimina per sempre dopo 30 giorni)`);
  if (!process.stdin.isTTY) throw new Error("la cancellazione chiede conferma: lanciala dal Terminale");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const risposta = (await rl.question(`Per confermare scrivi il nome del portale (${p}), altrimenti premi Invio: `)).trim();
  rl.close();
  if (risposta !== p) {
    console.log("Annullato: niente è stato cancellato.");
    return;
  }
  db.spegni(p, "cancellazione dall'archivio");
  const drive = await new DestinazioneDrive().togliPortale(p);
  const r = db.cancellaPortale(p);
  db.evento(p, "cancellazione", `${r.file} file e ${r.visite} visite tolti dal database locale; ${drive}`);
  console.log(`✅ ${p}: ${r.file} file e ${r.visite} visite tolti dal database locale; ${drive}.`);
}

/** Righe già in Supabase (giri fino al 17/12) → archivio: si copiano le righe e si spostano i file su Drive. */
async function importa(db: ArchivioDb, p: Portale, vero: boolean) {
  const fonte = p === "fallcoaste.it" ? "fallco" : p === "astegiudiziarie.it" ? "astegiudiziarie" : "astalegale";
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    const foto = await conn.q<{ id_annuncio: string; ordine: number; url_pvp: string; drive_file_id: string; drive_link: string | null; sigla_provincia: string | null }>(
      `select i.id_annuncio, i.ordine, i.url_pvp, i.drive_file_id, i.drive_link, a.sigla_provincia from immagini i join aste a using (id_annuncio)
       where i.fonte = $1 and i.drive_file_id is not null order by i.id_annuncio, i.ordine`, [fonte]);
    const perizie = await conn.q<{ id_annuncio: string; id_allegato: string; link_pvp: string; drive_file_id: string; drive_link: string | null; sha256: string | null; dimensione: number | null; sigla_provincia: string | null }>(
      `select l.id_annuncio, l.id_allegato, l.link_pvp, l.drive_file_id, l.drive_link, l.sha256, l.dimensione, a.sigla_provincia from allegati l join aste a using (id_annuncio)
       where l.fonte = $1 and l.drive_file_id is not null and l.drive_file_id <> 'non-disponibile'`, [fonte]);
    console.log(`📥 ${p}: in Supabase ${foto.length} foto di ${new Set(foto.map((x) => x.id_annuncio)).size} aste e ${perizie.length} perizie/allegati.`);
    if (!vero) {
      console.log("   Solo conteggio (aggiungi --vero per copiarle nell'archivio e spostare i file su Drive). Supabase non si tocca mai qui.");
      return;
    }
    const dest = new DestinazioneDrive();
    const conto = { spostati: 0, gia: 0, errori: 0 };
    let diFila = 0;
    const totale = foto.length + perizie.length;
    // un file alla volta; un errore su un file non ferma il resto (20 di fila sì); rilanciabile: chi è già al suo posto si salta
    const sposta = async (id: string, parti: string[], riga: Parameters<ArchivioDb["salvaFile"]>[0]) => {
      try {
        (await dest.sposta(id, parti)) ? conto.spostati++ : conto.gia++;
        db.salvaFile(riga);
        diFila = 0;
      } catch (e) {
        conto.errori++;
        db.evento(p, "importazione-errore", `${id}: ${e instanceof Error ? e.message : e}`.slice(0, 300));
        if (++diFila >= 20) throw new Error(`20 errori di fila (ultimo: ${e instanceof Error ? e.message : e})`);
      }
      const n = conto.spostati + conto.gia + conto.errori;
      if (n % 250 === 0) console.log(`   ${n}/${totale} (spostati ${conto.spostati}, già a posto ${conto.gia}, errori ${conto.errori})`);
    };
    for (const f of foto) {
      await sposta(f.drive_file_id, [p, f.sigla_provincia || "ND", String(f.id_annuncio)], { portale: p, id_annuncio: Number(f.id_annuncio), url: f.url_pvp, tipo: "foto",
        formato: "?", ordine: f.ordine, piccola: false, byte: 0, sha256: "", drive_id: f.drive_file_id, drive_link: f.drive_link, origine: "importata da Supabase (giri fino al 17/12)" });
    }
    for (const l of perizie) {
      await sposta(l.drive_file_id, [p, l.sigla_provincia || "ND", String(l.id_annuncio)], { portale: p, id_annuncio: Number(l.id_annuncio), url: l.link_pvp, tipo: "perizia",
        formato: "pdf", ordine: 200, piccola: false, byte: l.dimensione ?? 0, sha256: l.sha256 ?? "", drive_id: l.drive_file_id, drive_link: l.drive_link,
        origine: "importata da Supabase (giri fino al 17/12)" });
    }
    console.log(`   fine: spostati ${conto.spostati}, già a posto ${conto.gia}, errori ${conto.errori}`);
    db.evento(p, "importazione", `${foto.length} foto e ${perizie.length} perizie da Supabase; file spostati nella cartella dell'archivio`);
    console.log(`✅ ${p}: ${foto.length} foto e ${perizie.length} perizie nell'archivio. Le righe in Supabase restano: si tolgono solo con l'ok di Daniele.`);
  } finally {
    await conn.chiudi();
  }
}

function prendiLucchetto(p: Portale): string | null {
  mkdirSync(".cache", { recursive: true });
  const f = `.cache/archivio-${p}.lock`;
  if (existsSync(f)) {
    const pid = Number(readFileSync(f, "utf8"));
    try {
      process.kill(pid, 0);
      return null;
    } catch {}
  }
  writeFileSync(f, String(process.pid));
  return f;
}

async function salva(db: ArchivioDb, p: Portale): Promise<number> {
  if (p === "astalegale.net") throw new Error("astalegale si legge con il Chrome PRO: npm run foto:astalegale (salva nello stesso archivio)");
  const prova = arg.includes("--prova");
  const limite = Number(valore("--limite") ?? 50);
  const minuti = Number(valore("--minuti") ?? 120);
  const disco = valore("--disco");
  const uscita = valore("--uscita");
  const cortesia = new Cortesia(db, p);
  const l = cortesia.puo();
  if (!l.puo) {
    console.log(`⏸️  ${p}: ${l.motivo} (richieste oggi ${l.richieste}${l.tetto != null ? ` su ${l.tetto}` : ""}). Niente da fare ora.`);
    return 0;
  }
  const lucchetto = prendiLucchetto(p);
  if (!lucchetto) {
    console.log(`⏸️  Un altro giro su ${p} è già in corso: esco.`);
    return 4;
  }
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  const righe: (EsitoAsta & { id: number; url: string; regione: string | null })[] = [];
  let codice = 0;
  let fermo = "";
  try {
    const ids = valore("--ids") ? (JSON.parse(readFileSync(valore("--ids")!, "utf8")) as number[]) : undefined;
    const fatte = ids ? new Set<number>() : db.asteFatte(p);
    const aste = (await new Repo(conn.q).astePerArchivio(RX_SCHEDA[p], ids)).filter((a) => !fatte.has(a.id)).slice(0, limite);
    const dest: Destinazione | null = prova ? null : disco ? new DestinazioneDisco(disco) : new DestinazioneDrive();
    if (dest) await dest.verifica();
    console.log(`🗄️  ${p} → ${dest ? dest.descrizione : "prova, sola lettura (conta le foto)"}: ${aste.length} aste senza foto PVP da fare`);
    const fine = Date.now() + minuti * 60_000;
    let erroriDiFila = 0;
    for (const a of aste) {
      if (Date.now() > fine) {
        fermo = `tempo finito (${minuti} min)`;
        break;
      }
      try {
        const e = await salvaAstaHttp(p, { id: a.id, url: a.url, provincia: a.sigla_provincia }, { db, dest, cortesia });
        righe.push({ ...e, id: a.id, url: a.url, regione: a.regione });
        if (!prova) db.segnaVisita({ portale: p, id_annuncio: a.id, url: a.url, esito: e.esito, foto: e.salvati.length, piccole: e.salvati.filter((s) => s.piccola).length, planimetrie: 0 });
        const w = e.salvati.map((s) => s.larghezza ?? 0).filter(Boolean);
        console.log(`   asta ${a.id}${a.regione ? ` (${a.regione})` : ""}: ${e.esito}, ${prova ? e.dichiarate + " foto in galleria" : `${e.salvati.length} foto salvate su ${e.dichiarate}`}` +
          `${e.salvati.some((s) => s.piccola) ? ` (${e.salvati.filter((s) => s.piccola).length} piccole)` : ""}${w.length ? `, larghezza ${Math.min(...w)}–${Math.max(...w)} px` : ""}` +
          `${e.saltati.length ? `, saltati ${e.saltati.length}` : ""}, richieste ${e.richieste}`);
        erroriDiFila = 0;
      } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        if (err instanceof FermoRegola) {
          fermo = m;
          break;
        }
        if (err instanceof Bloccato) {
          db.spegni(p, `automatico: blocco (archivio) — ${m}`);
          await notifica(`${p} spento: ${m}. Lo riaccende solo Daniele.`);
          console.warn(`⛔ ${p}: ${m}. Portale SPENTO finché Daniele non lo riaccende.`);
          codice = 2;
          fermo = "BLOCCO";
          break;
        }
        console.warn(`   ⚠️  asta ${a.id}: ${m}`);
        if (!prova) db.segnaVisita({ portale: p, id_annuncio: a.id, url: a.url, esito: "errore", foto: 0, piccole: 0, planimetrie: 0 });
        righe.push({ esito: "senza_foto", dichiarate: 0, salvati: [], saltati: [{ u: a.url, motivo: m }], richieste: 0, id: a.id, url: a.url, regione: a.regione });
        if (++erroriDiFila >= 3) {
          fermo = "3 errori di fila";
          break;
        }
      }
    }
    const w = righe.flatMap((r) => r.salvati.map((s) => s.larghezza ?? 0)).filter(Boolean).sort((x, y) => x - y);
    const l2 = cortesia.puo();
    console.log(`✅ ${p}: ${righe.length} aste, ${righe.filter((r) => r.esito === "con_foto").length} con foto, ` +
      `${righe.reduce((s, r) => s + r.salvati.length, 0)} foto salvate (${righe.reduce((s, r) => s + r.salvati.filter((x) => x.piccola).length, 0)} piccole), ` +
      `${righe.reduce((s, r) => s + r.richieste, 0)} richieste (oggi ${l2.richieste}${l2.tetto != null ? ` su ${l2.tetto}` : ""})` +
      `${w.length ? `; larghezza min ${w[0]}, mediana ${w[Math.floor(w.length / 2)]}, max ${w[w.length - 1]} px` : ""}${fermo ? ` — fermo: ${fermo}` : ""}`);
    return codice;
  } finally {
    if (uscita) writeFileSync(uscita, JSON.stringify(righe, null, 1));
    await conn.chiudi();
    try {
      unlinkSync(lucchetto);
    } catch {}
  }
}

async function main(): Promise<number> {
  const [cmd, a1, a2, a3] = posizionali;
  const db = new ArchivioDb();
  try {
    switch (cmd) {
      case "stato":
        stato(db);
        return 0;
      case "autorizzazione": {
        const p = portaleDa(a1);
        if (!["in_attesa", "concessa", "negata"].includes(a2 ?? "")) throw new Error("stato: in_attesa | concessa | negata");
        db.segnaAutorizzazione(p, a2 as StatoAutorizzazione, valore("--data") ?? null, a3 ?? null);
        console.log(`✅ ${p}: autorizzazione ${a2}${a2 === "negata" ? " — portale SPENTO; per togliere i file: npm run archivio -- cancella " + p : ""}`);
        return 0;
      }
      case "accendi":
      case "spegni": {
        const p = portaleDa(a1);
        if (p === "astalegale.net") throw new Error("astalegale: npm run portale -- " + cmd + " astalegale.net \"motivo\" (turno comune con il servizio)");
        if (!a2) throw new Error("serve un motivo tra virgolette");
        cmd === "accendi" ? db.accendi(p, a2) : db.spegni(p, a2);
        console.log(`${cmd === "accendi" ? "🟢" : "🔴"} ${p}: ${cmd === "accendi" ? "acceso" : "spento"} — ${a2}`);
        return 0;
      }
      case "salva":
        return await salva(db, portaleDa(a1));
      case "importa":
        await importa(db, portaleDa(a1), arg.includes("--vero"));
        return 0;
      case "cancella":
        await cancella(db, portaleDa(a1));
        return 0;
      default:
        console.log(readFileSync(new URL(import.meta.url)).toString().split("\n").slice(1, 18).join("\n").replace(/^ \*/gm, ""));
        return 1;
    }
  } finally {
    db.chiudi();
  }
}

main().then(
  (c) => process.exit(c),
  (e) => {
    console.error(`❌ ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  },
);
