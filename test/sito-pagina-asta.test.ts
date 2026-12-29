/**
 * Pagina della singola asta (Daniele, 28/12/2026). Stesso ordine su computer e telefono:
 *   1. titolo, indirizzo e foto;
 *   2. riquadro «Informazioni gratuite»: in evidenza offerta minima, data di vendita e termine per le offerte, poi gli
 *      altri dati, poi descrizione e documenti ufficiali. Un dato che manca non si mostra, nessuno è scritto due volte;
 *   3. riquadro «Che cosa aggiunge la Scheda Analisi»: un solo elenco e un solo pulsante (le voci sono provate in
 *      test/sito-pagine-scheda-analisi.test.ts);
 *   4. riquadro della consulenza gratuita, meno evidente, con il modulo che si apre al clic.
 * Niente lucchetti e nessun altro rimando alla Scheda Analisi dentro la pagina.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync("sito/app.js", "utf8");
const home = readFileSync("sito/index.html", "utf8");
const stile = readFileSync("sito/styles.css", "utf8");
const pezzo = (nome: string) => app.slice(app.indexOf(`// <${nome}>`), app.indexOf(`// </${nome}>`));
const riga = (nome: string) => app.split("\n").find((r) => r.startsWith(`  function ${nome}(`))!;
type Voce = { k: string; e: string; v: string; n: string; html?: boolean };
const f = new Function(
  `${riga("euro")}\n${riga("data")}\n${riga("ora")}\n${pezzo("scadute")}\n${pezzo("pagina")}; return { traGiorni, scontoStima, lottoTesto, inEvidenza, altriDati };`,
)() as {
  traGiorni: (s: unknown, adesso: string) => string; scontoStima: (a: object) => number; lottoTesto: (l: unknown) => string;
  inEvidenza: (a: object, adesso: string) => Voce[]; altriDati: (a: object) => [string, string, string?][];
};
const ADESSO = "2026-12-28T15:00";
// un'asta con tutti i dati e una con pochi
const RICCA = { id: 9000001, tip: "Appartamento", cat: "residenziale", com: "Latina", pr: "LT", ind: "Via Roma, 1", trib: "Latina", rge: "12/2024", lotto: "LOTTO UNICO",
  off: 30750, base: 41000, stima: 41000, rialzo: 2000, data: "2027-01-12T09:30", termine: "2027-01-11T12:00", mod: "Telematica asincrona", mq: 57, mqTipo: "commerciale",
  cam: 1, bagni: 1, vani: 3.5, piano: "rialzato", pianiEd: 6, asc: true, risc: "centralizzato", kw: ["balcone", "cantina"], stato: "discreto", anno: 1965, ape: "G", unita: 2,
  foto: 8, descrAi: "Descrizione." };
const POVERA = { id: 9000002, tip: "Negozio", cat: "commerciale", com: "Latina", pr: "LT", off: 104734.3, data: "2027-01-07T09:15", foto: 0 };
// la parte della pagina che riguarda la singola asta, senza i commenti
const vista = home.slice(home.indexOf('<main id="vista-scheda"'), home.indexOf("</main>", home.indexOf('<main id="vista-scheda"'))).replace(/<!--[\s\S]*?-->/g, "");
const disegna = app.slice(app.indexOf("  function disegnaScheda(a, d){"), app.indexOf("  function erroreDati(){"));

describe("informazioni gratuite: i tre dati in evidenza", () => {
  it("offerta minima, data di vendita e termine per le offerte, in quest'ordine", () => {
    expect(f.inEvidenza(RICCA, ADESSO)).toEqual([
      { k: "off", e: "Offerta minima", v: "€ 30.750", n: "" },
      { k: "data", e: "Data di vendita", v: "12/01/2027", n: "ore 09:30 · tra 15 giorni" },
      { k: "termine", e: "Termine offerte", v: "11/01/2027", n: "ore 12:00 · tra 14 giorni" },
    ]);
  });
  it("un dato che manca non si mostra: senza termine restano due voci, senza niente nessuna", () => {
    expect(f.inEvidenza(POVERA, ADESSO).map((x) => x.k)).toEqual(["off", "data"]);
    expect(f.inEvidenza({ id: 1 }, ADESSO)).toEqual([]);
    expect(f.inEvidenza({ id: 1, off: 0, data: "" }, ADESSO)).toEqual([]);
    expect(JSON.stringify(f.inEvidenza(POVERA, ADESSO))).not.toMatch(/–|null|undefined|NaN/);
  });
  it("termine sbagliato alla fonte: al suo posto il rimando al PVP, solo se il termine non c'è", () => {
    const v = f.inEvidenza({ ...POVERA, termVer: true }, ADESSO)[2];
    expect(v.k).toBe("verifica");
    expect(v.html).toBe(true);
    expect(v.v).toBe("Termine da verificare sul Portale delle Vendite Pubbliche");
    expect(f.inEvidenza({ ...RICCA, termVer: true }, ADESSO)[2].k).toBe("termine");
  });
  it("«oggi», «domani», «tra N giorni»: giorni di calendario; data passata o assente, niente", () => {
    expect(f.traGiorni("2026-12-28T23:00", ADESSO)).toBe("oggi");
    expect(f.traGiorni("2026-12-29T00:30", "2026-12-28T23:50")).toBe("domani");
    expect(f.traGiorni("2027-01-04T10:00", ADESSO)).toBe("tra 7 giorni");
    expect(f.traGiorni("2026-12-27T10:00", ADESSO)).toBe("");
    expect(f.traGiorni("", ADESSO)).toBe("");
    expect(f.traGiorni(null, ADESSO)).toBe("");
  });
});

describe("informazioni gratuite: gli altri dati", () => {
  it("nell'ordine deciso: prezzo base, valore di stima con lo sconto, rilancio, superficie, camere, bagni, tribunale, procedura, lotto", () => {
    const d = f.altriDati(RICCA);
    expect(d.map((x) => x[0])).toEqual(["Prezzo base", "Valore di stima", "Rilancio minimo", "Superficie", "Camere", "Bagni", "Tribunale", "Procedura", "Lotto",
      "Piano", "Riscaldamento", "Dotazioni", "Stato dell'immobile", "Anno di costruzione", "Classe energetica", "Unità nel lotto"]);
    expect(d.slice(0, 9)).toEqual([["Prezzo base", "€ 41.000"], ["Valore di stima", "€ 41.000", "offerta minima −25%"], ["Rilancio minimo", "€ 2.000"],
      ["Superficie", "57 m² commerciale"], ["Camere", "1"], ["Bagni", "1"], ["Tribunale", "Latina"], ["Procedura", "RGE 12/2024"], ["Lotto", "Unico"]]);
  });
  it("un dato che manca non si mostra: l'asta con pochi dati non ha righe vuote né trattini", () => {
    expect(f.altriDati(POVERA)).toEqual([]);
    expect(f.altriDati({ ...POVERA, base: 139645.73, trib: "Cosenza", rge: "265/2014", lotto: "1" })).toEqual(
      [["Prezzo base", "€ 139.646"], ["Tribunale", "Cosenza"], ["Procedura", "RGE 265/2014"], ["Lotto", "1"]]);
    for (const a of [POVERA, { ...POVERA, base: null, stima: null, rialzo: null, mq: null, cam: null, bagni: null, kw: [], unita: 1 }])
      expect(JSON.stringify(f.altriDati(a))).not.toMatch(/–|null|undefined|NaN/);
    // senza camere si dicono i vani, se ci sono; i bagni anche da soli
    expect(f.altriDati({ vani: 5.5, bagni: 2 })).toEqual([["Vani", "5,5"], ["Bagni", "2"]]);
  });
  it("lo sconto sul valore di stima: per difetto, solo se l'offerta minima è sotto la stima", () => {
    expect(f.scontoStima({ off: 30750, stima: 41000 })).toBe(25);
    expect(f.scontoStima({ off: 46064.87, stima: 154926 })).toBe(70);
    expect(f.scontoStima({ off: 41000, stima: 41000 })).toBe(0);
    expect(f.scontoStima({ off: 50000, stima: 41000 })).toBe(0);
    expect(f.scontoStima({ off: 30750 })).toBe(0);
    expect(f.altriDati({ off: 41000, stima: 41000 })).toEqual([["Valore di stima", "€ 41.000", ""]]);
  });
  it("lotto: accanto all'etichetta non si ripete la parola «lotto»", () => {
    expect(f.lottoTesto("LOTTO UNICO")).toBe("Unico");
    expect(f.lottoTesto("Lotto 2")).toBe("2");
    expect(f.lottoTesto("lotto n. 3")).toBe("3");
    expect(f.lottoTesto("1")).toBe("1");
    expect(f.lottoTesto("1-B")).toBe("1-B");
    expect(f.lottoTesto("LOTTO")).toBe("Lotto");
  });
  it("nessuna informazione due volte: titolo, comune, categoria e modalità stanno nell'intestazione, i tre dati in evidenza non tornano sotto", () => {
    const etichette = [...f.inEvidenza(RICCA, ADESSO).map((x) => x.e), ...f.altriDati(RICCA).map((x) => x[0])];
    expect(new Set(etichette).size).toBe(etichette.length);
    for (const no of ["Offerta minima", "Data di vendita", "Data e ora", "Termine offerte", "Modalità", "Comune", "Indirizzo", "Categoria"])
      expect(f.altriDati(RICCA).map((x) => x[0]), no).not.toContain(no);
    // sotto il titolo solo l'indirizzo: tribunale, procedura e lotto sono tra gli altri dati
    expect(disegna).toContain("$('sc-sotto').textContent = a.ind || ''; $('sc-sotto').hidden = !a.ind;");
    // ogni dato ha un solo posto nella pagina
    for (const id of ["sc-evidenza", "sc-dati", "sc-descr", "sc-leggi-perizia", "sc-avvertenza", "sc-voci", "sc-ricevi"])
      expect(vista.split(`id="${id}"`), id).toHaveLength(2);
    for (const vecchio of ["sc-off", "sc-stima", "sc-data\"", "sc-giorni", "sc-sintesi", "sc-fonte", "prezzo-box", "data-box"]) {
      expect(home, vecchio).not.toContain(vecchio);
      expect(app, vecchio).not.toContain(vecchio.replace('"', "'"));
    }
  });
});

describe("la pagina: ordine dei riquadri, uguale su computer e telefono", () => {
  it("titolo e indirizzo, foto, informazioni gratuite, Scheda Analisi, consulenza", () => {
    const ordine = ['id="h-scheda"', 'id="sc-sotto"', 'id="sc-galleria"', 'id="sc-gratis"', 'id="sc-analisi"', 'id="sc-consulenza"', 'id="consulenza"'].map((x) => vista.indexOf(x));
    expect(ordine.every((x) => x > 0)).toBe(true);
    expect([...ordine].sort((a, b) => a - b)).toEqual(ordine);
    // le foto solo se ci sono: senza foto il riquadro non si vede
    expect(disegna).toContain("$('sc-galleria').hidden = !a.foto;");
    // l'ordine sullo schermo è quello della pagina: nessuna regola lo cambia
    const regole = stile.split("\n").filter((r) => /\.(gratis|laterale|scheda-analisi|consulenza-box|colonne)\b/.test(r)).join("\n") + home.slice(home.indexOf("<style>"), home.indexOf("</style>"));
    expect(regole).not.toMatch(/(?<![a-z-])order\s*:|display\s*:\s*contents|row-reverse|column-reverse/);
  });
  it("dentro «Informazioni gratuite»: in evidenza, altri dati, descrizione, documenti ufficiali senza link al PVP e avviso sulla perizia", () => {
    const gratis = vista.slice(vista.indexOf('id="sc-gratis"'), vista.indexOf('<aside class="laterale"'));
    expect(gratis).toContain('<h2 id="h-gratis">Informazioni gratuite</h2>');
    const ordine = ['id="sc-evidenza"', 'id="sc-dati"', 'id="sc-nota-base"', 'id="sc-descr"', 'id="h-doc"', 'id="sc-leggi-perizia"', 'id="sc-avvertenza"'].map((x) => gratis.indexOf(x));
    // il link all'asta sul Portale non c'è: restano i dati della procedura, con cui i documenti si trovano
    expect(gratis).not.toMatch(/sc-pvp|href="https?:\/\/[^"]*giustizia/);
    expect(gratis).toContain("Sono pubblicati sul Portale delle Vendite Pubbliche: si trovano con il tribunale e il numero della procedura indicati qui sopra.");
    expect(ordine.every((x) => x > 0)).toBe(true);
    expect([...ordine].sort((a, b) => a - b)).toEqual(ordine);
    // la descrizione che manca non lascia un titolo vuoto
    expect(gratis).toContain('<div class="blocco" id="sc-descr-blocco" hidden>');
    expect(disegna).toContain("$('sc-descr').textContent = descr; $('sc-descr-blocco').hidden = !descr;");
    expect(app).not.toContain("Descrizione non disponibile");
    // resta l'avvertenza sull'intelligenza artificiale
    expect(gratis).toContain("Le informazioni sono elaborate con l'ausilio dell'intelligenza artificiale e possono contenere errori.");
  });
  it("la Scheda Analisi è nominata solo nel suo riquadro: niente lucchetti e nessun altro rimando dentro la pagina", () => {
    const riquadro = vista.slice(vista.indexOf('<section class="box scheda-analisi"'), vista.indexOf('<section class="box consulenza-box"'));
    expect(riquadro.match(/\{\{PRODOTTO\}\}/g)).toHaveLength(2);  // il titolo e il pulsante
    expect(vista.replace(riquadro, "")).not.toMatch(/Scheda Analisi|\{\{PRODOTT|analisi\.html/);
    // nemmeno nei testi che la pagina scrive da sola
    const scritti = (pezzo("pagina") + disegna).split("\n").map((r) => r.replace(/\/\/.*$/, "")).join("\n");
    expect(scritti).not.toMatch(/Scheda Analisi|\{\{PRODOTT/);
    expect(scritti.match(/analisi\.html/g)).toHaveLength(1);         // l'indirizzo del pulsante, con il numero dell'asta
    expect(vista + app).not.toMatch(/🔒|Disponibile nella Scheda Analisi/);
  });
});

describe("consulenza gratuita: riquadro separato, il modulo si apre al clic", () => {
  it("chiuso si vede solo il riquadro con il suo pulsante; il clic apre il modulo e porta al primo campo", () => {
    const riquadro = vista.slice(vista.indexOf('<section class="box consulenza-box"'), vista.indexOf('<form class="modulo" id="consulenza"'));
    expect(riquadro).toContain('<h2 id="h-cons">Consulenza gratuita</h2>');
    expect(riquadro).toContain('<button class="btn btn--secondary" type="button" id="sc-vai-modulo" aria-controls="consulenza">Richiedi consulenza</button>');
    expect(riquadro).not.toContain("btn--primary");                  // meno evidente del pulsante della Scheda Analisi
    expect(app).toContain("function apriModulo(si){ $('consulenza').hidden = !si; $('sc-consulenza').hidden = !!si; }");
    // a ogni asta il modulo riparte chiuso; in fondo alla home e nella pagina «Asta non più disponibile» è sempre aperto
    expect(app).toContain("else { if (f.parentNode !== fcCasa) fcCasa.insertBefore(f, fcDopo); apriModulo(false); }");
    expect(app).toContain("if (home) { $('consulenza-home').appendChild(f); astaCorrente = null; f.hidden = false; }");
    const chiusa = app.slice(app.indexOf("function disegnaChiusa"), app.indexOf("function disegnaScheda"));
    expect(chiusa).toContain("$('consulenza').hidden = false;");
    const clic = app.slice(app.indexOf("$('sc-vai-modulo').addEventListener('click'"), app.indexOf("function vista(){"));
    expect(clic).toContain("apriModulo(true);");
    expect(clic).toContain("$('c-nome').focus({ preventScroll: true });");
  });
  it("il link «Richiedi consulenza» delle card (…/consulenza) arriva con il modulo già aperto", () => {
    expect(app).toContain("if (alModulo) { apriModulo(true); $('consulenza').scrollIntoView(); $('c-nome').focus({ preventScroll: true }); }");
  });
  it("restano i due consensi, l'informativa privacy e il campo trappola", () => {
    const modulo = vista.slice(vista.indexOf('<form class="modulo" id="consulenza"'), vista.indexOf("</form>"));
    for (const t of ['id="c-ok-email"', 'id="c-ok-tel"', 'href="privacy.html"', 'class="trappola"', "Acconsento a essere contattato per email per la consulenza", "Acconsento a essere contattato per telefono per la consulenza"])
      expect(modulo, t).toContain(t);
  });
});

describe("telefono: i tre dati in evidenza restano in alto, anche con le foto", () => {
  it("sotto i 640 px le foto sono una grande e una riga di miniature; l'offerta minima occupa tutta la riga", () => {
    const tel = stile.match(/@media \(max-width:639px\)\{[^@]*/g)!.join("\n");
    expect(tel).toContain(".galleria:not(.galleria--vuota){grid-template-columns:repeat(4, minmax(0, 1fr));grid-auto-rows:56px}");
    expect(tel).toContain(".galleria:not(.galleria--vuota) a.grande{grid-column:1 / -1;grid-row:span 3}");
    expect(tel).toContain(".ev--off,.ev--verifica{grid-column:1 / -1}");
  });
  it("nessun testo tagliato: i valori lunghi vanno a capo, niente puntini né altezze fisse nei riquadri", () => {
    const regole = stile.split("\n").filter((r) => /^\.(ev|evidenza|gratis|blocco|consulenza-box)\b|^dl\.dati|^#sc-descr/.test(r)).join("\n");
    expect(regole).not.toMatch(/text-overflow|nowrap|overflow\s*:\s*hidden|line-clamp|max-height/);
    expect(regole).toContain(".ev--off strong,.ev--verifica strong{overflow-wrap:anywhere}");
    expect(regole).toContain("#sc-descr{line-height:1.7;overflow-wrap:anywhere}");
  });
});
