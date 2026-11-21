/**
 * Collauda `sito/area/avviso.php`, l'email allo staff quando un cliente invia una richiesta.
 * Avvia il PHP vero (server incorporato) e, al posto di Supabase, un piccolo server che risponde
 * come le viste `mie_richieste` / `mie_analisi`. L'email finisce in un file (modo 'file').
 * Se sul computer non c'è PHP i test vengono saltati.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
const GETTONE = "gettone-di-prova-valido-1234567890";
const CHIAVE = "chiave-pubblica-di-prova";

let cartella: string, filePosta: string, finto: Server, php: ChildProcess, base: string;
/** Le righe che il finto Supabase restituisce a chi presenta il gettone giusto. */
const righe: Record<string, any[]> = { mie_richieste: [], mie_analisi: [], mio_profilo: [] };
let spento = false;

const posta = () => (existsSync(filePosta) ? readFileSync(filePosta, "utf8") : "");
const quante = () => posta().split("==== ").length - 1;
async function avvisa(campi: Record<string, string>, metodo = "POST") {
  const r = await fetch(`${base}/avviso.php`, metodo === "POST" ? { method: "POST", body: new URLSearchParams(campi) } : {});
  return { codice: r.status, ...(await r.json()) } as { codice: number; ok: boolean; inviato?: boolean; errore?: string };
}
const libera = () => new Promise<number>((ok) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as AddressInfo).port; s.close(() => ok(p)); });
});

