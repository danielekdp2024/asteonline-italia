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
let risposta: object = { ok: true, nuovo: true };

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
      req.on("end", () => { chiamate.push({ url: req.url, chiave: req.headers.apikey, corpo: JSON.parse(b) }); res.setHeader("content-type", "application/json"); res.end(JSON.stringify(risposta)); });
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
    expect(c.p_utm).toEqual({ utm_source: "facebook", utm_campaign: "ebook-dic" });
    expect(c.p_pagina).toBe("/il-prezzo-basso-non-basta.html");
    expect(c.p_ip_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("libro → lista_libro", async () => {
    chiamate.length = 0;
    await invia({ lista: "libro", email: "ada@esempio.it" });
    expect(chiamate[0].corpo.p_origine).toBe("lista_libro");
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

  it("errore del database tradotto in un messaggio chiaro", async () => {
    risposta = { ok: false, errore: "troppe_richieste" };
    const r = await invia({ email: "b@esempio.it" });
    risposta = { ok: true, nuovo: true };
    expect(r.http).toBe(429);
    expect(r.j.errore).toMatch(/riprova tra un'ora/);
  });
});
