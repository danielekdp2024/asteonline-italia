/**
 * #consulenza-ebook (Daniele, 13/12): testi propri sopra il modulo della home e origine «ebook» nella richiesta.
 * La parte PHP usa un server PHP vero (php -S) con l'invio scritto su file; si salta se PHP non c'è.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const app = readFileSync("sito/app.js", "utf8");
const pezzo = app.slice(app.indexOf("// <consulenza>"), app.indexOf("// </consulenza>"));
const testiConsulenza = new Function(`${pezzo}; return testiConsulenza;`)() as (h: string) => { titolo: string; testo: string; origine: string } | null;
const origineRichiesta = new Function(`${pezzo}; return origineRichiesta;`)() as (cerca: string, suAsta: boolean, daVista: string) => string;

describe("origine della richiesta di consulenza (22/12/2026)", () => {
  it("«mail» e «scheda» dal link, «pagina» dalla pagina di un'asta, «ebook» dalla sua vista, altrimenti vuota", () => {
    expect(origineRichiesta("?da=mail", false, "")).toBe("mail");
    expect(origineRichiesta("?da=scheda", false, "")).toBe("scheda");
    expect(origineRichiesta("?utm_source=x&da=mail&y=1", true, "ebook")).toBe("mail");     // il link di arrivo vale più della pagina
    expect(origineRichiesta("", true, "")).toBe("pagina");
    expect(origineRichiesta("", true, "ebook")).toBe("pagina");
    expect(origineRichiesta("", false, "ebook")).toBe("ebook");
    expect(origineRichiesta("", false, "")).toBe("");
    for (const altro of ["?da=altro", "?da=mailx", "?da=", "?xda=mail", "?da=<script>"]) expect(origineRichiesta(altro, false, "")).toBe("");
  });
  it("il modulo la manda a richiesta.php", () => {
    expect(app).toContain("dati.append('origine', origineRichiesta(location.search, !!astaCorrente, origineConsulenza));");
  });
});

describe("vista #consulenza-ebook", () => {
  it("titolo e sottotitolo dell'ebook solo con #consulenza-ebook", () => {
    const t = testiConsulenza("consulenza-ebook")!;
    expect(t.titolo).toBe("Stai pensando di comprare in asta?");
    expect(t.testo).toBe("Hai letto la guida e vuoi capire se l'immobile che hai in mente è un'occasione o un problema? Richiedi una consulenza: la prima è sempre gratuita. Ti ricontatteremo nel più breve tempo possibile.");
    expect(t.origine).toBe("ebook");
    for (const h of ["consulenza", "", "home", "cerca?zona=Roma", "asta/123", "asta/123/consulenza"]) expect(testiConsulenza(h)).toBeNull();
  });
  it("la home tiene i testi di adesso e il paragrafo ha l'id che app.js usa", () => {
    const html = readFileSync("sito/index.html", "utf8");
    expect(html).toContain('<h2 id="h-chiusura">Non hai trovato quello che cerchi?</h2>');
    expect(html).toMatch(/<p class="muted measure" id="p-chiusura">Hai un dubbio su un'asta/);
    expect(app).toContain("h === 'consulenza' || h === 'consulenza-ebook'");
  });
});

const HA_PHP = spawnSync("php", ["-v"]).status === 0;
let php: ChildProcess, porta = 0, uscita = "", cartella = "";

describe.skipIf(!HA_PHP)("richiesta.php: origine della richiesta", () => {
  beforeAll(async () => {
    const d = mkdtempSync(join(tmpdir(), "cons-"));
    uscita = join(d, "posta.txt"); cartella = d;
    const imp = join(d, "impostazioni-consulenza.php");
    writeFileSync(imp, `<?php return ['destinatario' => 'info@esempio.it', 'mittente' => 'sito@esempio.it', 'modo' => 'file', 'file_prova' => '${uscita}', 'cartella_limiti' => '${d}'];`);
    porta = 20000 + Math.floor(Math.random() * 20000);
    php = spawn("php", ["-S", `127.0.0.1:${porta}`, "-t", "sito"], { env: { ...process.env, CONSULENZA_IMPOSTAZIONI: imp }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${porta}/libro.html`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  }, 20000);
  afterAll(() => { php?.kill(); });

  const invia = (campi: Record<string, string>) => fetch(`http://127.0.0.1:${porta}/richiesta.php`, {
    method: "POST",
    body: new URLSearchParams({ nome: "Mario", recapito: "333 1234567", messaggio: "", consenso_email: "1", consenso_telefono: "1", asta: "", sito_web: "", secondi: "9", ...campi }),
  }).then(async (r) => ({ http: r.status, j: await r.json() }));

  it("dall'ebook: oggetto e riga «Origine» dicono ebook; dal sito: origine sito; valori diversi ignorati", async () => {
    expect((await invia({ origine: "ebook", pagina: "https://www.asteonlineitalia.it/#consulenza-ebook" })).j.ok).toBe(true);
    expect((await invia({ origine: "", pagina: "https://www.asteonlineitalia.it/#consulenza" })).j.ok).toBe(true);
    expect((await invia({ origine: "<script>" })).j.ok).toBe(true);
    const mail = readFileSync(uscita, "utf8").split("==== ").filter(Boolean);
    expect(mail[0]).toContain("Oggetto: Richiesta di consulenza dall'ebook «Il prezzo basso non basta»");
    expect(mail[0]).toContain("Origine: ebook «Il prezzo basso non basta» (link della mail)");
    expect(mail[1]).toContain("Oggetto: Richiesta di consulenza (senza asta specifica)");
    expect(mail[1]).toContain("Origine: sito");
    expect(mail[2]).toContain("Origine: sito");
    expect(mail[2]).not.toContain("<script>");
  });

  it("«pagina», «mail» e «scheda»: riga «Origine» e contatore per giorno e origine, solo numeri", async () => {
    expect((await invia({ origine: "pagina", nome: "Ada Bianchi", recapito: "ada@esempio.it" })).j.ok).toBe(true);
    expect((await invia({ origine: "mail" })).j.ok).toBe(true);
    const mail = readFileSync(uscita, "utf8").split("==== ").filter(Boolean);
    expect(mail[3]).toContain("Origine: pagina di un'asta");
    expect(mail[3]).toContain("Richieste di oggi per origine, questa compresa: sito 2 · ebook 1 · pagina 1 · mail 0 · scheda 0");
    expect(mail[4]).toContain("Origine: link di una nostra mail");
    expect(mail[4]).toContain("Richieste di oggi per origine, questa compresa: sito 2 · ebook 1 · pagina 1 · mail 1 · scheda 0");
    expect(mail[3]).toContain("Oggetto: Richiesta di consulenza (senza asta specifica)");
    const testo = readFileSync(join(cartella, "aoi-consulenze-conteggio.json"), "utf8");
    const conteggio = JSON.parse(testo) as Record<string, Record<string, number>>;
    const oggi = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
    expect(conteggio).toEqual({ [oggi]: { sito: 2, ebook: 1, pagina: 1, mail: 1 } });
    // nel file solo date, sigle e numeri: niente nomi, recapiti o indirizzi
    expect(testo).toMatch(/^[\[\]{}":,0-9a-z-]+$/);
    expect(testo).not.toMatch(/Ada|Mario|esempio|333/);
  });
});
