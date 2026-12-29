/**
 * Il nome del prodotto a pagamento sta in un solo punto (Daniele, 29/12/2026): config/prodotto.json.
 * Nelle pagine di sito/ ci sono solo i segni {{PRODOTTO}} e {{PRODOTTI}}; il nome entra quando il sito viene preparato
 * per il caricamento (prova.ts per aoi-prova.it, pubblica.ts per il sito vero). Mai una pagina online con «{{…}}».
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CON_SEGNI, SENZA_SEGNI, conProdotto, leggiProdotto, segni, sitoPronto } from "../src/sito/prodotto.js";
import { INTERRUTTORI_PROVA, ProvaBloccata, conInterruttoriProva, preparaCartella } from "../src/sito/prova.js";
import { FILE_SITO } from "../src/sito/pubblica.js";
import { impronta } from "../src/sito/versioni.js";

const tutti = (c: string, base = c): string[] => readdirSync(c).flatMap((n) => {
  const p = join(c, n);
  return statSync(p).isDirectory() ? tutti(p, base) : [p.slice(base.length + 1)];
});
const p = leggiProdotto();

describe("il nome sta solo in config/prodotto.json", () => {
  it("nome e plurale ci sono, senza caratteri che romperebbero pagine e programmi", () => {
    expect(p.nome).toBe("Dossier Asta");
    expect(p.plurale).toBe("Dossier Asta");
    expect(p.nome + p.plurale).not.toMatch(/[<>{}"&']/);
  });
  it("nessun file di sito/ scrive il nome: solo i segni", () => {
    for (const f of tutti("sito").filter((f) => CON_SEGNI.test(f) && !SENZA_SEGNI.test(f) && !f.startsWith("dati/")))
      expect(readFileSync(join("sito", f), "utf8"), f).not.toContain(p.nome);
  });
  it("nei testi che il cliente legge non resta il nome vecchio (privacy.html non si tocca)", () => {
    for (const f of ["index.html", "analisi.html", "pagamento.html", "condizioni-di-vendita.html"]) {
      const letti = readFileSync(join("sito", f), "utf8").replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(letti, f).not.toMatch(/Sched[ae] Analisi/);
    }
    const app = readFileSync("sito/app.js", "utf8").replace(/\/\/.*$/gm, "");
    expect(app).not.toMatch(/Sched[ae] Analisi/);
  });
  it("articoli al maschile accanto ai segni: mai «la/le/della/nella/una {{PRODOTT…}}»", () => {
    for (const f of tutti("sito").filter((f) => CON_SEGNI.test(f) && !SENZA_SEGNI.test(f) && !f.startsWith("dati/")))
      expect(readFileSync(join("sito", f), "utf8"), f).not.toMatch(/\b(?:la|le|della|delle|nella|nelle|alla|alle|una|tua|tue)\s+(?:<[^>]+>)?\{\{PRODOTT/i);
  });
});

describe("sostituzione dei segni", () => {
  it("singolare e plurale; un segno sconosciuto ferma tutto", () => {
    expect(conProdotto("Ricevi il {{PRODOTTO}}: i primi 2 {{PRODOTTI}} sono gratuiti.", { nome: "Dossier Asta", plurale: "Dossier Asta" }))
      .toBe("Ricevi il Dossier Asta: i primi 2 Dossier Asta sono gratuiti.");
    expect(() => conProdotto("{{PRODOTO}}", p)).toThrow(/Segno sconosciuto/);
    expect(segni("a {{PRODOTTO}} b {{ x }}")).toEqual(["{{PRODOTTO}}", "{{ x }}"]);
  });
  it("il sito pronto: stesso elenco di file, nome al posto dei segni, nessun «{{» rimasto", () => {
    const pronto = sitoPronto("sito", p, FILE_SITO);
    const file = tutti("sito").filter((f) => FILE_SITO.some((v) => f === v || f.startsWith(v + "/")));
    expect(tutti(pronto).sort()).toEqual(file.sort());
    expect(tutti(pronto).some((f) => f.startsWith("dati/"))).toBe(false);          // dati e foto non si copiano
    for (const f of file.filter((f) => CON_SEGNI.test(f) && !SENZA_SEGNI.test(f) && !f.startsWith("dati/")))
      expect(readFileSync(join(pronto, f), "utf8"), f).not.toMatch(/\{\{[A-Z_]+\}\}/);
    const home = readFileSync(join(pronto, "index.html"), "utf8");
    expect(home).toContain('<h2 id="h-analisi">Che cosa puoi ottenere acquistando il Dossier Asta</h2>');
    expect(home).toContain('href="analisi.html">Ricevi il Dossier Asta</a>');
    expect(readFileSync(join(pronto, "pagamento.html"), "utf8")).toContain("<title>Acquista i Dossier Asta | ASTEONLINE ITALIA</title>");
    expect(readFileSync(join(pronto, "analizza.php"), "utf8")).toContain("Per ricevere il Dossier Asta devi accettare");
    // privacy.html non ha segni: esce identica
    expect(readFileSync(join(pronto, "privacy.html"), "utf8")).toBe(readFileSync("sito/privacy.html", "utf8"));
  });
  it("i ?v= si ricalcolano sui file pronti: se cambia il nome cambia il link a app.js", () => {
    const sito = mkdtempSync(join(tmpdir(), "sito-finto-"));
    writeFileSync(join(sito, "index.html"), '<script src="app.js?v=00000000"></script><p>Il {{PRODOTTO}}</p>');
    writeFileSync(join(sito, "app.js"), "var n = '{{PRODOTTO}}';");
    const uno = sitoPronto(sito, { nome: "Uno", plurale: "Uni" }), due = sitoPronto(sito, { nome: "Due", plurale: "Dui" });
    const v = (c: string) => readFileSync(join(c, "index.html"), "utf8").match(/app\.js\?v=([0-9a-f]+)/)![1];
    expect(v(uno)).toBe(impronta(join(uno, "app.js")));
    expect(v(uno)).not.toBe(v(due));
    expect(readFileSync(join(due, "index.html"), "utf8")).toContain("<p>Il Due</p>");
  });
  it("il giro del sito vero carica dalla copia pronta, non da sito/ così com'è", () => {
    const pubblica = readFileSync("src/sito/pubblica.ts", "utf8");
    expect(pubblica).toContain("const sito = soloDati ? SITO : sitoPronto(SITO, undefined, FILE_SITO);");
    expect(pubblica).toContain("const p = join(sito, f);");
    expect(pubblica).not.toMatch(/join\(SITO, f\)/);
  });
});

describe("sito di prova: nome e interruttori", () => {
  it("la cartella preparata ha il nome, il noindex e «solo residenziale» acceso; nel repository resta spento", () => {
    const uscita = mkdtempSync(join(tmpdir(), "prova-nome-"));
    preparaCartella("sito", uscita, { utente: "u", impronta: "$2y$10$abcdefghijklmnopqrstuuJ0Z1Z2Z3Z4Z5Z6Z7Z8Z9Z0Z1Z2Z3Z4Z5Z6", percorsoHtpasswd: "/web/htdocs/www.aoi-prova.it/home/.htpasswd" });
    const home = readFileSync(join(uscita, "index.html"), "utf8");
    expect(home).toContain("Che cosa puoi ottenere acquistando il Dossier Asta");
    expect(home).toMatch(/<meta name="robots" content="noindex/);
    expect(home).not.toMatch(/\{\{[A-Z_]+\}\}/);
    const f = readFileSync(join(uscita, "funzioni-scheda.js"), "utf8");
    expect(f).toMatch(/soloResidenziale: true\b/);
    expect(home).toContain(`funzioni-scheda.js?v=${impronta(join(uscita, "funzioni-scheda.js"))}`);
    expect(readFileSync("sito/funzioni-scheda.js", "utf8")).toMatch(/soloResidenziale: false\b/);
    expect(INTERRUTTORI_PROVA).toEqual(["soloResidenziale"]);
    // imposte e planimetria non si promettono finché non ci sono
    expect(f).toMatch(/costoTotale: false, paginaPerizia: false, planimetria: false/);
  });
  it("se l'interruttore non si trova la pubblicazione si ferma", () => {
    expect(() => conInterruttoriProva("var F = { costoTotale: false };")).toThrow(ProvaBloccata);
    expect(conInterruttoriProva("var F = { soloResidenziale: false, esempio: '' };")).toBe("var F = { soloResidenziale: true, esempio: '' };");
  });
});

describe("testi del legale del 29/12/2026 (condizioni, punto 2) e pagina di acquisto", () => {
  const condizioni = conProdotto(readFileSync("sito/condizioni-di-vendita.html", "utf8"), { nome: "Dossier Asta", plurale: "Dossier Asta" });
  const acquisto = conProdotto(readFileSync("sito/pagamento.html", "utf8"), { nome: "Dossier Asta", plurale: "Dossier Asta" });
  it("il testo del legale c'è parola per parola", () => {
    for (const frase of [
      'Il "Dossier Asta" costituisce un elaborato informativo autonomo e non sostituisce la documentazione ufficiale della procedura giudiziaria. Può contenere informazioni e immagini tratte dagli atti pubblicati.',
      "Le immagini eventualmente presenti nel Dossier Asta possono essere oggetto di elaborazione grafica, anche mediante strumenti di intelligenza artificiale, e hanno finalità esclusivamente illustrative.",
      "Per la verifica dell'effettivo stato dei luoghi e delle caratteristiche dell'immobile si rimanda alla documentazione ufficiale della procedura e al sopralluogo.",
    ]) expect(condizioni).toContain(frase);
  });
  it("le frasi tolte non ci sono più: «non riproduce i documenti» e «perizia pubblicata su»", () => {
    expect(condizioni).not.toMatch(/non mostra, non allega|solo dati estratti|perizia pubblicata su|portale diverso dal PVP/);
  });
  it("l'avviso sull'AI citato è quello scritto davvero nel PDF e nella mail (servizio: scheda.AVVERTENZA)", () => {
    expect(condizioni).toContain(
      "riporta l'avviso: «Le informazioni sono elaborate con l'ausilio dell'intelligenza artificiale e possono contenere errori. Prima di presentare un'offerta verifica sempre la documentazione ufficiale dell'asta sul Portale delle Vendite Pubbliche.»",
    );
    expect(condizioni).not.toContain("I dati provengono da fonti pubbliche");
  });
  it("la data della versione non cambia finché le condizioni non vanno online", () => {
    expect(condizioni).toContain("Versione in vigore dal 10 dicembre 2026");
  });
  it("prima del pagamento: il Dossier è disponibile per gli immobili residenziali; la precisazione sulle immagini non sta nelle pagine pubbliche", () => {
    const intro = acquisto.slice(acquisto.indexOf('<p id="intro">'), acquisto.indexOf("</p>", acquisto.indexOf('<p id="intro">')));
    expect(intro).toContain("Il Dossier Asta è disponibile per gli immobili residenziali.");
    for (const pagina of ["sito/index.html", "sito/app.js", "sito/analisi.html", "sito/pagamento.html"])
      expect(readFileSync(pagina, "utf8")).not.toMatch(/Immagini illustrative|elaborazione grafica/);
  });
});
