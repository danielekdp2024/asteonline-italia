/**
 * Ripasso delle foto già online (Daniele, 28/12/2026, punto 8): le gallerie pubblicate prima della correzione
 * automatica si rifanno con le sole copie corrette approvate. Lo lancia l'esportazione del mattino (sito-mattino.yml),
 * solo a correzione accesa.
 *
 * Un'asta è pronta quando nessuna delle sue prime 12 foto PVP è più «da_controllare» e non è già in gallerie_corrette.
 * Ordine: prima le 57 aste con immagini Google già online e le 6 con foto uscite il 28/12 senza controllo (ELENCHI_ASTE_PRIMA), poi gli appartamenti con la vendita più
 * vicina, poi il resto, terreni per ultimi.
 *   tsx src/sito/gallerie-da-rifare.ts --scrivi <elenco.txt> [--quante N]  → elenco per l'esportazione --rifai (sola lettura)
 *   tsx src/sito/gallerie-da-rifare.ts --segna <rifatte.txt>               → le aste rifatte entrano in gallerie_corrette
 *   tsx src/sito/gallerie-da-rifare.ts --conta                             → solo conteggi delle 57 aste (sola lettura)
 * Tra i due passi l'esportazione (--rifai) mette le copie approvate al posto delle foto vecchie, che si tolgono solo
 * dopo il caricamento delle nuove; in rifatte.txt le sole aste riuscite (o rimaste senza foto, se nessuna è approvata).
 */
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { ASTA_IN_VENDITA, connettiPostgres } from "../db/repo.js";
import { ELENCHI_ASTE_PRIMA, FOTO_DA_CONTROLLARE_PER_ASTA } from "../foto/correzione.js";
import { leggiElenco } from "./togli-foto-esterne.js";

export const PRONTE_SQL = `
  select a.id_annuncio from aste a
   where ${ASTA_IN_VENDITA} and a.dettaglio_completo and a.categoria not in ('beni_mobili', 'crediti_societa')
     and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     and not exists (select 1 from gallerie_corrette g where g.id_annuncio = a.id_annuncio)
     and exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.fonte = 'pvp' and i.drive_file_id is not null)
     and not exists (
       select 1 from (select i.stato from immagini i where i.id_annuncio = a.id_annuncio and i.fonte = 'pvp' and i.drive_file_id is not null
                       order by i.ordine limit ${FOTO_DA_CONTROLLARE_PER_ASTA}) p
                    where p.stato is null or p.stato not in ('approvata', 'da_guardare', 'esclusa'))
   order by (a.id_annuncio = any($2::bigint[])) desc,
            case a.categoria when 'residenziale' then 0 when 'terreni' then 2 else 1 end, a.data_ora_vendita
   limit $1`;

export const astePrima = () => [
  ...new Set(ELENCHI_ASTE_PRIMA.flatMap((f) => leggiElenco(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8")))),
];

/** Conteggi delle aste di ELENCHI_ASTE_PRIMA (sola lettura): foto, quante escluse, quante ancora da controllare. */
export const CONTA_SQL = `
  select count(distinct a.id_annuncio)::int aste,
         count(distinct a.id_annuncio) filter (where ${ASTA_IN_VENDITA})::int in_vendita,
         count(i.id)::int foto_pvp,
         count(i.id) filter (where i.stato = 'da_controllare')::int da_controllare,
         count(i.id) filter (where i.stato = 'esclusa')::int escluse,
         count(i.id) filter (where i.stato = 'approvata')::int approvate,
         count(distinct a.id_annuncio) filter (where exists (select 1 from gallerie_corrette g where g.id_annuncio = a.id_annuncio))::int gia_rifatte
    from aste a left join immagini i on i.id_annuncio = a.id_annuncio and i.fonte = 'pvp' and i.drive_file_id is not null
   where a.id_annuncio = any($1::bigint[])`;

async function main() {
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    const i = process.argv.indexOf("--scrivi");
    const s = process.argv.indexOf("--segna");
    if (i > 0) {
      const q = process.argv.indexOf("--quante");
      const n = q > 0 ? Number(process.argv[q + 1]) : 300;
      const ids = (await conn.q<{ id_annuncio: string }>(PRONTE_SQL, [n, astePrima()])).map((r) => r.id_annuncio);
      writeFileSync(process.argv[i + 1], `# gallerie da rifare con le copie corrette (${new Date().toISOString()})\n${ids.join("\n")}\n`);
      console.log(`📋 ${ids.length} gallerie da rifare`);
    } else if (s > 0) {
      const ids = leggiElenco(readFileSync(process.argv[s + 1], "utf8"));
      if (ids.length) await conn.q("insert into gallerie_corrette (id_annuncio) select unnest($1::bigint[]) on conflict do nothing", [ids]);
      console.log(`✅ ${ids.length} gallerie segnate come rifatte`);
    } else if (process.argv.includes("--conta")) {
      const r = await conn.q<Record<string, unknown>>(CONTA_SQL, [astePrima()]);
      console.table(r);
    } else throw new Error("uso: --scrivi <file> | --segna <file> | --conta");
  } finally {
    await conn.chiudi();
  }
}

if (process.argv[1]?.endsWith("gallerie-da-rifare.ts")) main().catch((e) => { console.error(e); process.exit(1); });
