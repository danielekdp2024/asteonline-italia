/** npm exec tsx scripts/salva-fixture.ts <id...> → salva dettaglio e storico in test/fixtures (per i test) */
import { writeFile } from "node:fs/promises";
import { cacheSuFile, Endpoint } from "../src/pvp/discovery.js";
import { scaricaDettaglio, scaricaStorico } from "../src/pvp/dettaglio.js";
const ep = new Endpoint(cacheSuFile());
for (const id of process.argv.slice(2).map(Number)) {
  const s = await scaricaDettaglio(ep, id);
  if (!s) { console.log(id, "non trovato"); continue; }
  const storico = await scaricaStorico(ep, s.dettaglio.lotto.idLotto);
  await writeFile(`test/fixtures/dettaglio-${id}.json`, JSON.stringify({ dettaglio: s.raw, storico }, null, 2));
  console.log(id, "ok —", s.dettaglio.lotto.codTipoCategLotto, "| allegati:", (s.dettaglio.allegati ?? []).map(a => a.codiceTipoAllegato).join(","), "| storico:", storico.length, "| esito:", s.dettaglio.codEsito);
}
