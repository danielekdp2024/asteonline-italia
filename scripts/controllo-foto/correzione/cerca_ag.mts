/**
 * Foto di un'asta dalla scheda di astegiudiziarie.it indicata dal PVP (regola del 26/12: dopo il PVP, i siti di siti[]).
 * Uso: npx tsx scripts/controllo-foto/correzione/cerca_ag.mts <idInserzione> <cartella>
 * Una richiesta alla volta, 6 s di pausa prima di ognuna, nessun ritentativo, stop al primo blocco; mai tra 01:00 e 06:30.
 * Solo l'archivio locale: niente va online.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { USER_AGENT } from "../../../src/pvp/client.ts";
import { RX_VERIFICA_AG, eImmagineVera, inFasciaNotturna, leggiFotoAg, lottoAg } from "../../../src/fonti/astegiudiziarie.ts";

const [id, cart] = process.argv.slice(2);
if (!id || !cart) throw new Error("uso: cerca_ag.mts <idInserzione> <cartella>");
if (inFasciaNotturna()) throw new Error("fascia 01:00-06:30: Aste Giudiziarie non si interroga");
mkdirSync(cart, { recursive: true });
const pausa = () => new Promise((r) => setTimeout(r, 6000));

async function prendi(url: string, accetta: string) {
  await pausa();
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accetta }, redirect: "follow", signal: AbortSignal.timeout(30000) });
  return res;
}

const inizio = `https://www.astegiudiziarie.it/pvp/${id}`;
const r = await prendi(inizio, "text/html");
const html = await r.text();
console.log(`pagina: ${r.status} ${r.url}`);
writeFileSync(`${cart}/pagina.html`, html);
if (r.status !== 200 || RX_VERIFICA_AG.test(html)) {
  console.log("STOP: risposta non valida o verifica anti-robot; non si riprova");
  process.exit(2);
}
const lotto = lottoAg(r.url);
if (!lotto) {
  console.log("nessun lotto nell'indirizzo finale: la scheda non c'è (ancora)");
  process.exit(0);
}
const foto = leggiFotoAg(html, lotto);
console.log(`lotto ${lotto}: ${foto.length} foto nella galleria`);
for (const f of foto) {
  const u = new URL(f.url, "https://www.astegiudiziarie.it").toString();
  const res = await prendi(u, "image/*");
  const b = Buffer.from(await res.arrayBuffer());
  if (res.status !== 200 || !eImmagineVera(b)) {
    console.log(`STOP alla foto ${f.n}: ${res.status}, ${b.length} byte`);
    process.exit(2);
  }
  writeFileSync(`${cart}/ag_${String(f.n).padStart(2, "0")}.jpg`, b);
  console.log(`foto ${f.n}: ${b.length} byte`);
}
