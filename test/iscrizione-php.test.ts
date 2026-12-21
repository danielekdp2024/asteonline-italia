/**
 * iscrizione.php (liste del sito, Daniele 11/12): server PHP vero (php -S) e un Supabase finto che registra le chiamate.
 * Si salta se PHP non c'è (es. su GitHub senza PHP).
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
let php: ChildProcess, finto: Server, porta = 0;
const chiamate: any[] = [];
let risposta: object = { ok: true };

async function invia(campi: Record<string, string>) {
  const corpo = new URLSearchParams({ lista: "ebook", nome: "Mario", email: "mario@esempio.it", consenso: "1", secondi: "9", sito_web: "", ...campi });
  const r = await fetch(`http://127.0.0.1:${porta}/iscrizione.php`, { method: "POST", body: corpo });
  return { http: r.status, j: await r.json() };
}

describe.skipIf(!HA_PHP)("iscrizione.php", () => {
  beforeAll(async () => {
    finto = createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => { chiamate.push({ url: req.url, chiave: req.headers.apikey, firma: req.headers["x-aoi-firma"], corpo: JSON.parse(b) }); res.setHeader("content-type", "application/json"); res.end(JSON.stringify(risposta)); });
    });
    await new Promise<void>((ok) => finto.listen(0, "127.0.0.1", () => ok()));
    const d = mkdtempSync(join(tmpdir(), "isc-"));
    const imp = join(d, "impostazioni-coda.php");
    writeFileSync(imp, `<?php return ['supabase_url' => 'http://127.0.0.1:${(finto.address() as any).port}', 'anon_key' => 'chiave-anon', 'cartella_limiti' => '${d}'];`);
    porta = 20000 + Math.floor(Math.random() * 20000);
    php = spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", "sito"], { env: { ...process.env, ANALISI_IMPOSTAZIONI: imp }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${porta}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  }, 20000);
  afterAll(() => { php?.kill(); finto?.close(); });

  it("salva il contatto: lista giusta, consenso, solo i parametri utm_*, nessun dato in risposta", async () => {
    chiamate.length = 0;
    const r = await invia({ utm_source: "facebook", utm_campaign: "ebook-dic", fbclid: "x", pagina: "/il-prezzo-basso-non-basta.html" });
    expect(r).toEqual({ http: 200, j: { ok: true } });
    expect(chiamate.length).toBe(1);
    expect(chiamate[0].url).toBe("/rest/v1/rpc/contatto_iscrivi");
    expect(chiamate[0].chiave).toBe("chiave-anon");
    const c = chiamate[0].corpo;
    expect(c.p_origine).toBe("ebook_prezzo_basso");
    expect(c.p_consenso).toBe(true);
    expect(c.p_consulenza).toBe(false);                     // casella facoltativa non spuntata
    expect(c.p_telefono).toBeNull();                        // telefono facoltativo non scritto
    expect(c.p_utm).toEqual({ utm_source: "facebook", utm_campaign: "ebook-dic" });
    expect(c.p_pagina).toBe("/il-prezzo-basso-non-basta.html");
    expect(c.p_ip_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("libro → lista_libro; casella facoltativa della consulenza spuntata", async () => {
    chiamate.length = 0;
    await invia({ lista: "libro", email: "ada@esempio.it", consulenza: "1" });
    expect(chiamate[0].corpo.p_origine).toBe("lista_libro");
    expect(chiamate[0].corpo.p_consulenza).toBe(true);
  });

  it("telefono facoltativo: italiano passa (senza spazi), straniero o sbagliato rifiutato senza chiamare il database", async () => {
    chiamate.length = 0;
    await invia({ email: "t@esempio.it", telefono: "333 123 4567" });
    expect(chiamate[0].corpo.p_telefono).toBe("3331234567");
    chiamate.length = 0;
    const r = await invia({ email: "t@esempio.it", telefono: "+44 7700 900123" });
    expect(r.http).toBe(400);
    expect(r.j.errore).toMatch(/numero di telefono italiano/);
    expect(chiamate.length).toBe(0);
  });

  it("campo nascosto compilato: finto successo, il database non viene chiamato", async () => {
    chiamate.length = 0;
    expect((await invia({ sito_web: "http://spam" })).j).toEqual({ ok: true });
    expect(chiamate.length).toBe(0);
  });

  it("senza consenso, email non valida, invio troppo rapido, lista sconosciuta: errore senza chiamare il database", async () => {
    chiamate.length = 0;
    expect((await invia({ consenso: "" })).http).toBe(400);
    expect((await invia({ email: "no" })).http).toBe(400);
    expect((await invia({ secondi: "1" })).http).toBe(400);
    expect((await invia({ lista: "altro" })).http).toBe(400);
    expect(chiamate.length).toBe(0);
  });

  it("senza 'firma_db' nelle impostazioni non parte nessuna intestazione di firma (0022)", async () => {
    chiamate.length = 0;
    await invia({ email: "senzafirma@esempio.it" });
    expect(chiamate.length).toBe(1);
    expect(chiamate[0].firma).toBeUndefined();
  });

  it("i nuovi errori del database (0022) hanno un messaggio chiaro e non parlano di dettagli tecnici", async () => {
    risposta = { ok: false, errore: "limite_giornaliero" };
    const a = await invia({ email: "c@esempio.it" });
    risposta = { ok: false, errore: "non_autorizzato" };
    const b = await invia({ email: "d@esempio.it" });
    risposta = { ok: true };
    expect([a.http, b.http]).toEqual([503, 503]);
    expect(a.j.errore).toMatch(/troppe richieste/i);
    expect(b.j.errore).toMatch(/non è disponibile/);
  });

  it("errore del database tradotto in un messaggio chiaro", async () => {
    risposta = { ok: false, errore: "troppe_richieste" };
    const r = await invia({ email: "b@esempio.it" });
    risposta = { ok: true };
    expect(r.http).toBe(429);
    expect(r.j.errore).toMatch(/riprova tra un'ora/);
  });

  describe("disiscrizione.php", () => {
    const T = "3f2a9c1e-5b7d-4e8f-a1b2-c3d4e5f60718";
    const url = (q = "") => `http://127.0.0.1:${porta}/disiscrizione.php${q}`;

    it("aprire il link NON cancella (i filtri antispam aprono i link): mostra solo il pulsante", async () => {
      chiamate.length = 0;
      const r = await fetch(url(`?t=${T}`));
      const h = await r.text();
      expect(r.status).toBe(200);
      expect(h).toContain("Cancellami dalla lista");
      expect(h).toContain(`value="${T}"`);
      expect(r.headers.get("referrer-policy")).toBe("no-referrer");
      expect(chiamate.length).toBe(0);
    });

    it("il pulsante cancella con il codice giusto", async () => {
      chiamate.length = 0;
      risposta = { ok: true };
      const r = await fetch(url(), { method: "POST", body: new URLSearchParams({ t: T }) });
      risposta = { ok: true };
      expect(r.status).toBe(200);
      expect(await r.text()).toContain("sei stato cancellato");
      expect(chiamate.map((c) => [c.url, c.corpo])).toEqual([["/rest/v1/rpc/contatto_disiscrivi", { p_token: T }]]);
    });

    it("cancellazione con un clic del programma di posta (RFC 8058)", async () => {
      chiamate.length = 0;
      risposta = { ok: true };
      const r = await fetch(url(`?t=${T}`), { method: "POST", body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }) });
      risposta = { ok: true };
      expect([r.status, await r.text()]).toEqual([200, "ok"]);
      expect(chiamate.length).toBe(1);
    });

    it("codice non valido: messaggio chiaro, il database non viene chiamato; codice sconosciuto: stesso messaggio", async () => {
      chiamate.length = 0;
      const r = await fetch(url("?t=%3Cscript%3E"));
      expect(r.status).toBe(400);
      const h = await r.text();
      expect(h).toContain("Il link non è valido");
      expect(h).not.toContain("<script>");
      expect(chiamate.length).toBe(0);
      risposta = { ok: false };
      const r2 = await fetch(url(), { method: "POST", body: new URLSearchParams({ t: T }) });
      risposta = { ok: true };
      expect(await r2.text()).toContain("Il link non è valido");
    });
  });
});
