/**
 * Prova del giro della correzione su foto SCELTE (Daniele, 30/12/2026: «seconda prova con foto difficili»).
 * È il giro vero (src/foto/correzione-giro.ts) senza la scelta dalla coda: stessa lista, stesso prova_v4.sh, stessa
 * decisione(); come --prova NON scrive su Drive, nel database o sul sito, e non tocca il conto della spesa del giro.
 * Va copiato e lanciato dentro una copia di main (es. ~/asteonline-italia-prova20), perché importa il codice di main:
 *
 *   npx tsx scripts/controllo-foto/correzione/prova_scelta.mts --gruppo <N> <cartella>
 *       → le prime N foto della coda vera (CODA_SQL, solo A, aste senza foto online), scaricate da Drive in sola lettura,
 *         con gruppo.json. Servono per la scelta con i rivelatori locali (scegli_difficili.py).
 *   npx tsx scripts/controllo-foto/correzione/prova_scelta.mts --nuove <N> <cartella> <usate.txt> [aste_usate.txt]
 *       → come --gruppo, ma solo aste residenziali e solo foto MAI usate nelle prove (id in usate.txt e aste in
 *         aste_usate.txt escluse): scarica le prime N così (Daniele, 31/12/2026, giro 11: «foto mai viste»).
 *         Con NUOVE_LARGO=1 non la coda del giro ma tutte le foto «da controllare» delle aste residenziali in vendita
 *         senza foto online, in ordine casuale fisso (md5 dell'id): la coda dell'1/1/2027 aveva solo 79 foto nuove.
 *   npx tsx scripts/controllo-foto/correzione/prova_scelta.mts --prova <scelte.json> <cartella> [tetto_usd]
 *       → scelte.json: [{"id_img": 123, "categoria_prova": "marchi"}...]; lista.json come il giro, prova_v4.sh, esiti con
 *         decisione() in decisioni.jsonl.
 */
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASTA_IN_VENDITA, connettiPostgres } from "../../../src/db/repo.js";
import { Drive } from "../../../src/storage/drive.js";
import { astePrima } from "../../../src/sito/gallerie-da-rifare.js";
import { leggiFotoEscluse } from "../../../src/sito/foto.js";
import { asteConFotoOnline, CODA_SQL, decisione, nomeFile, type Esito } from "../../../src/foto/correzione.js";

const SITO = process.env.SITO_URL ?? "https://www.asteonlineitalia.it";
const SCRIPT = new URL("./prova_v4.sh", import.meta.url).pathname;
const [modo, arg, dir, tettoS] = process.argv.slice(2);
type Riga = { id: string; id_annuncio: string; ordine: number; drive_file_id: string; provincia: string; categoria: string; vendita: string };

