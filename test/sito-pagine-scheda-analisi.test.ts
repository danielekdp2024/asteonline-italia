/**
 * Pagine del sito dopo le decisioni di Daniele del 21/12/2026: occupazione e conformità stanno solo nella Scheda Analisi.
 * Qui i testi approvati (card, pagina dell'asta, home, pagamento) e le piccole funzioni che li scrivono.
 * Il controllo sui valori veri nei file pubblici è in test/sito-valori-veri.test.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { planimetriePronte } from "../src/sito/pubblico.js";

const app = readFileSync("sito/app.js", "utf8");
const home = readFileSync("sito/index.html", "utf8");
const pagamento = readFileSync("sito/pagamento.html", "utf8");
const LINK_PVP = "Link diretto all'asta sul Portale delle Vendite Pubbliche";
const analisi = readFileSync("sito/analisi.html", "utf8");
const pezzo = (testo: string, nome: string) => testo.slice(testo.indexOf(`// <${nome}>`), testo.indexOf(`// </${nome}>`));
const { vociScheda, planimetriaInScheda, storiaInScheda, notaPrezzoBase, LEGGI_PERIZIA } = new Function(
  `${pezzo(app, "punti")}; return { vociScheda, planimetriaInScheda, storiaInScheda, notaPrezzoBase, LEGGI_PERIZIA };`)() as {
  vociScheda: (f: unknown, a: unknown) => string[]; storiaInScheda: (f: unknown, a: unknown) => boolean;
  notaPrezzoBase: (a: unknown) => string; LEGGI_PERIZIA: string;
  planimetriaInScheda: (f: unknown, a: unknown) => boolean };

// Interruttori di sito/funzioni-scheda.js: il testo che il visitatore vede con un dato insieme di voci accese.
type Voci = { costoTotale?: boolean; paginaPerizia?: boolean; planimetria?: boolean; storia?: boolean; esempio?: string };
const funzioni = readFileSync("sito/funzioni-scheda.js", "utf8");
const SPENTE: Voci = JSON.parse(funzioni.match(/var F = (\{[^}]*\});/)![1].replace(/'/g, '"').replace(/(\w+):/g, '"$1":'));
function visibile(html: string, voci: Voci): string {
  const v = voci as Record<string, unknown>;
  return html
    .replace(/<(span|li|a)([^>]*) data-se="(\w+)"[^>]*>([\s\S]*?)<\/\1>/g, (_t, tag, _a, k, dentro) => (v[k] ? `<${tag}>${dentro}</${tag}>` : ""))
    .replace(/<(span|li|a)([^>]*) data-senza="(\w+)"[^>]*>([\s\S]*?)<\/\1>/g, (_t, tag, _a, k, dentro) => (v[k] ? "" : `<${tag}>${dentro}</${tag}>`))
    .replace(/<[^>]+>/g, "").replace(/[ \t]+/g, " ");
}
const ACCESE: Voci = { costoTotale: true, paginaPerizia: true, planimetria: true, storia: true, esempio: "assets/esempio.pdf" };
const descrizioneOfferta = new Function(`${pezzo(pagamento, "offerta")}; return descrizioneOfferta;`)() as (p: object) => string;

describe("punti di attenzione: i testi", () => {
  it("punti di attenzione solo a pagamento: nessun numero e nessun «Almeno N» in card e pagine", () => {
    for (const x of [app, home, pagamento, analisi]) {
      expect(x).not.toMatch(/Almeno \d|Almeno ' \+|punt[oi] di attenzione trovat/);     // «almeno 1 camera» della ricerca resta
      expect(x).not.toMatch(/\bnpa\b|puntiCard|puntiPagina/);
    }
    expect(home).not.toContain('id="sc-punti"');
    expect(app).not.toContain("badge(a)");
  });
  it("voci del riquadro «Che cosa aggiunge la Scheda Analisi»: uguali per tutte le aste, salvo categoria e interruttori", () => {
    const casa = { cat: "residenziale" };
    // Daniele, 29/12/2026: solo ciò che il PDF contiene davvero; imposte e planimetria non si promettono finché non ci sono
    const PRIMA = ["La perizia spiegata in parole semplici, con le pagine", "Abusi, difformità e situazione urbanistica",
      "Chi occupa la casa e che cosa comporta", "Costi indicati nei documenti"];
    const DOPO = ["Come si partecipa, passo per passo, con date e cauzione", "Differenza tra prezzo base e offerta minima",
      "Domande per il custode o il delegato", "Lista da stampare per il sopralluogo"];
    expect(vociScheda(SPENTE, casa)).toEqual([...PRIMA, ...DOPO, LINK_PVP]);
    // le voci sono le stesse per ogni abitazione: non dipendono da niente che venga dalla perizia
    expect(vociScheda(SPENTE, { ...casa, npa: 3, grave: true, descrAi: null })).toEqual(vociScheda(SPENTE, casa));
    expect(vociScheda(SPENTE, { cat: "commerciale" })).toEqual(vociScheda(SPENTE, casa));
    // interruttori: si promette solo ciò che il PDF contiene
    expect(vociScheda(ACCESE, { ...casa, storia: true, plan: true })).toEqual([...PRIMA,
      "Quanto ti costa davvero: il costo totale stimato dell'operazione", ...DOPO, "Planimetria", LINK_PVP]);
    expect(vociScheda(ACCESE, casa)).toHaveLength(10);                                  // funzione attiva ma l'asta non ha la planimetria
    expect(vociScheda(SPENTE, { ...casa, storia: true, plan: true })).toHaveLength(9);  // l'asta la ha ma la funzione è spenta
    expect(vociScheda(SPENTE, casa).join(" ")).not.toMatch(/costo totale|impost|Planimetria|Storia|zona/i);
    expect(storiaInScheda({ storia: true }, { storia: "sì" })).toBe(false);             // solo true
    // niente più lucchetti nella pagina dell'asta (Daniele, 28/12/2026); la figura del passo 2 in home è un'altra cosa
    expect(app).not.toMatch(/Disponibile nella Scheda Analisi|🔒|NELLA_SCHEDA|data-vai-analisi|kpi sa/);
    expect(home.slice(home.indexOf('<main id="vista-scheda"'))).not.toMatch(/Disponibile nella Scheda Analisi|🔒|data-vai-analisi/);
  });
  it("su tutte le aste: l'invito a leggere la perizia; il link all'asta sul PVP non c'è più, sta solo nella Scheda Analisi", () => {
    expect(LEGGI_PERIZIA).toBe("Prima di offrire leggi la perizia: può segnalare abusi, occupazione o spese a tuo carico.");
    expect(home).toContain('<strong id="sc-leggi-perizia">' + LEGGI_PERIZIA + "</strong>");
    for (const no of ["sc-pvp", "linkPvp", "Apri l'asta sul Portale", "giustizia.it", "detail_annuncio", "idAnnuncio"]) {
      expect(home, no).not.toContain(no);
      expect(app, no).not.toContain(no);
    }
    // il link è una voce di ciò che la Scheda Analisi aggiunge
    expect(vociScheda(SPENTE, {}).at(-1)).toBe("Link diretto all'asta sul Portale delle Vendite Pubbliche");
  });
  it("prezzo base: via dalle card, resta nei dati della vendita con la sua spiegazione", () => {
    const carta = app.slice(app.indexOf("function card(a, prezzi){"), app.indexOf("// </card>"));
    expect(carta).not.toMatch(/Prezzo base|a\.base/);
    expect(carta).toContain("<span class=\"etq\">Offerta minima</span><strong>' + euro(a.off)");
    expect(carta).toContain("(a.stima ? 'Valore di stima ' + euro(a.stima) : '')");
    expect(app).toContain("['Prezzo base', euro(a.base)]");
    expect(notaPrezzoBase({ base: 100000, off: 75000 })).toBe("Prezzo base: il riferimento fissato dal tribunale. Puoi offrire anche meno, fino all'offerta minima.");
    expect(notaPrezzoBase({ base: 100000, off: 100000 })).toBe("Prezzo base: il riferimento fissato dal tribunale.");
    expect(notaPrezzoBase({ base: 100000, off: null })).toBe("Prezzo base: il riferimento fissato dal tribunale.");
  });
  it("prezzo base: una volta sola, tra gli altri dati, con la sua spiegazione solo se c'è", () => {
    expect(app).not.toContain("sc-base");
    expect(app.match(/Prezzo base/g)!.length).toBe(app.match(/\['Prezzo base', euro\(a\.base\)\]|'Prezzo base: il riferimento/g)!.length);
    expect(home).toContain('<p class="m" id="sc-nota-base" hidden></p>');
    expect(app).toContain("$('sc-nota-base').textContent = a.base > 0 ? notaPrezzoBase(a) : ''; $('sc-nota-base').hidden = !(a.base > 0);");
  });
  it("il testo «Nessun punto di attenzione» non c'è più, da nessuna parte", () => {
    for (const t of [app, home, pagamento, analisi]) expect(t).not.toMatch(/Nessun punto di attenzione/i);
  });
});

describe("card e pagina dell'asta", () => {
  it("card: «Vedi l'asta», niente bollini di occupazione e conformità", () => {
    expect(app).toContain("Vedi l\\'asta</a>");
    expect(app).not.toContain("Apri la scheda");
    for (const vecchio of ["Libero", "Occupato", "Occupazione da verificare", "Nessuna difformità", "Difformità segnalate", "Difformità da verificare", "Segnalate in perizia", "Nessuna in perizia"])
      expect(app, vecchio).not.toContain(vecchio);
  });
  it("riquadro «Che cosa aggiunge la Scheda Analisi»: un solo elenco, un solo pulsante, la riga sul prezzo", () => {
    const riquadro = home.slice(home.indexOf('id="sc-analisi"'), home.indexOf('id="sc-consulenza"'));
    expect(riquadro).toContain('<h2 id="h-analisi">Che cosa puoi ottenere acquistando il {{PRODOTTO}}</h2>');
    expect(riquadro.match(/<ul/g)).toHaveLength(1);
    expect(riquadro).toContain('<ul id="sc-voci"></ul>');
    expect(riquadro.match(/class="btn/g)).toHaveLength(1);
    expect(riquadro).toContain('<a class="btn btn--primary" id="sc-ricevi" href="analisi.html">Ricevi il {{PRODOTTO}}</a>');
    expect(riquadro).toContain("I primi 2 sono gratuiti, poi da 9 €. Arriva per email in PDF.");
    // l'elenco lo scrive la pagina dalle voci (interruttori compresi); il pulsante porta il numero dell'asta al modulo di richiesta
    expect(app).toContain("$('sc-voci').innerHTML = vociScheda(window.SCHEDA_ANALISI, a).map(function(v){ return '<li>' + esc(v) + '</li>'; }).join('');");
    expect(app).toContain("$('sc-ricevi').href = 'analisi.html?asta=' + encodeURIComponent(a.id);");
    // oggi (voci spente) il riquadro non promette ciò che il PDF non ha
    expect(visibile(riquadro, SPENTE)).not.toMatch(/pagina della perizia|costo totale|Guarda un esempio|planimetri/i);
    expect(visibile(riquadro, ACCESE)).toContain("Guarda un esempio");
    expect(app).not.toMatch(/occupazione e difformità sono da verificare|Quanto pesano le difformità|fraseScheda/);
  });
  it("il modulo di richiesta manda il numero dell'asta al posto del link", () => {
    expect(analisi).toContain("if (astaPvp) d.append('asta', astaPvp); else d.append('link', link_);");
    expect(analisi).toContain("/^[1-9][0-9]{0,8}$/.test(qa)");
  });
});

describe("home: testi nuovi (Daniele, 21/12/2026)", () => {
  it("sotto il titolo: due righe separate dentro hero__lead, nessuna traccia della frase vecchia, il link ha la sua sezione", () => {
    const lead = home.slice(home.indexOf('<div class="hero__lead">'), home.indexOf("</div>", home.indexOf('<div class="hero__lead">')));
    expect(lead.match(/<p>/g)).toHaveLength(2);
    expect(lead.match(/<strong>[^<]+:<\/strong>/g)).toEqual(["<strong>Gratis, in tutta Italia:</strong>", "<strong>Solo se vuoi approfondire:</strong>"]);
    expect(lead.match(/<a [^>]*>[^<]*<\/a>/g)).toEqual(['<a href="#prezzi">{{PRODOTTO}}</a>']);
    expect(home).toContain('<section id="prezzi"');
    expect(home).not.toContain("Per rischi e costi c'è la Scheda Analisi.");
    expect(home.match(/class="hero__lead"/g)).toHaveLength(1);
    const css = readFileSync("sito/styles.css", "utf8");
    expect(css).toMatch(/\.hero__lead p\{margin:0\}/);
    expect(css).toMatch(/\.hero__lead strong\{[^}]*font-weight:600/);
  });
  it("descrizione, sottotitolo, passo 2, esempio di ricerca, FAQ", () => {
    for (const t of [
      `<meta name="description" content="Cerca un'asta immobiliare in tutta Italia: prezzo, data di vendita, descrizione e dati della procedura sono gratuiti.">`,
      // sotto il titolo: due righe, l'inizio in grassetto; «Scheda Analisi» porta alla sezione dei prezzi (Daniele, 28/12/2026)
      `<p><strong>Gratis, in tutta Italia:</strong> compila i campi e trova prezzo, data di vendita, descrizione e dati della procedura di ogni asta.</p>`,
      `<p><strong>Solo se vuoi approfondire:</strong> il <a href="#prezzi">{{PRODOTTO}}</a>, con rischi e costi dell'asta che ti interessa. I primi 2 sono gratuiti, poi si acquista.</p>`,
      "<p>Per ogni asta vedi gratis offerta minima, data, tribunale, procedura e descrizione. Occupazione, conformità, rischi e costi sono nel {{PRODOTTO}}.</p>",
      // figura del passo 2 senza lucchetti (Daniele, 28/12/2026): mostra dati gratuiti
      "<span><i>Data di vendita</i><b>12/01/2027</b></span><span><i>Termine offerte</i><b>11/01/2027</b></span>",
      `aria-label="La pagina di un'asta con offerta minima, data di vendita e termine delle offerte"`,
      `<button class="esempio" type="button">Casa con giardino in Tuscia</button>`,
      "Nel {{PRODOTTO}}, occupazione e conformità sono quelle indicate in perizia.",
      "Le informazioni sull'asta (dati della vendita, descrizione, foto, dati della procedura) sono sempre gratuite. Occupazione, conformità, rischi",
      "I primi due {{PRODOTTI}} sono sempre gratuiti.",
    ]) expect(home, t).toContain(t);
    for (const vecchio of ["Casa libera", "prima quelle con foto e libere", ">Libero<", "Nessuna difformità in perizia", "schede analisi", "Stato di occupazione e difformità sono quelli indicati"])
      expect(home, vecchio).not.toContain(vecchio);
  });
  it("menu e sezione «Schede Analisi e prezzi», fra il metodo e chi siamo", () => {
    expect(home).toMatch(/<a href="#metodo">Metodo C\.A\.S\.A\.<\/a>\s*<a href="#prezzi">\{\{PRODOTTO\}\} e prezzi<\/a>\s*<a href="#chi">Chi siamo<\/a>/);
    const [metodo, prezzi, chi] = ['<section id="metodo"', '<section id="prezzi"', '<section id="chi"'].map((s) => home.indexOf(s));
    expect(metodo).toBeGreaterThan(0);
    expect(prezzi).toBeGreaterThan(metodo);
    expect(chi).toBeGreaterThan(prezzi);
    const sezione = home.slice(prezzi, chi);
    for (const t of ["Il {{PRODOTTO}}: quello che ti serve per decidere", "I primi 2 {{PRODOTTI}} sono gratuiti.", "<span>1 {{PRODOTTO}}</span><strong>9 €</strong>",
      "<span>3 {{PRODOTTI}}</span><strong>15 €</strong>", "<span>10 {{PRODOTTI}}</span><strong>19 €</strong>", "<strong>29 € al mese</strong><small>fino a 50 al mese</small>",
      "Prezzi IVA inclusa. I {{PRODOTTI}} acquistati valgono 12 mesi. Hai un codice? Lo inserisci al pagamento.", 'href="pagamento.html">Acquista</a>']) expect(sezione, t).toContain(t);
  });
  it("il metodo C.A.S.A. e la citazione OMI non cambiano", () => {
    expect(home).toContain("<h3>Analizzare l'immobile</h3><p>Perizia, occupazione, pesi, abusi.</p>");
  });
  it("ricerca e ribassi non usano occupazione e conformità", () => {
    expect(app).not.toMatch(/p\.libero|liber\[oa\]/);
    expect(pezzo(app, "ribassi")).not.toMatch(/npa|a\.occ\b|b\.occ\b|\.ab\b|a\.base|descrAi/);
  });
});

// «I maggiori ribassi rispetto alla perizia» al posto di «Occasioni della settimana» (Daniele, 21/12/2026 sera)
describe("i maggiori ribassi rispetto alla perizia", () => {
  const riga = (nome: string) => app.split("\n").find((r) => r.startsWith(`  function ${nome}(`))!;
  const { maggioriRibassi, prezziRibasso, conRibasso, comuniDi, RIB_MAX } = new Function(
    `${riga("norm")}\n${riga("euro")}\n${pezzo(app, "ribassi")}; return { maggioriRibassi, prezziRibasso, conRibasso, comuniDi, RIB_MAX };`)() as {
    maggioriRibassi: (aste: object[], prov: string, com: string, adesso: number) => { id: number }[]; prezziRibasso: (a: object) => string;
    conRibasso: (a: object, adesso: number) => boolean; comuniDi: (aste: object[], prov: string) => string[]; RIB_MAX: number };
  const ADESSO = new Date("2026-12-21T12:00").getTime();
  const asta = (id: number, stima: number | null, off: number | null, altro: object = {}) =>
    ({ id, stima, off, rib: true, base: 999999, prov: "Viterbo", com: "Tarquinia", term: "2027-01-10T12:00", data: "2027-01-11T10:00", tip: "Appartamento", ...altro });
  const sezione = home.slice(home.indexOf('<section id="ribassi"'), home.indexOf("</section>", home.indexOf('<section id="ribassi"')));

  it("il vecchio nome non c'è più: home, menu, metadati, codice e stile", () => {
    const stile = readFileSync("sito/styles.css", "utf8");
    for (const x of [home, app, stile, pagamento, analisi]) expect(x).not.toMatch(/occasioni della settimana|#occasioni|id="occasioni"|occ-prov|occ-carte|occ-nota/i);
    expect(home.match(/occasion/gi)).toBeNull();
    expect(sezione).toContain('<h2 id="h-rib">I maggiori ribassi rispetto alla perizia</h2>');
    expect(sezione).toContain('<p class="muted">Scegli una provincia o un comune per vedere le aste con lo sconto più alto.</p>');
  });
  it("il riquadro «Come le scegliamo» è nella pagina, sopra i risultati, con i due link", () => {
    const testo = sezione.slice(sezione.indexOf('id="rib-come"')).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    expect(testo).toContain("Come le scegliamo: guardiamo un solo dato, la differenza tra il valore di stima e l'offerta minima. " +
      "L'offerta minima è la cifra più bassa con cui puoi partecipare alla gara. " +
      "Non abbiamo valutato la perizia né eventuali ostacoli all'acquisto, che saranno analizzati nel {{PRODOTTO}} o in consulenza.");
    expect(sezione).toContain('nel <a href="#prezzi">{{PRODOTTO}}</a> o in <a href="#consulenza">consulenza</a>.');
    expect(sezione.indexOf('id="rib-come"')).toBeLessThan(sezione.indexOf('id="rib-carte"'));
    // la riga sul tetto del 60% sta fuori dal riquadro, subito sotto, sopra le card (Daniele, 22/12/2026)
    expect(sezione).toContain('</div>\n      <p class="nota-rib muted" id="rib-tetto">Mostriamo solo le aste con un ribasso fino al 60%.</p>\n      <div class="carte"');
    expect(testo.split("Mostriamo solo")[0]).not.toContain("60%");
    expect(sezione).not.toMatch(/id="rib-come"[^>]*hidden/);
    expect(home).toContain('<section id="prezzi"');
    expect(home).toContain('id="consulenza"');
  });
  it("parte sempre vuota e la scelta non si salva", () => {
    expect(sezione).toContain('<select id="f-prov" autocomplete="off"><option value="">Scegli la provincia</option></select>');
    expect(sezione).toContain('<select id="f-com" autocomplete="off" disabled><option value="">Tutti i comuni</option></select>');
    expect(sezione).toContain('<div class="carte" data-ui id="rib-carte" aria-live="polite"></div>');
    expect(sezione).not.toMatch(/Viterbo/);
    expect(app).not.toMatch(/fProv\.value = '[^']/);                                   // nessuna provincia preimpostata
    expect(app).toContain("azzeraRibassi();\n");
    expect(app).toContain("window.addEventListener('pageshow', azzeraRibassi);");
    expect(app).toContain("localStorage.removeItem(k); sessionStorage.removeItem(k);");
    expect(app.match(/(?:local|session)Storage\.setItem\('([^']+)'/g)).toEqual(["localStorage.setItem('aoi-tema'"]);   // si salva solo il tema
    expect(maggioriRibassi([asta(1, 100000, 50000)], "", "", ADESSO)).toEqual([]);     // senza provincia, niente
  });
  it("un solo criterio: ribasso tra stima e offerta minima, dal più alto, al massimo 12", () => {
    const aste = [asta(1, 100000, 80000), asta(2, 100000, 40000), asta(3, 200000, 150000), asta(4, 100000, 40000, { data: "2027-01-09T10:00" })];
    expect(maggioriRibassi(aste, "Viterbo", "", ADESSO).map((a) => a.id)).toEqual([4, 2, 3, 1]);
    const tante = Array.from({ length: 30 }, (_, i) => asta(100 + i, 100000, 90000 - i * 1000));
    const scelte = maggioriRibassi(tante, "viterbo", "", ADESSO);
    expect(RIB_MAX).toBe(12);
    expect(scelte).toHaveLength(12);
    expect(scelte[0].id).toBe(129);
    // ordine per la percentuale intera che si legge sulla card; a parità, la vendita più vicina (i millesimi non decidono)
    const pari = [asta(11, 100000, 42190, { data: "2027-02-20T10:00" }), asta(12, 100000, 42185, { data: "2027-01-15T10:00" }),
                  asta(13, 100000, 42100, { data: "2027-03-01T10:00" }), asta(14, 100000, 41900, { data: "2027-04-01T10:00" }),
                  asta(15, 100000, 42185, { data: "2027-01-15T10:00" })];
    // 57,81% · 57,815% · 57,9% si leggono tutti «−57%»: decide la data; 58,1% si legge «−58%» e viene prima
    expect(maggioriRibassi(pari, "Viterbo", "", ADESSO).map((a) => a.id)).toEqual([14, 12, 15, 11, 13]);
    expect(prezziRibasso(asta(16, 100000, 43000))).toContain("<b>−57%</b>");           // 57% esatto resta 57
    // il prezzo base non entra nel calcolo: cambiarlo non cambia l'ordine
    expect(maggioriRibassi(aste.map((a) => ({ ...a, base: 1 })), "Viterbo", "", ADESSO).map((a) => a.id)).toEqual([4, 2, 3, 1]);
  });
  it("solo aste con entrambi i valori, offerta minima sotto la stima e termine non scaduto", () => {
    expect(conRibasso(asta(1, 100000, 80000), ADESSO)).toBe(true);
    // senza «rib» (dato sbagliato secondo l'esportazione, o indice vecchio) l'asta non entra nella classifica
    expect(conRibasso(asta(1, 100000, 80000, { rib: undefined }), ADESSO)).toBe(false);
    expect(conRibasso(asta(1, 100000, 80000, { rib: false }), ADESSO)).toBe(false);
    expect(conRibasso(asta(1, null, 80000), ADESSO)).toBe(false);
    expect(conRibasso(asta(1, 100000, null), ADESSO)).toBe(false);
    expect(conRibasso(asta(1, 0, 80000), ADESSO)).toBe(false);
    expect(conRibasso(asta(1, 100000, 100000), ADESSO)).toBe(false);                  // pari alla stima: nessun ribasso
    expect(conRibasso(asta(1, 100000, 120000), ADESSO)).toBe(false);
    expect(conRibasso(asta(1, 100000, 80000, { term: "2026-12-21T11:59" }), ADESSO)).toBe(false);   // termine scaduto
    expect(conRibasso(asta(1, 100000, 80000, { term: null }), ADESSO)).toBe(false);   // termine non noto
  });
  it("provincia o comune: il comune restringe, e l'elenco dei comuni viene dalle aste della provincia", () => {
    const aste = [asta(1, 100000, 80000), asta(2, 100000, 70000, { com: "Viterbo" }), asta(3, 100000, 10000, { prov: "Roma", com: "Roma" }),
                  asta(4, null, 50000, { com: "Bolsena" })];
    expect(maggioriRibassi(aste, "Viterbo", "", ADESSO).map((a) => a.id)).toEqual([2, 1]);
    expect(maggioriRibassi(aste, "Viterbo", "Tarquinia", ADESSO).map((a) => a.id)).toEqual([1]);
    expect(maggioriRibassi(aste, "Viterbo", "Bolsena", ADESSO)).toEqual([]);          // comune senza aste con questi dati
    expect(comuniDi(aste, "Viterbo")).toEqual(["Bolsena", "Tarquinia", "Viterbo"]);
    expect(app).toContain("Nessuna asta con questi dati nella zona scelta. Prova con la provincia o <a href=\"#cerca\">usa la ricerca</a>.");
  });
  it("card: valore di stima, offerta minima in evidenza, percentuale e differenza in euro; niente prezzo base", () => {
    const h = prezziRibasso(asta(1, 120000, 45000));
    expect(h).toBe('<div class="prezzi prezzi--rib"><span class="base">Valore di stima € 120.000</span>' +
      '<span class="etq">Offerta minima</span><strong>€ 45.000</strong>' +
      '<span class="sconto"><b>−62%</b> rispetto alla stima · € 75.000 in meno</span></div>');
    expect(h).not.toMatch(/base[^"]|999/i);
    expect(prezziRibasso(asta(1, 100000, 99500))).toContain("<b>meno dell'1%</b>");
    expect(prezziRibasso(asta(1, 100000, 20100))).toContain("<b>−79%</b>");            // 79,9%: per difetto
    expect(app).toContain("return card(a, prezziRibasso(a));");
    expect(prezziRibasso(asta(1, 52000, 2167))).toContain("<strong>€ 2.167</strong>");   // il punto delle migliaia anche sotto i 10.000
    // nella pagina dell'asta la percentuale è calcolata allo stesso modo (per difetto): mai due numeri diversi per la stessa asta
    expect(app).toContain("Math.floor((1 - a.off / a.stima) * 100 + 1e-9)");
    expect(app).not.toContain("Math.round((1 - a.off / a.stima) * 100)");
  });
});

describe("pagamento.html", () => {
  it("titolo e testo approvati; le frasi del recesso restano quelle", () => {
    expect(pagamento).toContain("<title>Acquista i {{PRODOTTI}} | ASTEONLINE ITALIA</title>");
    expect(pagamento).toContain('<h1 id="titolo">Acquista i {{PRODOTTI}}</h1>');
    expect(visibile(pagamento, SPENTE)).toContain("Ogni {{PRODOTTO}} è lo studio completo di un'asta: la perizia spiegata in parole semplici, abusi e difformità, chi occupa la casa, i costi indicati nei documenti, come si partecipa e che cosa controllare prima di offrire. Lo ricevi per email in PDF.");
    expect(visibile(pagamento, ACCESE)).toContain("Ogni {{PRODOTTO}} è lo studio completo di un'asta: la perizia spiegata in parole semplici, abusi e difformità, chi occupa la casa, i costi indicati nei documenti, il costo totale stimato, come si partecipa e che cosa controllare prima di offrire. Lo ricevi per email in PDF. Prezzi IVA inclusa.");
    const principale = readFileSync("sito/pagamento.html", "utf8");
    expect(principale).toContain("Chiedo che il servizio inizi subito e che i {{PRODOTTI}} omaggio siano attivati ora.");
  });
  it("sotto il nome di ogni offerta non si ripete quante sono", () => {
    expect(descrizioneOfferta({ nome: "1 Dossier Asta", schede: 1, mesi_validita: 12 })).toBe("valido 12 mesi");
    expect(descrizioneOfferta({ nome: "3 Dossier Asta", schede: 3, mesi_validita: 12 })).toBe("validi 12 mesi");
    expect(descrizioneOfferta({ nome: "10 Dossier Asta", schede: 10, mesi_validita: 12 })).toBe("validi 12 mesi");
    expect(descrizioneOfferta({ nome: "Abbonamento mensile — fino a 50 Dossier Asta al mese", schede: 50, ricorrente: true })).toBe("disdici quando vuoi");
    // se un nome del listino non dice quante sono, la riga sotto lo dice ancora
    expect(descrizioneOfferta({ nome: "Pacchetto", schede: 3, mesi_validita: 12 })).toBe("3 {{PRODOTTI}}, validi 12 mesi");
    expect(descrizioneOfferta({ nome: "Abbonamento mensile", schede: 50, ricorrente: true })).toBe("fino a 50 {{PRODOTTI}} al mese, disdici quando vuoi");
  });
});

describe("interruttori: le pagine promettono solo ciò che il PDF contiene (Daniele, 21/12/2026)", () => {
  it("oggi sono tutti spenti: costo totale, pagina della perizia, planimetria, storia dei ribassi, esempio", () => {
    expect(SPENTE).toEqual({ costoTotale: false, paginaPerizia: false, planimetria: false, storia: false, soloResidenziale: true, esempio: "" });
  });
  it("home e pagamento caricano gli interruttori; ogni promessa condizionata nasce nascosta", () => {
    for (const [nome, pagina] of [["home", home], ["pagamento", pagamento]] as const) {
      expect(pagina, nome).toMatch(/<script src="funzioni-scheda\.js(\?v=[0-9a-f]+)?"><\/script>/);
      for (const m of pagina.matchAll(/<[^>]+ data-se="(\w+)"[^>]*>/g)) {
        expect(m[0], nome).toContain(" hidden");
        expect(Object.keys(SPENTE), m[0]).toContain(m[1]);
      }
      for (const m of pagina.matchAll(/<[^>]+ data-senza="(\w+)"[^>]*>/g)) expect(Object.keys(SPENTE), m[0]).toContain(m[1]);
    }
  });
  it("con le voci spente nessuna pagina nomina costo totale, pagina della perizia, planimetria o esempio", () => {
    for (const [nome, pagina] of [["home", home], ["pagamento", pagamento]] as const) {
      const oggi = visibile(pagina.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<li id="sc-li-plan" hidden>[^<]*<\/li>/, ""), SPENTE);
      expect(oggi, nome).not.toMatch(/costo totale|rimando alla perizia|pagina della perizia|planimetri|Guarda un esempio|se conviene offrire e quanto/i);
    }
  });
  it("con le voci accese tornano i testi approvati della home", () => {
    const acceso = visibile(home, ACCESE);
    expect(acceso).toContain("Il {{PRODOTTO}} ti dà quello che serve per decidere: la perizia spiegata in parole semplici, abusi e difformità, chi occupa la casa, i costi indicati nei documenti, il costo totale stimato, la planimetria quando c'è, come si partecipa e che cosa controllare prima dell'offerta.");
    expect(acceso).toContain("Occupazione, conformità, rischi, costi e planimetria sono nel {{PRODOTTO}}.");
    const oggi = visibile(home, SPENTE);
    expect(oggi).toContain("Il {{PRODOTTO}} ti dà quello che serve per decidere: la perizia spiegata in parole semplici, abusi e difformità, chi occupa la casa, i costi indicati nei documenti, come si partecipa e che cosa controllare prima dell'offerta.");
    expect(oggi).toContain("Occupazione, conformità, rischi e costi sono nel {{PRODOTTO}}.");
  });
  it("voce «Planimetria»: solo con la funzione attiva E una planimetria utilizzabile per quell'asta", () => {
    expect(planimetriaInScheda({ planimetria: true }, { plan: true })).toBe(true);
    expect(planimetriaInScheda({ planimetria: false }, { plan: true })).toBe(false);
    expect(planimetriaInScheda({ planimetria: true }, {})).toBe(false);
    expect(planimetriaInScheda({ planimetria: true }, { plan: "pulite/pvp/x.jpg" })).toBe(false);     // mai un file: solo true
    expect(planimetriaInScheda(undefined, { plan: true })).toBe(false);
    expect(vociScheda({ planimetria: true }, { plan: true })).toContain("Planimetria");
  });
  it("planimetrie pronte: dal database solo il numero dell'asta; tabella assente o errore = nessuna, e il giro continua", async () => {
    const viste: string[] = [];
    const pronte = await planimetriePronte(async (sql) => { viste.push(sql); return [{ id_annuncio: "4656821" }, { id_annuncio: 4661052n }, { id_annuncio: "pulite/x.jpg" }]; });
    expect([...pronte]).toEqual(["4656821", "4661052"]);
    expect(viste).toEqual(["select id_annuncio from planimetrie_pronte"]);       // nessun file, percorso o provenienza
    const zitto = vi.spyOn(console, "warn").mockImplementation(() => {});
    const senza = await planimetriePronte(async () => { throw new Error('relation "planimetrie_pronte" does not exist'); });
    expect(senza.size).toBe(0);
    expect(zitto).toHaveBeenCalledOnce();
    zitto.mockRestore();
    // la lettura è separata dall'elenco delle aste: se fallisce non può far fallire l'esportazione
    const esporta = readFileSync("src/sito/esporta.ts", "utf8");
    expect(esporta).not.toContain("planimetrie_pronte");
    expect(esporta).toContain("r.planimetria_pronta = conPlanimetria.has(String(r.id_annuncio));");
  });
  it("«Guarda un esempio» non ha un indirizzo scritto nella pagina: lo dà l'interruttore, solo se c'è il PDF approvato", () => {
    expect(home).toContain('<a class="sa-esempio" data-se="esempio" hidden target="_blank" rel="noopener">Guarda un esempio</a>');
    if (SPENTE.esempio) expect(existsSync("sito/" + SPENTE.esempio.replace(/\?.*$/, ""))).toBe(true);
  });
});

describe("Dossier solo per gli immobili residenziali: acceso insieme al Dossier (Daniele, 29/12/2026)", () => {
  const schedaPerAsta = new Function(`${pezzo(app, "punti")}; return schedaPerAsta;`)() as (f: unknown, a: unknown) => boolean;
  it("l'interruttore è acceso nel file; da spento la pagina non cambia per nessuna categoria", () => {
    expect((SPENTE as Record<string, unknown>).soloResidenziale).toBe(true);
    const spento = { ...SPENTE, soloResidenziale: false };
    for (const cat of ["residenziale", "terreni", "commerciale", "industriale", "box", "altro"]) expect(schedaPerAsta(spento, { cat })).toBe(true);
  });
  it("acceso: il riquadro della Scheda resta solo sulle abitazioni; sulle altre categorie resta la consulenza", () => {
    const accesa = { ...SPENTE, soloResidenziale: true };
    expect(schedaPerAsta(accesa, { cat: "residenziale" })).toBe(true);
    for (const cat of ["terreni", "commerciale", "industriale", "box", "altro"]) expect(schedaPerAsta(accesa, { cat })).toBe(false);
    expect(app).toContain("$('sc-analisi').hidden = !conScheda;");
    expect(app).toContain("$('sc-vai-modulo').className = 'btn ' + (conScheda ? 'btn--secondary' : 'btn--primary');");
    expect(home).toMatch(/id="sc-analisi"[\s\S]*id="sc-consulenza"[\s\S]*id="sc-vai-modulo"/);
  });
});
