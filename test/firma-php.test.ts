/**
 * Firma del sito (migrazione 0022): con 'firma_db' nelle impostazioni, analizza.php, iscrizione.php e pagamento.php
 * mandano al database l'intestazione «x-aoi-firma». Server PHP vero e Supabase finto; si salta se PHP non c'è.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
let php: ChildProcess, finto: Server, porta = 0;
const chiamate: { url?: string; firma: unknown; corpo: any }[] = [];

describe.skipIf(!HA_PHP)("firma del sito nelle chiamate al database", () => {
  beforeAll(async () => {
    finto = createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        chiamate.push({ url: req.url, firma: req.headers["x-aoi-firma"], corpo: b ? JSON.parse(b) : null });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ ok: true, codice: "a".repeat(32) }));
      });
    });
    await new Promise<void>((ok) => finto.listen(0, "127.0.0.1", () => ok()));
    const d = mkdtempSync(join(tmpdir(), "firma-"));
    const imp = join(d, "impostazioni-coda.php");
    writeFileSync(imp, `<?php return ['supabase_url' => 'http://127.0.0.1:${(finto.address() as any).port}', 'anon_key' => 'chiave-anon', 'firma_db' => 'segreto-di-prova', 'cartella_limiti' => '${d}'];`);
    porta = 20000 + Math.floor(Math.random() * 20000);
    php = spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", "sito"], { env: { ...process.env, ANALISI_IMPOSTAZIONI: imp }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${porta}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  }, 20000);
  afterAll(() => { php?.kill(); finto?.close(); });

  const invia = async (pagina: string, campi: Record<string, string>) => {
    chiamate.length = 0;
    const r = await fetch(`http://127.0.0.1:${porta}/${pagina}`, { method: "POST", body: new URLSearchParams({ secondi: "9", sito_web: "", ...campi }) });
    return { http: r.status, j: await r.json() };
  };

  it("iscrizione.php manda la firma e l'impronta IP", async () => {
    const r = await invia("iscrizione.php", { lista: "ebook", nome: "Mario", email: "mario@esempio.it", consenso: "1" });
    expect(r.http).toBe(200);
    expect(chiamate.map((c) => [c.url, c.firma])).toEqual([["/rest/v1/rpc/contatto_iscrivi", "segreto-di-prova"]]);
    expect(chiamate[0].corpo.p_ip_hash).toMatch(/^[a-f0-9]{64}$/);
  });
  it("analizza.php manda la firma e l'impronta IP", async () => {
    const r = await invia("analizza.php", { link: "https://www.immobiliare.it/annunci/123456/", email: "mario@esempio.it", consenso_scheda: "1", contatto: "0" });
    expect(r.http).toBe(200);
    const crea = chiamate.filter((c) => c.url === "/rest/v1/rpc/richiesta_crea");
    expect(crea.length).toBe(1);
    expect(crea[0].firma).toBe("segreto-di-prova");
    expect(crea[0].corpo.p_ip_hash).toMatch(/^[a-f0-9]{64}$/);
  });
  it("analizza.php: link scritto male e sito che non leggiamo danno lo stesso messaggio, senza chiamare il database", async () => {
    const unico = "Asta non disponibile o annuncio non riconosciuto.";
    for (const link of ["non-un-link", "http://www.immobiliare.it/annunci/1/", "https://www.subito.it/annunci/1/", "https://www.idealista.it.finto.com/immobile/1/"]) {
      const r = await invia("analizza.php", { link, email: "mario@esempio.it", consenso_scheda: "1" });
      expect([link, r.http, r.j]).toEqual([link, 400, { ok: false, errore: unico }]);
    }
    expect(chiamate.length).toBe(0);
  });
  it("analizza.php con il numero dell'asta chiama richiesta_crea_asta (firma e impronta comprese), non richiesta_crea", async () => {
    const r = await invia("analizza.php", { asta: "4656821", email: "mario@esempio.it", consenso_scheda: "1", contatto: "0" });
    expect(r.http).toBe(200);
    // prima il controllo «asta ancora partecipabile» (migrazione 0034), poi la richiesta
    expect(chiamate.map((c) => c.url)).toEqual(["/rest/v1/rpc/asta_scaduta", "/rest/v1/rpc/richiesta_crea_asta"]);
    expect(chiamate[0].corpo).toEqual({ p_id_pvp: 4656821 });
    expect(chiamate[1].corpo).toMatchObject({ p_id_pvp: 4656821, p_email: "mario@esempio.it", p_consenso_contatto: false });
    expect(chiamate[1].firma).toBe("segreto-di-prova");
    expect(chiamate[1].corpo.p_ip_hash).toMatch(/^[a-f0-9]{64}$/);
  });
  it("analizza.php rifiuta un numero d'asta che non è un numero, senza chiamare il database", async () => {
    for (const asta of ["abc", "0", "12345678901", "46 or 1=1"]) {
      const r = await invia("analizza.php", { asta, email: "mario@esempio.it", consenso_scheda: "1" });
      expect([asta, r.http, r.j]).toEqual([asta, 400, { ok: false, errore: "Asta non disponibile o annuncio non riconosciuto." }]);
    }
    expect(chiamate.length).toBe(0);
  });
  it("analizza.php con il numero dell'asta chiede comunque il consenso all'invio per email", async () => {
    const r = await invia("analizza.php", { asta: "4656821", email: "mario@esempio.it" });
    expect(r.http).toBe(400);
    expect(chiamate.length).toBe(0);
  });
  it("pagamento.php manda la firma e l'impronta IP (acquisto con codice omaggio)", async () => {
    const r = await invia("pagamento.php", { email: "mario@esempio.it", prodotto: "10", consenso_recesso: "1", codice_promo: "PROVA" });
    const crea = chiamate.filter((c) => c.url === "/rest/v1/rpc/pagamento_crea");
    expect([r.http, crea.length]).toEqual([200, 1]);
    expect(crea[0].firma).toBe("segreto-di-prova");
    expect(crea[0].corpo.p_ip_hash).toMatch(/^[a-f0-9]{64}$/);
  });
  it("la firma non torna mai al browser", async () => {
    const r = await invia("iscrizione.php", { lista: "libro", nome: "Ada", email: "ada@esempio.it", consenso: "1" });
    expect(JSON.stringify(r.j)).not.toContain("segreto-di-prova");
  });
});
