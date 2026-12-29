/**
 * npm run prova:verifica → verifica finale del sito di PROVA, ultimo passo del workflow «Sito di prova» (28/12/2026).
 *
 *   1. Chiusura: pagina principale, una pagina interna, un'immagine, l'indice delle aste e una scheda. Con la password si
 *      aprono (e sono roba nostra); subito dopo, senza password, restano chiusi (src/sito/prova.ts, verificaChiusura).
 *   2. Contenuto: nell'indice ci sono le aste del Lazio, e le schede scelte dal riempimento sono complete.
 *   3. Solo informazione: i due file di impostazioni PHP creati a mano sul server ci sono ancora?
 *
 * Legge solo SITO_URL, PROVA_UTENTE e PROVA_PASSWORD dell'ambiente «prova». Non scrive nulla, né sul sito né sul database.
 * Non stampa mai la password.
 */
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { eLaNostraPagina, IMPOSTAZIONI_A_MANO, ProvaBloccata, rigaDatabase, rigaImpostazioni, verificaChiusura, type DaVerificare, type Leggi } from "../src/sito/prova.js";
import { delLazio, FONTE_PUBBLICA, scegliSchede, type AstaIndice } from "../src/sito/riempi-prova.js";

const leggi: Leggi = async (url, accesso) => {
  const r = await fetch(url, {
    redirect: "manual",
    headers: accesso ? { Authorization: "Basic " + Buffer.from(`${accesso.utente}:${accesso.password}`).toString("base64") } : {},
    signal: AbortSignal.timeout(60_000),
  });
  return { stato: r.status, robots: r.headers.get("x-robots-tag"), corpo: await r.text().catch(() => "") };
};

/** JSON di una risposta, oppure null se non lo è. */
const json = <T>(corpo: string | undefined): T | null => { try { return JSON.parse(corpo ?? "") as T; } catch { return null; } };

try {
  const v = { ...process.env };
  if (v.AMBIENTE !== "prova") throw new ProvaBloccata(`⛔ Verifica del sito di prova: AMBIENTE vale «${v.AMBIENTE ?? ""}». Gira solo nell'ambiente «prova».`);
  for (const n of ["SITO_URL", "PROVA_UTENTE", "PROVA_PASSWORD"]) if (!v[n]) throw new ProvaBloccata(`⛔ Verifica del sito di prova: manca ${n} (GitHub → Settings → Environments → prova).`);
  const accesso = { utente: v.PROVA_UTENTE!, password: v.PROVA_PASSWORD! };
  const righe: string[] = [];

  // --- contenuto: l'indice del sito di prova e le schede complete
  const indice = json<{ aste: AstaIndice[] }>((await leggi(`${v.SITO_URL}/dati/indice.json`, accesso)).corpo)?.aste ?? [];
  const lazio = delLazio(indice);
  righe.push(`${lazio.length >= 100 ? "✓" : "⛔"} Aste nell'indice del sito di prova: ${indice.length}, di cui del Lazio ${lazio.length}`);
  // le stesse schede scelte dal riempimento: stessa fonte pubblica, stessa regola (src/sito/riempi-prova.ts)
  const pubblico = json<{ aste: AstaIndice[] }>((await leggi(`${FONTE_PUBBLICA}/indice.json`)).corpo)?.aste ?? [];
  const sulSito = new Set(indice.map((a) => a.id));
  const scelte = scegliSchede(pubblico).filter((id) => sulSito.has(id));
  let complete = 0;
  for (let i = 0; i < scelte.length; i += 5)
    for (const r of await Promise.all(scelte.slice(i, i + 5).map((id) => leggi(`${v.SITO_URL}/dati/aste/${id}.json`, accesso))))
      if (r.stato === 200 && (json<{ descr?: string }>(r.corpo)?.descr ?? "").trim()) complete++;
  righe.push(`${complete >= 40 ? "✓" : "⛔"} Schede complete (con la descrizione dell'avviso): ${complete} su ${scelte.length} scelte dal riempimento`);

  // --- chiusura: con la password si apre, senza password resta chiuso anche subito dopo
  const immagine = ["assets/share.jpg", ...readdirSync("sito/assets").filter((f) => /\.(jpe?g|png|webp|svg)$/i.test(f)).map((f) => `assets/${f}`)][0];
  const indirizzi: DaVerificare[] = [
    { percorso: "", nome: "pagina principale", nostro: (c) => eLaNostraPagina(c, readFileSync("sito/index.html", "utf8")) },
    { percorso: "analisi.html", nome: "pagina interna", nostro: (c) => eLaNostraPagina(c, readFileSync("sito/analisi.html", "utf8")) },
    { percorso: immagine, nome: "immagine" },
    { percorso: "dati/indice.json", nome: "indice delle aste", nostro: (c) => (json<{ aste: unknown[] }>(c)?.aste?.length ?? 0) > 0 },
    ...(scelte[0] ? [{ percorso: `dati/aste/${scelte[0]}.json`, nome: "scheda di un'asta", nostro: (c: string) => json<{ id?: number }>(c)?.id === scelte[0] }] : []),
  ];
  let chiusura: string[] = [], errore: ProvaBloccata | null = null;
  try {
    chiusura = await verificaChiusura({ valori: v, indirizzi, leggi });
  } catch (e) {
    if (!(e instanceof ProvaBloccata)) throw e;
    errore = e;
  }
  // --- solo informazione: i due file di impostazioni creati a mano ci sono ancora? (il lavoro non li tocca)
  const impostazioni: string[] = [];
  for (const f of IMPOSTAZIONI_A_MANO) impostazioni.push(rigaImpostazioni(f, (await leggi(`${v.SITO_URL}/${f}`, accesso)).stato));
  const listino = await leggi(`${v.SITO_URL}/pagamento.php?listino=1`, accesso);
  impostazioni.push(rigaDatabase(listino.stato, listino.corpo));
  const tutte = [...righe, ...chiusura, ...impostazioni];
  console.log(["Verifica finale del sito di prova", ...tutte].join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Verifica finale del sito di prova\n\n" + tutte.map((r) => `- ${r}`).join("\n") + "\n");
  if (errore) throw errore;
  if (righe.some((r) => r.startsWith("⛔"))) throw new ProvaBloccata("⛔ Sito di prova: il contenuto non è quello atteso (vedi le righe sopra).");
} catch (e) {
  if (!(e instanceof ProvaBloccata)) throw e;
  console.error(e.message);
  process.exit(1);
}
