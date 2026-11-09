/**
 * npm run conta → conta le aste "attive" (vendita futura o da meno di GIORNI_DOPO_VENDITA giorni)
 * per provincia nelle zone configurate. Solo lettura: non scrive nulla nel DB.
 */
import { GIORNI_DOPO_VENDITA, TIPI_LOTTO, ZONE } from "../config/zone.js";
import { statistiche } from "../src/pvp/client.js";
import { cacheSuFile, Endpoint } from "../src/pvp/discovery.js";
import { paginaRicerca, provinciaElemento } from "../src/pvp/ricerca.js";

const ep = new Endpoint(cacheSuFile());
const limite = new Date(Date.now() - GIORNI_DOPO_VENDITA * 86400_000).toISOString().slice(0, 16);

for (const zona of ZONE) {
  const conteggi = new Map<string, Map<string, number>>();
  const visti = new Set<number>();
  let pagina = 0;
  let fine = false;
  while (!fine) {
    const p = await paginaRicerca(ep, { regione: zona.regione, tipoLotto: TIPI_LOTTO[0] }, "dataVendita,desc", pagina);
    for (const el of p.elementi) {
      if (!el.dataOraVendita || el.dataOraVendita < limite) {
        fine = true;
        continue;
      }
      if (visti.has(el.id)) continue;
      visti.add(el.id);
      const prov = provinciaElemento(el) ?? "(senza provincia)";
      const perTipo = conteggi.get(prov) ?? new Map();
      perTipo.set(el.tipoLotto, (perTipo.get(el.tipoLotto) ?? 0) + 1);
      conteggi.set(prov, perTipo);
    }
    process.stdout.write(`\r${zona.regione}: pagina ${pagina + 1}/${p.totalePagine}, ultima vendita ${p.elementi.at(-1)?.dataOraVendita}   `);
    if (p.ultima) break;
    pagina++;
  }
  console.log(`\n\n${zona.regione} — aste con vendita dal ${limite.slice(0, 10)} in poi:`);
  const righe = [...conteggi.entries()].sort((a, b) => b[1].size - a[1].size);
  for (const [prov, perTipo] of righe) {
    const tot = [...perTipo.values()].reduce((a, b) => a + b, 0);
    const scelta = zona.province === "*" || zona.province.includes(prov) ? "✔" : " ";
    console.log(`  ${scelta} ${prov.padEnd(20)} ${String(tot).padStart(5)}   ${[...perTipo].map(([t, n]) => `${t}:${n}`).join("  ")}`);
  }
}
console.log(`\nRichieste al PVP: ${statistiche.richieste}, errori: ${statistiche.errori}`);
