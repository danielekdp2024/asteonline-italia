/**
 * npm run verifica                → 5 aste a caso dal DB di produzione
 * npm run verifica -- --locale    → dal DB locale di prova
 * npm run verifica -- --n 10
 *
 * Per ogni asta confronta i dati salvati (prezzo, data, tribunale, procedura) con la scheda
 * attuale del PVP e stampa il link alla pagina pubblica per il controllo a vista.
 */
import "dotenv/config";
import { connettiPglite, connettiPostgres, Repo } from "../src/db/repo.js";
import { Endpoint } from "../src/pvp/discovery.js";
import { scaricaDettaglio } from "../src/pvp/dettaglio.js";
import { dataOraPvp } from "../src/normalizza/stato.js";
import { nomeTribunale } from "../src/normalizza/geografia.js";

const locale = process.argv.includes("--locale");
const n = Number(process.argv[process.argv.indexOf("--n") + 1]) || 5;
const conn = locale ? await connettiPglite(".cache/db") : await connettiPostgres(process.env.DATABASE_URL!);
const repo = new Repo(conn.q);
const ep = new Endpoint(repo.cacheEndpoint());

const campione = await conn.q<any>(
  `select id_annuncio, prezzo_base::float prezzo_base, to_char(data_ora_vendita, 'YYYY-MM-DD"T"HH24:MI:SS') data_ora_vendita,
          tribunale, procedura, anno_procedura, provincia, comune, categoria, link_pvp
   from aste where stato <> 'rimossa' order by random() limit $1`,
  [n],
);

let ok = 0;
for (const a of campione) {
  const s = await scaricaDettaglio(ep, Number(a.id_annuncio));
  if (!s) {
    console.log(`\n⚠️  ${a.id_annuncio}: non più presente sul PVP`);
    continue;
  }
  const d = s.dettaglio;
  const pvp = {
    prezzo_base: d.impoBaseAsta ?? null,
    data_ora_vendita: dataOraPvp(d.dataVendita, d.oraVendita),
    tribunale: nomeTribunale(d.procedura?.descUfficio),
    procedura: `${d.procedura?.numeRg}/${d.procedura?.numeAnnoRg}`,
  };
  const db = {
    prezzo_base: a.prezzo_base,
    data_ora_vendita: a.data_ora_vendita,
    tribunale: a.tribunale,
    procedura: `${a.procedura}/${a.anno_procedura}`,
  };
  const diff = (Object.keys(pvp) as (keyof typeof pvp)[]).filter((k) => String(pvp[k]) !== String(db[k]));
  if (!diff.length) ok++;
  console.log(`\n${diff.length ? "❌" : "✅"} ${a.id_annuncio} — ${a.comune} (${a.provincia}), ${a.categoria}`);
  console.log(`   prezzo base:  DB ${db.prezzo_base}  | PVP ${pvp.prezzo_base}`);
  console.log(`   vendita:      DB ${db.data_ora_vendita} | PVP ${pvp.data_ora_vendita}`);
  console.log(`   tribunale:    DB ${db.tribunale} | PVP ${pvp.tribunale}`);
  console.log(`   procedura:    DB ${db.procedura} | PVP ${pvp.procedura}`);
  console.log(`   pagina:       ${a.link_pvp}`);
}
console.log(`\n${ok}/${campione.length} aste coincidono con il PVP.`);
await conn.chiudi();
