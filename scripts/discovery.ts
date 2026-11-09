/**
 * npm run discovery            → trova gli endpoint e li salva in cache
 * npm run discovery -- --test  → simula codici scaduti in cache e verifica che il programma si autocorregga
 */
import { cacheSuFile, Endpoint, type EndpointPvp } from "../src/pvp/discovery.js";
import { getJson } from "../src/pvp/client.js";

const cache = cacheSuFile();
const ep = new Endpoint(cache);

if (process.argv.includes("--test")) {
  const vero = await ep.rifai();
  const finto: EndpointPvp = {
    ...vero,
    vendite: vero.vendite.replace(/ve-[0-9a-f]+-[0-9a-f]+/, "ve-00000000-00000000"),
    ricerca: vero.ricerca.replace(/ric-[0-9a-f]+-[0-9a-f]+/, "ric-00000000-00000000"),
  };
  await cache.scrivi(finto);
  console.log("\n🧪 Cache sostituita con codici finti:", finto.vendite);
  const ep2 = new Endpoint(cache);
  const tribunali = await ep2.usa((e) => getJson(`${e.vendite}/tribunali`));
  const n = Array.isArray((tribunali as any)?.body) ? (tribunali as any).body.length : "?";
  console.log(`✅ Autocorrezione riuscita: ${n} tribunali letti con i codici ritrovati.`);
  console.log("   cache ora:", (await cache.leggi())?.vendite);
} else {
  const e = await ep.rifai();
  console.log(JSON.stringify(e, null, 2));
}
