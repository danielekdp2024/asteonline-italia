/**
 * Elenco delle aste con una planimetria pulita pronta per la Scheda Analisi (Daniele, 21/12/2026), per la voce
 * «Planimetria» della pagina dell'asta. Gira sul Mac mini, dove stanno le planimetrie pulite.
 *
 * «Sì» solo se il servizio che crea il PDF la troverebbe davvero (stessa regola di servizio/planimetrie.py):
 *   pulite/<pvp|astalegale.net>/<PROV>/<asta>/planimetria-N_sK.jpg, JPEG vero, prima pvp poi astalegale;
 * e solo se il controllo l'ha approvata:
 *   - pvp: la pagina è nell'elenco «file» di una riga «pulita» di registro_planimetrie_pvp.tsv;
 *   - astalegale.net: la riga di registro_pulizia.tsv di planimetria-N.pdf è «pulita».
 * Nel database va solo il numero dell'asta (tabella planimetrie_pronte, migrazione 0030), mai file o provenienza.
 * L'insieme si riscrive per intero: una planimetria tolta torna «no» al giro dopo.
 *
 * Uso (sul Mac mini):
 *   tsx src/sito/planimetrie-pronte.ts            → solo conteggio, non scrive niente
 *   tsx src/sito/planimetrie-pronte.ts --scrivi   → riscrive planimetrie_pronte
 */
import "dotenv/config";
import { existsSync, readdirSync, readFileSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Query } from "../db/repo.js";

export const RADICE = process.env.PULITE_DIR || join(homedir(), "Library/Application Support/AstePulizia/pulite");
const PORTALI = ["pvp", "astalegale.net"] as const;
const PAGINA = /^planimetria-(\d+)_s(\d+)\.jpg$/;
const BUDGET = 330 * 1024; // come servizio/planimetrie.py: una pagina sopra il budget non entra nel PDF

/** Righe di un registro TSV. Mancante: [] solo se `facoltativo`, altrimenti errore (mai un elenco vuoto per sbaglio). */
function righe(file: string, facoltativo = false): Record<string, string>[] {
  if (!existsSync(file)) {
    if (facoltativo) return [];
    throw new Error(`registro mancante: ${file}`);
  }
  const [testa, ...resto] = readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  const campi = (testa || "").split("\t");
  if (!campi.includes("esito")) throw new Error(`registro illeggibile: ${file}`);
  return resto.map((r) => Object.fromEntries(r.split("\t").map((v, i) => [campi[i], v])));
}

function eJpeg(f: string): boolean {
  try {
    const fd = openSync(f, "r");
    const b = Buffer.alloc(2);
    readSync(fd, b, 0, 2, 0);
    closeSync(fd);
    return b[0] === 0xff && b[1] === 0xd8;
  } catch {
    return false;
  }
}

/** Pagine approvate dal controllo, come percorsi relativi a `radice` (es. «pvp/LT/4656821/planimetria-1_s1.jpg»). */
export function approvate(radice: string): Set<string> {
  const ok = new Set<string>();
  for (const r of righe(join(radice, "registro_planimetrie_pvp.tsv"), true))
    if (r.esito === "pulita") for (const f of (r.file || "").split(" ").filter(Boolean)) ok.add(f);
  for (const r of righe(join(radice, "registro_pulizia.tsv"))) {
    if (r.portale !== "astalegale.net" || r.tipo !== "planimetria" || r.esito !== "pulita" || !r.pulito) continue;
    ok.add(r.pulito.replace(/\.pdf$/i, "_s*")); // tutte le pagine _sK di quella planimetria
  }
  return ok;
}

function approvata(rel: string, ok: Set<string>): boolean {
  return ok.has(rel) || ok.has(rel.replace(/_s\d+\.jpg$/, "_s*"));
}

/**
 * Numeri delle aste per cui il servizio metterebbe davvero almeno una pagina nel PDF, con la sua stessa regola
 * (servizio/planimetrie.py, #64): si guarda prima pvp, e se lì l'asta ha pagine si usa solo pvp (astalegale mai insieme);
 * della prima pagina in ordine serve un JPEG vero entro il budget. In più la pagina deve essere approvata nel registro.
 * Cartella delle pulite o registro della pulizia mancanti o illeggibili: ERRORE, così la tabella non si svuota per sbaglio.
 */
export function astePronte(radice = RADICE): Set<string> {
  if (!existsSync(radice) || !statSync(radice).isDirectory()) throw new Error(`cartella delle pulite mancante: ${radice}`);
  const ok = approvate(radice);
  const pagine = new Map<string, { portale: string; pagine: [number, number, string][] }>();
  for (const portale of PORTALI) {
    const base = join(radice, portale);
    if (!existsSync(base)) continue;
    for (const p of readdirSync(base)) {
      if (!statSync(join(base, p)).isDirectory()) continue;
      for (const asta of readdirSync(join(base, p))) {
        if (!/^\d+$/.test(asta) || !statSync(join(base, p, asta)).isDirectory()) continue;
        const prima = pagine.get(asta);
        if (prima && prima.portale !== portale) continue; // pvp ha già pagine: astalegale non conta
        for (const f of readdirSync(join(base, p, asta))) {
          const m = PAGINA.exec(f);
          if (!m) continue;
          const e = pagine.get(asta) ?? { portale, pagine: [] };
          e.pagine.push([+m[1], +m[2], `${portale}/${p}/${asta}/${f}`]);
          pagine.set(asta, e);
        }
      }
    }
  }
  const aste = new Set<string>();
  for (const [asta, { pagine: pp }] of pagine) {
    pp.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    // il servizio prende le pagine in ordine e si ferma alla prima oltre il budget: conta la prima JPEG valida
    const prima = pp.find(([, , rel]) => eJpeg(join(radice, rel))); // il servizio salta i file che non sono JPEG
    if (prima && statSync(join(radice, prima[2])).size <= BUDGET && approvata(prima[2], ok)) aste.add(asta);
  }
  return aste;
}

/** Riscrive planimetrie_pronte con esattamente queste aste, in una transazione. */
export async function scrivi(q: Query, aste: Set<string>): Promise<{ aggiunte: number; tolte: number; totale: number }> {
  const ids = [...aste];
  await q("begin");
  try {
    const tolte = await q(`delete from planimetrie_pronte where not (id_annuncio = any($1::bigint[])) returning 1`, [ids]);
    const aggiunte = await q(
      `insert into planimetrie_pronte (id_annuncio) select unnest($1::bigint[]) on conflict (id_annuncio) do nothing returning 1`,
      [ids],
    );
    await q("commit");
    return { aggiunte: aggiunte.length, tolte: tolte.length, totale: ids.length };
  } catch (e) {
    await q("rollback");
    throw e;
  }
}

if (process.argv[1]?.endsWith("planimetrie-pronte.ts")) {
  const aste = astePronte(); // in errore si ferma qui: la tabella resta com'era
  console.log(`📐 aste con planimetria pronta: ${aste.size}`);
  if (process.argv.includes("--scrivi")) {
    const { connettiPostgres } = await import("../db/repo.js");
    const conn = await connettiPostgres(process.env.DATABASE_URL!);
    try {
      const r = await scrivi(conn.q, aste);
      console.log(`   planimetrie_pronte: ${r.totale} aste (aggiunte ${r.aggiunte}, tolte ${r.tolte})`);
    } finally {
      await conn.chiudi();
    }
  } else console.log("   solo conteggio: niente scritto (con --scrivi riscrive planimetrie_pronte)");
}
