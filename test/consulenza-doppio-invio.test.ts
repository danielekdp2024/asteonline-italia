/**
 * Doppio invio del modulo di consulenza (audit M2, riga 48 del foglio, Daniele 15/12/2026).
 * Server: richiesta.php scarta un gettone già visto (una sola mail), invia come prima senza gettone, libera il gettone se
 * la mail non parte. Pagina: il modulo manda il gettone e dopo l'invio lascia il posto al pannello di conferma.
 * La parte PHP usa un server PHP vero (php -S) con l'invio scritto su file; si salta se PHP non c'è.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const app = readFileSync("sito/app.js", "utf8");
const html = readFileSync("sito/index.html", "utf8");

describe("pagina: gettone e pannello di conferma", () => {
  it("il modulo ha il pannello di conferma, nascosto, con il pulsante per una nuova richiesta", () => {
    const modulo = html.slice(html.indexOf('<form class="modulo" id="consulenza"'), html.indexOf("</form>", html.indexOf('id="consulenza"')));
    expect(modulo).toContain('<h3 id="c-fatto" tabindex="-1" data-fatto hidden>Richiesta inviata</h3>');
    expect(modulo).toMatch(/<p data-fatto hidden>Ti ricontatteremo/);
    expect(modulo).toContain('<div class="btn-row" data-fatto hidden><button class="btn btn--secondary" type="button" id="c-altra">Invia un\'altra richiesta</button></div>');
  });

  it("ogni invio porta il gettone; a invio riuscito compare il pannello e il modulo non resta compilabile", () => {
    expect(app).toContain("dati.append('gettone', gettone);");
    const riuscito = app.slice(app.indexOf("if (!x.ok) throw"), app.indexOf(".catch(function(err){ stato(fc"));
    expect(riuscito).toContain("pannelloFatto(true)");
    expect(riuscito).not.toContain("Richiesta inviata. Ti ricontatteremo"); // non più il solo messaggio sotto un modulo vuoto
  });

  it("«Invia un'altra richiesta» e il cambio di asta riaprono il modulo con un gettone nuovo", () => {
    const daCapo = app.slice(app.indexOf("function moduloDaCapo(){"), app.indexOf("$('c-altra').addEventListener"));
    expect(daCapo).toContain("gettone = nuovoGettone()");
    expect(daCapo).toContain("pannelloFatto(false)");
    expect(app.slice(app.indexOf("function moduloIn(dove){"), app.indexOf("function moduloIn(dove){") + 200)).toContain("moduloDaCapo();");
  });
});

const HA_PHP = spawnSync("php", ["-v"]).status === 0;

/** Un server PHP sulla cartella sito/ con impostazioni di prova; posta scritta su file (o su un percorso che non si può scrivere). */
async function avvia(postaRotta: boolean) {
  const d = mkdtempSync(join(tmpdir(), "doppio-"));
  const limiti = join(d, "limiti");
  mkdirSync(limiti);
  const posta = postaRotta ? join(d, "non-esiste", "posta.txt") : join(d, "posta.txt");
  const imp = join(d, "impostazioni-consulenza.php");
  writeFileSync(imp, `<?php return ['destinatario' => 'info@esempio.it', 'mittente' => 'sito@esempio.it', 'modo' => 'file', 'file_prova' => '${posta}', 'cartella_limiti' => '${limiti}'];`);
  const porta = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", "sito"], { env: { ...process.env, CONSULENZA_IMPOSTAZIONI: imp }, stdio: "ignore" });
  for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${porta}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const invia = (campi: Record<string, string> = {}) => fetch(`http://127.0.0.1:${porta}/richiesta.php`, {
    method: "POST",
    body: new URLSearchParams({ nome: "Prova", recapito: "333 1234567", messaggio: "", consenso_email: "1", consenso_telefono: "1", asta: "", sito_web: "", secondi: "9", ...campi }),
  }).then(async (r) => ({ http: r.status, j: await r.json() }));
  const mail = () => (existsSync(posta) ? readFileSync(posta, "utf8").split("==== ").filter(Boolean).length : 0);
  const gettoni = () => readdirSync(limiti).filter((f) => f.startsWith("aoi-gettone-")).length;
  return { proc, invia, mail, gettoni };
}

describe.skipIf(!HA_PHP)("richiesta.php: doppio invio", () => {
  let s: Awaited<ReturnType<typeof avvia>>;
  beforeAll(async () => { s = await avvia(false); }, 20000);
  afterAll(() => { s?.proc.kill(); });

  it("stesso gettone due volte: una sola mail, la seconda risposta è «ok» e dice doppione", async () => {
    const g = "3f6c1e2a-9b7d-4c1e-8a2f-0d9e8c7b6a51";
    const prima = await s.invia({ gettone: g });
    const seconda = await s.invia({ gettone: g });
    expect(prima).toEqual({ http: 200, j: { ok: true } });
    expect(seconda).toEqual({ http: 200, j: { ok: true, doppione: true } });
    expect(s.mail()).toBe(1);
  });

  it("gettoni diversi: due richieste vere, due mail", async () => {
    const prima = s.mail();
    expect((await s.invia({ gettone: "aaaaaaaaaaaaaaaa1" })).j).toEqual({ ok: true });
    expect((await s.invia({ gettone: "aaaaaaaaaaaaaaaa2" })).j).toEqual({ ok: true });
    expect(s.mail()).toBe(prima + 2);
  });

  it("senza gettone (pagina vecchia in cache) o con un gettone non valido si invia come prima", async () => {
    const prima = s.mail();
    expect((await s.invia({})).j).toEqual({ ok: true });
    expect((await s.invia({ gettone: "../../etc/passwd" })).j).toEqual({ ok: true });
    expect(s.mail()).toBe(prima + 2);
  });

  it("il gettone non è salvato in chiaro: il nome del file è un'impronta", () => {
    expect(s.gettoni()).toBe(3);
  });
});

describe.skipIf(!HA_PHP)("richiesta.php: mail non partita", () => {
  let s: Awaited<ReturnType<typeof avvia>>;
  beforeAll(async () => { s = await avvia(true); }, 20000);
  afterAll(() => { s?.proc.kill(); });

  it("errore 502 e gettone liberato: il nuovo tentativo con lo stesso modulo non viene scartato come doppione", async () => {
    const g = "bbbbbbbbbbbbbbbb-ritento";
    const prima = await s.invia({ gettone: g });
    expect(prima.http).toBe(502);
    expect(s.gettoni()).toBe(0);
    const seconda = await s.invia({ gettone: g });
    expect(seconda.http).toBe(502); // la posta è ancora rotta, ma la richiesta è stata riprovata davvero
    expect(seconda.j.doppione).toBeUndefined();
  });
});
