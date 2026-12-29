/**
 * Sito di prova: quando le pagine non riescono a chiamare il database, la risposta dice il TIPO di errore («http 401»,
 * «curl 7»), mai indirizzi né chiavi, e solo nell'ambiente «prova» (29/12/2026: il modulo rispondeva «il servizio non
 * risponde» e non c'era modo di capire perché, con impostazioni-coda.php scritto a mano sul server).
 * Server PHP veri e Supabase finto (si salta se PHP non c'è).
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conProdotto } from "../src/sito/prodotto.js";
import { rigaDatabase } from "../src/sito/prova.js";

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
const CHIAVE = "chiave-anon-segreta";
let finto: Server, risposta: [number, unknown] = [401, { message: "Invalid API key" }];
const server: ChildProcess[] = [];
const porte: Record<string, number> = {};

async function avvia(ambiente: "prova" | "produzione", supabase: string): Promise<void> {
  const radice = mkdtempSync(join(tmpdir(), `causa-${ambiente}-`));
  for (const f of readdirSync("sito").filter((f) => f.endsWith(".php"))) writeFileSync(join(radice, f), conProdotto(readFileSync(join("sito", f), "utf8")));
  copyFileSync("sito/libro.html", join(radice, "libro.html"));
  if (ambiente === "prova") writeFileSync(join(radice, "ambiente-sito.php"), "<?php return 'prova';");
  const imp = join(radice, "impostazioni.php");
  writeFileSync(imp, `<?php return ['supabase_url' => '${supabase}', 'anon_key' => '${CHIAVE}', 'cartella_limiti' => '${radice}'${ambiente === "prova" ? ", 'ambiente' => 'prova', 'sale_ip' => 'sale'" : ""}];`);
  const porta = (porte[ambiente] = 20000 + Math.floor(Math.random() * 20000));
  server.push(spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", radice], { env: { ...process.env, ANALISI_IMPOSTAZIONI: imp, PAGAMENTI_IMPOSTAZIONI: imp }, stdio: "ignore" }));
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${porta}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
}
const chiedi = async (ambiente: string, percorso: string) => {
  const x = await fetch(`http://127.0.0.1:${porte[ambiente]}/${percorso}`);
  const testo = await x.text();
  return { http: x.status, testo, j: JSON.parse(testo) as Record<string, unknown> };
};

describe.skipIf(!HA_PHP)("il sito non riesce a chiamare il database", () => {
  beforeAll(async () => {
    finto = createServer((req, res) => {
      req.on("data", () => {});
      req.on("end", () => { res.statusCode = risposta[0]; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(risposta[1])); });
    });
    await new Promise<void>((ok) => finto.listen(0, "127.0.0.1", () => ok()));
    const supabase = `http://127.0.0.1:${(finto.address() as { port: number }).port}`;
    await avvia("prova", supabase);
    await avvia("produzione", supabase);
  }, 30000);
  afterAll(() => { for (const s of server) s.kill(); finto?.close(); });

  it("sito di prova: listino e stato della richiesta dicono il tipo di errore, senza chiave né indirizzo", async () => {
    risposta = [401, { message: "Invalid API key" }];
    for (const percorso of ["pagamento.php?listino=1", `analizza.php?codice=${"b".repeat(32)}`]) {
      const r = await chiedi("prova", percorso);
      expect([r.http, r.j.ok, r.j.causa]).toEqual([502, false, "http 401"]);
      expect(r.j.errore).toBe("Il servizio non risponde in questo momento. Riprova tra qualche minuto.");
      expect(r.testo).not.toContain(CHIAVE);
      expect(r.testo).not.toMatch(/127\.0\.0\.1|supabase/i);
    }
  });
  it("sito vero: stessa risposta di sempre, nessuna causa", async () => {
    const r = await chiedi("produzione", "pagamento.php?listino=1");
    expect(r.j).toEqual({ ok: false, errore: "Il servizio non risponde in questo momento. Riprova tra qualche minuto." });
    expect((await chiedi("produzione", `analizza.php?codice=${"b".repeat(32)}`)).j).not.toHaveProperty("causa");
  });
  it("quando il database risponde non cambia niente", async () => {
    risposta = [200, [{ prodotto: "1", nome: "1 Dossier Asta" }]];
    const r = await chiedi("prova", "pagamento.php?listino=1");
    expect([r.http, r.j.ok]).toEqual([200, true]);
    expect(r.j).not.toHaveProperty("causa");
  });
});

describe("verifica finale del sito di prova: riga «moduli → database»", () => {
  it("listino che risponde", () => {
    expect(rigaDatabase(200, '{"ok":true,"prodotti":[1,2,3,4]}')).toBe("✓ Moduli → database: il listino risponde (4 voci)");
  });
  it("errore: stato e causa dichiarata, mai altro testo della risposta", () => {
    const r = rigaDatabase(502, '{"ok":false,"errore":"x","causa":"http 401"}');
    expect(r).toMatch(/^⚠️ Moduli → database: NON funziona \(risposta 502, causa http 401\)/);
    expect(r).toContain("impostazioni-coda.php");
    expect(rigaDatabase(502, '{"ok":false,"causa":"https://qualcosa.example/chiave"}')).toContain("causa non dichiarata");
    expect(rigaDatabase(500, "<html>")).toContain("risposta 500, causa non dichiarata");
  });
  it("la verifica la chiama a ogni pubblicazione", () => {
    const s = readFileSync("scripts/verifica-prova.ts", "utf8");
    expect(s).toContain("pagamento.php?listino=1");
    expect(s).toContain("rigaDatabase(listino.stato, listino.corpo)");
  });
});