const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
const drive = new Drive();
try {
  await conn.q("set default_transaction_read_only = on"); // solo lettura, per sicurezza
  mkdirSync(join(dir, "originali"), { recursive: true });
  const scarica = async (r: Riga) => {
    const id = `${r.id_annuncio}/${r.id}`;
    const p = join(dir, "originali", `${nomeFile(id)}.jpg`);
    if (!existsSync(p)) writeFileSync(p, await drive.scarica(r.drive_file_id));
    return { id, path: p, id_img: Number(r.id), asta: Number(r.id_annuncio), provincia: r.provincia, categoria: r.categoria, vendita: r.vendita, drive_file_id: r.drive_file_id };
  };
  if (modo === "--gruppo") {
    const risposta = await fetch(`${SITO}/dati/indice.json`, { headers: { "user-agent": "correzione-foto" } });
    const online = asteConFotoOnline(await risposta.json());
    const righe = await conn.q<Riga>(CODA_SQL, [Number(arg), astePrima(), online, true, false]);
    const gruppo = [];
    for (const r of righe) {
      try { gruppo.push(await scarica(r)); } catch (err) { console.warn(`${r.id}: non scaricata (${err instanceof Error ? err.message : err})`); }
    }
    writeFileSync(join(dir, "gruppo.json"), JSON.stringify(gruppo));
    console.log(`${gruppo.length} foto della coda scaricate in ${dir}`);
  } else if (modo === "--nuove") {
    const leggi = (f?: string) => new Set(f && existsSync(f) ? readFileSync(f, "utf8").split(/\s+/).filter(Boolean).map(Number) : []);
    const usate = leggi(tettoS), asteUsate = leggi(process.argv[6]);
    const risposta = await fetch(`${SITO}/dati/indice.json`, { headers: { "user-agent": "correzione-foto" } });
    const online = asteConFotoOnline(await risposta.json());
    const LARGO = `select i.id, i.id_annuncio, i.ordine, i.drive_file_id, coalesce(a.sigla_provincia, 'XX') provincia, a.categoria,
              to_char(a.data_ora_vendita, 'YYYY-MM-DD') vendita
         from immagini i join aste a on a.id_annuncio = i.id_annuncio
        where i.stato = 'da_controllare' and i.fonte = 'pvp' and i.drive_file_id is not null and ${ASTA_IN_VENDITA}
          and a.dettaglio_completo and a.categoria = 'residenziale'
          and a.data_ora_vendita >= (now() at time zone 'Europe/Rome') and not (a.id_annuncio = any($1::bigint[]))
        order by md5(i.id::text)`;
    const righe = (process.env.NUOVE_LARGO === "1" ? await conn.q<Riga>(LARGO, [online]) : await conn.q<Riga>(CODA_SQL, [5000, astePrima(), online, true, false]))
      .filter((r) => r.categoria === "residenziale" && !usate.has(Number(r.id)) && !asteUsate.has(Number(r.id_annuncio)));
    const gruppo = [];
    for (const r of righe.slice(0, Number(arg))) {
      try { gruppo.push(await scarica(r)); } catch (err) { console.warn(`${r.id}: non scaricata (${err instanceof Error ? err.message : err})`); }
    }
    writeFileSync(join(dir, "gruppo.json"), JSON.stringify(gruppo));
    console.log(`${righe.length} foto nuove residenziali nella coda; ${gruppo.length} scaricate in ${dir}`);
  } else if (modo === "--prova") {
    const scelte = JSON.parse(readFileSync(arg, "utf8")) as { id_img: number; categoria_prova: string }[];
    const righe = await conn.q<Riga>(
      `select i.id, i.id_annuncio, i.ordine, i.drive_file_id, coalesce(a.sigla_provincia, 'XX') provincia, a.categoria,
              to_char(a.data_ora_vendita, 'YYYY-MM-DD') vendita
         from immagini i join aste a on a.id_annuncio = i.id_annuncio where i.id = any($1::bigint[]) and i.stato = 'da_controllare'`,
      [scelte.map((s) => s.id_img)],
    );
    // come il giro vero: le foto dell'elenco delle escluse (Google e viste dall'alto) sono «esclusa» senza controllo
    const escluse = leggiFotoEscluse(readFileSync(new URL("../../../elenchi/foto-escluse.txt", import.meta.url), "utf8"));
    const fuori = righe.filter((r) => escluse.has(r.drive_file_id));
    const lista = [];
    for (const r of righe.filter((r) => !escluse.has(r.drive_file_id))) lista.push({ ...(await scarica(r)), gruppo: scelte.find((s) => s.id_img === Number(r.id))!.categoria_prova });
    writeFileSync(join(dir, "lista.json"), JSON.stringify(lista));
    console.log(`${lista.length} foto scelte in lista (${scelte.length} chieste, ${fuori.length} nell'elenco delle escluse)`);
    const t0 = Date.now();
    const giro = spawnSync("zsh", [SCRIPT, dir, String(Number(tettoS || 0.2))], { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, SENZA_FOGLIO: "1" } });
    const sp = existsSync(join(dir, "spesa.json")) ? JSON.parse(readFileSync(join(dir, "spesa.json"), "utf8")).dollari : 0;
    const esiti = (existsSync(join(dir, "esiti.jsonl")) ? readFileSync(join(dir, "esiti.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []) as (Esito & { id: string })[];
    const perId = new Map(esiti.map((e) => [e.id, e]));
    const conteggi: Record<string, number> = {};
    const righeD = esiti.map((e) => {
      const d = decisione(e, perId);
      conteggi[d.stato] = (conteggi[d.stato] ?? 0) + 1;
      return JSON.stringify({ id: e.id, ...d });
    });
    for (const r of fuori) {
      conteggi.esclusa = (conteggi.esclusa ?? 0) + 1;
      righeD.push(JSON.stringify({ id: `${r.id_annuncio}/${r.id}`, stato: "esclusa", copia: null, ritagli: [], motivo: "elenchi/foto-escluse.txt",
        gruppo: scelte.find((s) => s.id_img === Number(r.id))!.categoria_prova }));
    }
    writeFileSync(join(dir, "decisioni.jsonl"), righeD.join("\n") + "\n");
    console.log(`📦 ${lista.length} foto, ${esiti.length} esiti, ${sp.toFixed(4)} $, ${Math.round((Date.now() - t0) / 1000)} s (uscita ${giro.status})`);
    console.log(`   ${JSON.stringify(conteggi)} (prova: niente scritto su Drive né nel database)`);
  } else {
    throw new Error("uso: --gruppo <N> <cartella>, --nuove <N> <cartella> <usate.txt> [aste_usate.txt] oppure --prova <scelte.json> <cartella> [tetto]");
  }
} finally {
  await conn.chiudi();
}
