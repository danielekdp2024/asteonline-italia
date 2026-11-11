/**
 * Prova "caratteristiche degli immobili" — passo 1: sceglie N aste residenziali future di Roma
 * con la perizia già su Drive, salva le descrizioni e scarica le perizie in .cache/pilota/.
 * Non fa richieste al PVP (i PDF arrivano da Google Drive).
 *
 *   npx tsx scripts/pilota-scarica.ts --n 50
 */
import "dotenv/config";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { google } from "googleapis";
import { connettiPostgres } from "../src/db/repo.js";
import { clientOAuth } from "../src/storage/drive.js";

const n = Number(process.argv[process.argv.indexOf("--n") + 1]) || 50;
const conn = await connettiPostgres(process.env.DATABASE_URL!);
const auth = clientOAuth();
auth.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
const drive = google.drive({ version: "v3", auth });

const aste = await conn.q<any>(
  `select a.id_annuncio, a.comune, a.prezzo_base::float prezzo_base, a.descrizione, a.link_pvp,
          coalesce(json_agg(json_build_object('tipologia', b.tipologia, 'descrizione', b.descrizione)) filter (where b.id_bene is not null), '[]') beni
   from aste a left join beni b using (id_annuncio)
   where a.provincia = 'Roma' and a.categoria = 'residenziale' and a.dettaglio_completo
     and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     and exists (select 1 from allegati x where x.id_annuncio = a.id_annuncio and x.tipo = 'PERIZ' and x.drive_file_id is not null)
   group by a.id_annuncio
   order by md5(a.id_annuncio::text)  -- campione casuale ma ripetibile
   limit $1`,
  [n],
);

const base = ".cache/pilota";
mkdirSync(base, { recursive: true });
writeFileSync(`${base}/aste.json`, JSON.stringify(aste, null, 2));
let file = 0;
for (const a of aste) {
  const dir = `${base}/${a.id_annuncio}`;
  mkdirSync(dir, { recursive: true });
  const perizie = await conn.q<any>(
    "select id_allegato, nome_file, drive_file_id from allegati where id_annuncio = $1 and tipo = 'PERIZ' and drive_file_id is not null order by id_allegato",
    [a.id_annuncio],
  );
  for (const p of perizie) {
    const dest = `${dir}/perizia-${p.id_allegato}.pdf`;
    if (existsSync(dest)) continue;
    const r = await drive.files.get({ fileId: p.drive_file_id, alt: "media" }, { responseType: "arraybuffer" });
    writeFileSync(dest, Buffer.from(r.data as ArrayBuffer));
    file++;
  }
  process.stdout.write(`\r${a.id_annuncio}: ${perizie.length} perizie (scaricati finora ${file})   `);
}
console.log(`\n${aste.length} aste, ${file} perizie scaricate in ${base}/`);
await conn.chiudi();