describe.skipIf(!HA_PHP)("avviso allo staff (avviso.php)", () => {
  beforeAll(async () => {
    cartella = mkdtempSync(join(tmpdir(), "aoi-avviso-"));
    filePosta = join(cartella, "posta.txt");

    finto = createServer((req, res) => {
      const u = new URL(req.url ?? "/", "http://x");
      const vista = u.pathname.replace("/rest/v1/", "");
      res.setHeader("Content-Type", "application/json");
      if (spento) { res.statusCode = 503; return res.end("{}"); }
      if (req.headers.apikey !== CHIAVE || req.headers.authorization !== `Bearer ${GETTONE}`) { res.statusCode = 401; return res.end("{}"); }
      if (vista === "mio_profilo") return res.end(JSON.stringify(righe.mio_profilo));
      const id = (u.searchParams.get("id") ?? "").replace("eq.", "");
      res.end(JSON.stringify((righe[vista] ?? []).filter((r) => String(r.id) === id)));
    });
    await new Promise<void>((ok) => finto.listen(0, "127.0.0.1", ok));
    const portaFinto = (finto.address() as AddressInfo).port;

    const impostazioni = join(cartella, "impostazioni.php");
    writeFileSync(impostazioni, `<?php return ${JSON.stringify({
      destinatario: "staff@example.test", mittente: "sito@example.test", modo: "file", file_prova: filePosta,
      cartella_limiti: cartella, supabase_url: `http://127.0.0.1:${portaFinto}`, supabase_chiave: CHIAVE,
    }).replace(/^\{/, "[").replace(/\}$/, "]").replace(/":/g, '"=>')};`);

    const porta = await libera();
    base = `http://127.0.0.1:${porta}`;
    php = spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", join(__dirname, "..", "sito", "area")],
      { env: { ...process.env, CONSULENZA_IMPOSTAZIONI: impostazioni }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) {
      try { await fetch(`${base}/avviso.php`); return; } catch { await new Promise((ok) => setTimeout(ok, 100)); }
    }
    throw new Error("Il server PHP non è partito");
  }, 20_000);

  afterAll(() => {
    php?.kill();
    finto?.close();
    if (cartella) rmSync(cartella, { recursive: true, force: true });
  });

  it("rifiuta le chiamate che non sono un invio", async () => {
    expect((await avvisa({}, "GET")).codice).toBe(405);
  });

  it("rifiuta tipo, numero o gettone scritti male", async () => {
    expect((await avvisa({ tipo: "altro", id: "1", gettone: GETTONE })).codice).toBe(400);
    expect((await avvisa({ tipo: "richiesta", id: "1 or 1=1", gettone: GETTONE })).codice).toBe(400);
    expect((await avvisa({ tipo: "richiesta", id: "1", gettone: "corto" })).codice).toBe(400);
    expect(quante()).toBe(0);
  });

  it("senza un accesso valido non spedisce nulla", async () => {
    righe.mie_richieste = [{ id: 1, tipo: "consulenza", id_annuncio: 4657704, creato_il: new Date().toISOString() }];
    const r = await avvisa({ tipo: "richiesta", id: "1", gettone: "gettone-inventato-da-un-estraneo-000" });
    expect(r.codice).toBe(403);
    expect(quante()).toBe(0);
  });

  it("non spedisce per una richiesta che non è di chi chiama", async () => {
    const r = await avvisa({ tipo: "richiesta", id: "999", gettone: GETTONE });
    expect(r.codice).toBe(404);
    expect(quante()).toBe(0);
  });

  it("spedisce l'avviso di una consulenza, una volta sola, con nome e telefono presi dal database", async () => {
    righe.mio_profilo = [{ nome: "Mario", cognome: "Rossi", telefono: "333 1112223\nBcc: altri@example.test" }];
    righe.mie_richieste = [{ id: 1, tipo: "consulenza", id_annuncio: 4657704, messaggio: "Messaggio riservato del cliente",
      creato_il: new Date().toISOString() }];
    const r = await avvisa({ tipo: "richiesta", id: "1", gettone: GETTONE, nome: "Nome Falso", telefono: "000", messaggio: "testo dal browser" });
    expect(r).toMatchObject({ codice: 200, ok: true, inviato: true });
    const email = posta();
    expect(email).toContain("A: staff@example.test");
    expect(email).toContain("Oggetto: Richiesta di consulenza n. 1 (asta 4657704)");
    expect(email).toContain("/gestione/richieste.html");
    expect(email).toContain("Cliente: Mario Rossi");
    expect(email).toContain("Telefono: 333 1112223 Bcc: altri@example.test\n"); // su una riga sola: niente righe aggiunte
    expect(email).not.toMatch(/Nome Falso|testo dal browser|Messaggio riservato/);
    expect(email).not.toContain(GETTONE);

    expect(await avvisa({ tipo: "richiesta", id: "1", gettone: GETTONE })).toMatchObject({ ok: true, inviato: false });
    expect(quante()).toBe(1);
  });

  it("avvisa anche per la cancellazione dell'account e per l'analisi della perizia", async () => {
    righe.mio_profilo = [{ nome: "Giulia", cognome: null, telefono: null }]; // telefono non presente
    righe.mie_richieste = [{ id: 2, tipo: "cancellazione", id_annuncio: null, creato_il: new Date().toISOString() }];
    righe.mie_analisi = [{ id: 2, id_annuncio: 4567080, richiesta_il: new Date().toISOString() }];
    expect((await avvisa({ tipo: "richiesta", id: "2", gettone: GETTONE })).inviato).toBe(true);
    expect((await avvisa({ tipo: "analisi", id: "2", gettone: GETTONE })).inviato).toBe(true);
    const email = posta();
    expect(email).toContain("Oggetto: Richiesta di cancellazione dell'account n. 2");
    expect(email).toContain("Cliente: Giulia\n");
    expect(email).toContain("Telefono: (non presente)");
    expect(email).toContain("Oggetto: Richiesta di analisi della perizia n. 2 (asta 4567080)");
    expect(quante()).toBe(3);
  });

  it("non spedisce per una richiesta vecchia", async () => {
    righe.mie_richieste = [{ id: 3, tipo: "consulenza", id_annuncio: null, creato_il: new Date(Date.now() - 3_600_000).toISOString() }];
    expect(await avvisa({ tipo: "richiesta", id: "3", gettone: GETTONE })).toMatchObject({ ok: true, inviato: false });
    expect(quante()).toBe(3);
  });

  it("se il database non risponde lo dice, e si può riprovare", async () => {
    righe.mie_richieste = [{ id: 4, tipo: "contatto", id_annuncio: null, creato_il: new Date().toISOString() }];
    spento = true;
    expect((await avvisa({ tipo: "richiesta", id: "4", gettone: GETTONE })).codice).toBe(502);
    spento = false;
    expect((await avvisa({ tipo: "richiesta", id: "4", gettone: GETTONE })).inviato).toBe(true);
    expect(posta()).toContain("Oggetto: Richiesta di contatto n. 4");
  });
});
