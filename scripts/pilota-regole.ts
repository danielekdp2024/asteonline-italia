/** Prova caratteristiche — passo 2: regole sul testo della scheda per le aste in .cache/pilota/aste.json */
import { readFileSync, writeFileSync } from "node:fs";
import { caratteristicheDaTesto } from "../src/normalizza/caratteristiche.js";

const aste = JSON.parse(readFileSync(".cache/pilota/aste.json", "utf8"));
const out: Record<string, unknown> = {};
const conteggi = { vani: 0, camere: 0, bagni: 0, mq: 0, piano: 0 };
for (const a of aste) {
  const testo = [a.descrizione, ...a.beni.map((b: any) => b.descrizione)].filter(Boolean).join(" \n ");
  const r = caratteristicheDaTesto(testo);
  out[a.id_annuncio] = r;
  for (const k of Object.keys(conteggi) as (keyof typeof conteggi)[]) if (r[k] != null) conteggi[k]++;
}
writeFileSync(".cache/pilota/regole.json", JSON.stringify(out, null, 2));
console.log(`Aste: ${aste.length} — trovati dalla scheda:`, conteggi);
