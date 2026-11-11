/**
 * Prova caratteristiche — passo 3: per ogni asta prepara il testo da far leggere all'AI.
 * Tiene le pagine delle perizie che parlano dell'immobile (vani, superfici, piano, occupazione,
 * abusi, spese…) fino a ~60.000 caratteri, e misura testo totale vs testo tenuto.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";

const PAROLE = /\b(vani|vano|camer[ae]|stanz[ae]|bagn[io]|soggiorno|cucina|superficie|mq|m2|metri quadr|piano|ascensore|occupat|liber[oa]|locat|abus|difformit|sanabil|condon|condomin|spese|classe energetica|APE|anno di costruzione|stato di manutenzione|consistenza|catast)/gi;
const MAX = 60_000;
const base = ".cache/pilota";
const stat: any[] = [];
for (const id of readdirSync(base).filter((d) => /^\d+$/.test(d))) {
  const txt = readdirSync(`${base}/${id}`).filter((f) => f.endsWith(".pdf.txt"));
  let totale = 0;
  const pagine: { testo: string; punti: number; ordine: number }[] = [];
  let ordine = 0;
  for (const f of txt) {
    for (const p of readFileSync(`${base}/${id}/${f}`, "utf8").split("\f")) {
      totale += p.length;
      const punti = (p.match(PAROLE) ?? []).length;
      if (p.trim()) pagine.push({ testo: p, punti, ordine: ordine++ });
    }
  }
  // le pagine più ricche di parole chiave, poi rimesse nell'ordine originale
  const scelte: typeof pagine = [];
  let usati = 0;
  for (const p of [...pagine].sort((a, b) => b.punti - a.punti)) {
    if (p.punti < 3 || usati + p.testo.length > MAX) continue;
    scelte.push(p);
    usati += p.testo.length;
  }
  scelte.sort((a, b) => a.ordine - b.ordine);
  writeFileSync(`${base}/${id}/estratto.txt`, scelte.map((p) => p.testo).join("\n\n--- pagina ---\n\n"));
  stat.push({ id, perizie: txt.length, caratteriTotali: totale, caratteriTenuti: usati, pagine: pagine.length, pagineTenute: scelte.length });
}
writeFileSync(`${base}/preparazione.json`, JSON.stringify(stat, null, 2));
const somma = (k: string) => stat.reduce((a, s) => a + s[k], 0);
console.log(`aste ${stat.length}, caratteri totali ${somma("caratteriTotali")}, tenuti ${somma("caratteriTenuti")}, pagine ${somma("pagine")} → ${somma("pagineTenute")}`);
