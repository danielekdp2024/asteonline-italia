/**
 * «Solo residenziale» nel modulo di richiesta (Daniele, 29/12/2026): stesso controllo della pagina dell'asta e del
 * servizio. L'interruttore è uno solo, in funzioni-scheda.js: analizza.php lo legge da lì.
 * Server PHP vero in una cartella temporanea e Supabase finto (si salta se PHP non c'è).
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { conProdotto } from "../src/sito/prodotto.js";

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
const chiamate: string[] = [];
let php: ChildProcess, finto: Server, porta = 0, radice = "";
const interruttore = (acceso: boolean) =>
  writeFileSync(join(radice, "funzioni-scheda.js"), readFileSync("sito/funzioni-scheda.js", "utf8").replace(/soloResidenziale:\s*(true|false)/, `soloResidenziale: ${acceso}`));

describe.skipIf(!HA_PHP)("analizza.php: con l'interruttore acceso, niente richiesta per un immobile non residenziale", () => {
  beforeAll(async () => {
    finto = createServer((req, res) => {
      req.on("data", () => {});
      req.on("end", () => {
        chiamate.push(String(req.url).split("/").pop()!);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, codice: "a".repeat(32), posizione: 1 }));
      });
    });
    await new Promise<void>((ok) => finto.listen(0, "127.0.0.1", () => ok()));
    radice = mkdtempSync(join(tmpdir(), "solo-res-"));
    for (const f of readdirSync("sito").filter((f) => f.endsWith(".php"))) writeFileSync(join(radice, f), conProdotto(readFileSync(join("sito", f), "utf8")));
    copyFileSync("sito/libro.html", join(radice, "libro.html"));
    mkdirSync(join(radice, "dati", "aste"), { recursive: true });
    writeFileSync(join(radice, "dati", "aste", "111.json"), JSON.stringify({ id: 111, cat: "commerciale" }));
    writeFileSync(join(radice, "dati", "aste", "222.json"), JSON.stringify({ id: 222, cat: "residenziale" }));
    interruttore(true);
    const imp = join(radice, "impostazioni-coda.php");
    writeFileSync(imp, `<?php return ['supabase_url' => 'http://127.0.0.1:${(finto.address() as { port: number }).port}', 'anon_key' => 'chiave-anon', 'cartella_limiti' => '${radice}'];`);
    porta = 20000 + Math.floor(Math.random() * 20000);
    php = spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", radice], { env: { ...process.env, ANALISI_IMPOSTAZIONI: imp }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${porta}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  }, 20000);
  afterAll(() => { php?.kill(); finto?.close(); });

  const invia = async (asta: string) => {
    chiamate.length = 0;
    const x = await fetch(`http://127.0.0.1:${porta}/analizza.php`, { method: "POST", body: new URLSearchParams({ secondi: "9", sito_web: "", email: "mario@esempio.it", consenso_scheda: "1", contatto: "0", asta }) });
    return { http: x.status, j: (await x.json()) as Record<string, unknown> };
  };

  it("non residenziale: 409, messaggio con la consulenza, nessuna richiesta creata", async () => {
    const r = await invia("111");
    expect(r.http).toBe(409);
    expect(r.j).toEqual({ ok: false, errore: "Il Dossier Asta si prepara solo per gli immobili residenziali. Per questa asta puoi richiedere una consulenza gratuita.", solo_residenziale: true });
    expect(chiamate).not.toContain("richiesta_crea_asta");
  });
  it("residenziale: la richiesta parte", async () => {
    const r = await invia("222");
    expect([r.http, r.j.ok]).toEqual([200, true]);
    expect(chiamate).toContain("richiesta_crea_asta");
  });
  it("scheda pubblica non leggibile: si va avanti, il servizio rifà il controllo", async () => {
    expect((await invia("333")).http).toBe(200);
    expect(chiamate).toContain("richiesta_crea_asta");
  });
  it("interruttore spento (com'è nel repository e sul sito vero): nessun blocco", async () => {
    interruttore(false);
    const r = await invia("111");
    expect([r.http, r.j.ok]).toEqual([200, true]);
    interruttore(true);
  });
});

describe("pagina del modulo", () => {
  const pagina = readFileSync("sito/analisi.html", "utf8");
  it("mostra il messaggio del server e lascia la consulenza e il ritorno all'asta", () => {
    expect(pagina).toContain("if (!x.ok && x.solo_residenziale) { soloResidenziale(x.errore); return; }");
    const f = pagina.slice(pagina.indexOf("function soloResidenziale("), pagina.indexOf("// 4. asta non disponibile"));
    expect(f).toContain("pulsanteConsulenza()");
    expect(f).toContain("'Torna all\\'asta'");
    expect(f).not.toMatch(/pagamento\.html|acquist/);
  });
  it("PDF non partito: la pagina non indovina il motivo, lo dice la mail", () => {
    const f = pagina.slice(pagina.indexOf("function senzaScheda("), pagina.indexOf("// 3 quater."));
    expect(f).toContain("Il {{PRODOTTO}} non ti è stato scalato.");
    expect(f).toContain("con il motivo e le informazioni principali dell\\'asta");
    expect(f).not.toContain("La perizia non è pubblicata");
  });
});
