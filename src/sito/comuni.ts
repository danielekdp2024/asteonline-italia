/**
 * Elenco dei comuni per il campo «Zona» del sito (Daniele, 10/12): sito/assets/comuni.json, file statico, niente servizi esterni.
 * Fonte: tabelle comuni / province / regioni del database (anagrafica del PVP, codici ISTAT). Sola lettura.
 *   npm run sito:comuni
 * Formato compatto: { p: { VT: ["Viterbo", "Lazio"], … }, c: [["Viterbo", "VT", 1], ["Tivoli", "RM", 0], …], t: ["Viterbo", …] }
 * t = tribunali, scritti come nelle schede delle aste (per il campo «Tribunale» di «Conosco la procedura»).
 * Il terzo campo vale 1 per i capoluoghi di provincia.
 */
import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { connettiPostgres } from "../db/repo.js";
import { cittaTribunale } from "./dati.js";

const USCITA = fileURLToPath(new URL("../../sito/assets/comuni.json", import.meta.url));

/** Capoluoghi che il nome della provincia non dice (province con più capoluoghi o nome diverso). «-» è la sigla che il PVP usa per il Sud Sardegna. */
const CAPOLUOGHI_EXTRA: Record<string, string[]> = {
  BT: ["Barletta", "Andria", "Trani"], FC: ["Forlì", "Cesena"], PU: ["Pesaro", "Urbino"], MS: ["Massa", "Carrara"],
  VB: ["Verbania"], SU: ["Carbonia"], "-": ["Carbonia"], MB: ["Monza"], AO: ["Aosta"], BZ: ["Bolzano", "Bolzano/Bozen"], RE: ["Reggio nell'Emilia"],
  RC: ["Reggio di Calabria"], VS: ["Sanluri", "Villacidro"], CI: ["Carbonia", "Iglesias"], OT: ["Olbia", "Tempio Pausania"], OG: ["Lanusei", "Tortolì"],
};

export function chiave(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function capoluoghi(province: { sigla: string; nome: string }[], comuni: { nome: string; sigla: string }[]): Set<string> {
  const cap = new Set<string>();
  for (const p of province) {
    const extra = (CAPOLUOGHI_EXTRA[p.sigla] ?? []).map(chiave);
    const kp = chiave(p.nome);
    for (const c of comuni.filter((x) => x.sigla === p.sigla)) {
      const kc = chiave(c.nome);
      if (extra.includes(kc) || kc === kp) cap.add(`${c.sigla}|${c.nome}`);
    }
  }
  return cap;
}

async function main() {
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    const province = await conn.q<{ sigla: string; nome: string; regione: string }>(
      "select p.sigla, p.nome, r.nome as regione from province p join regioni r using (cod_regione) order by p.sigla");
    const comuni = await conn.q<{ nome: string; sigla: string }>(
      "select nome, sigla_provincia as sigla from comuni where sigla_provincia is not null order by nome");
    const cap = capoluoghi(province, comuni);
    const trib = await conn.q<{ tribunale: string }>("select distinct tribunale from aste where tribunale is not null");
    const tribunali = [...new Set(trib.map((r) => cittaTribunale(r.tribunale)).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "it"));
    const senza = province.filter((p) => !comuni.some((c) => c.sigla === p.sigla && cap.has(`${c.sigla}|${c.nome}`)));
    const out = {
      p: Object.fromEntries(province.map((p) => [p.sigla, [p.nome, p.regione]])),
      c: comuni.map((c) => [c.nome, c.sigla, cap.has(`${c.sigla}|${c.nome}`) ? 1 : 0]),
      t: tribunali,
    };
    await writeFile(USCITA, JSON.stringify(out));
    console.log(`comuni: ${comuni.length}, province: ${province.length}, capoluoghi: ${cap.size}, tribunali: ${tribunali.length}`);
    if (senza.length) console.log("province senza capoluogo riconosciuto:", senza.map((p) => `${p.sigla} ${p.nome}`).join(", "));
  } finally {
    await conn.chiudi();
  }
}

if (process.argv[1]?.endsWith("comuni.ts")) main();
