/**
 * Conteggio, in sola lettura, delle foto che l'estrazione della #134 (src/foto/estrai.ts) tirerebbe fuori da un
 * campione di PDF di foto (Daniele, 29/12/2026). Nessuna scrittura su Drive, database o sito: legge i PDF
 * dall'archivio sincronizzato e scrive un riepilogo JSON.
 * Uso: tsx conta_pdf_foto.mts <campione.json [{asta,cat,nome,file}]> <uscita.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { estraiFoto } from "../../../src/foto/estrai.js";

const [campione, uscita] = process.argv.slice(2);
const voci = JSON.parse(readFileSync(campione, "utf8")) as { asta: string; cat: string; nome: string; file: string }[];
const out = [];
for (const v of voci) {
  const t0 = Date.now();
  try {
    const f = await estraiFoto(v.nome, readFileSync(v.file));
    const buone = f.filter((x) => !x.scarto);
    out.push({ ...v, estratte: f.length, buone: buone.length, da_verificare: buone.filter((x) => x.daVerificare).length,
      pagine: new Set(f.map((x) => x.pagina)).size, scarti: f.filter((x) => x.scarto).map((x) => x.scarto), secondi: (Date.now() - t0) / 1000 });
  } catch (e) {
    out.push({ ...v, errore: String(e instanceof Error ? e.message : e), secondi: (Date.now() - t0) / 1000 });
  }
  const u = out.at(-1)!;
  console.log(v.asta, v.cat, "buone" in u ? `${u.buone} foto buone su ${u.estratte}` : `errore ${u.errore}`, `${u.secondi}s`);
}
writeFileSync(uscita, JSON.stringify(out, null, 1));
