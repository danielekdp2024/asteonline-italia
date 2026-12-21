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
const analisi = readFileSync("sito/analisi.html", "utf8");
const pezzo = (testo: string, nome: string) => testo.slice(testo.indexOf(`// <${nome}>`), testo.indexOf(`// </${nome}>`));
const { vociScheda, planimetriaInScheda, storiaInScheda, fraseScheda, notaPrezzoBase, linkPvp, LEGGI_PERIZIA } = new Function(
  `${pezzo(app, "punti")}; return { vociScheda, planimetriaInScheda, storiaInScheda, fraseScheda, notaPrezzoBase, linkPvp, LEGGI_PERIZIA };`)() as {
  vociScheda: (f: unknown, a: unknown) => string[]; storiaInScheda: (f: unknown, a: unknown) => boolean;
  notaPrezzoBase: (a: unknown) => string; linkPvp: (a: unknown) => string; LEGGI_PERIZIA: string;
  planimetriaInScheda: (f: unknown, a: unknown) => boolean; fraseScheda: (f: unknown) => string };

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
  it("voci con il lucchetto: cinque fisse; storia dei ribassi e planimetria solo se l'asta le ha e la funzione è attiva", () => {
    const casa = { cat: "residenziale" };
    expect(vociScheda(SPENTE, casa)).toEqual(["Punti di attenzione", "Occupazione", "Conformità", "Costi e spese a tuo carico", "Confronto con la zona"]);
    // le voci sono le stesse per ogni abitazione: non dipendono da niente che venga dalla perizia
    expect(vociScheda(SPENTE, { ...casa, npa: 3, grave: true, descrAi: null })).toEqual(vociScheda(SPENTE, casa));
    // il confronto con la zona nel PDF c'è solo per le abitazioni
    expect(vociScheda(SPENTE, { cat: "commerciale" })).toEqual(["Punti di attenzione", "Occupazione", "Conformità", "Costi e spese a tuo carico"]);
    expect(vociScheda(ACCESE, { ...casa, storia: true, plan: true }).slice(5)).toEqual(["Storia dei ribassi", "Planimetria"]);
    expect(vociScheda(ACCESE, casa)).toHaveLength(5);                                   // funzione attiva ma l'asta non le ha
    expect(vociScheda(SPENTE, { ...casa, storia: true, plan: true })).toHaveLength(5);  // l'asta le ha ma la funzione è spenta
    expect(storiaInScheda({ storia: true }, { storia: "sì" })).toBe(false);             // solo true
    expect(app).toContain("vociScheda(window.SCHEDA_ANALISI, a).forEach(function(v){ k.push(['sa', v, NELLA_SCHEDA]); });");
    expect(app).toContain("var NELLA_SCHEDA = 'Disponibile nella Scheda Analisi';");
  });
  it("su tutte le aste: l'invito a leggere la perizia e il link all'asta sul PVP", () => {
    expect(LEGGI_PERIZIA).toBe("Prima di offrire leggi la perizia: può segnalare abusi, occupazione o spese a tuo carico.");
    expect(home).toContain('<strong id="sc-leggi-perizia">' + LEGGI_PERIZIA + "</strong>");
    expect(home).toContain('<a id="sc-pvp" href="https://pvp.giustizia.it" target="_blank" rel="noopener">Apri l\'asta sul Portale delle Vendite Pubbliche</a>');
    expect(app).toContain("$('sc-pvp').href = linkPvp(a);");
    expect(linkPvp({ id: 9000001, pvp: "https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=9000001" })).toBe("https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=9000001");
    expect(linkPvp({ id: 9000001, pvp: "https://altro.example/x" })).toBe("https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=9000001");
    expect(linkPvp({ id: "x" })).toBe("https://pvp.giustizia.it");
  });
  it("prezzo base: via dalle card, resta nei dati della vendita con la sua spiegazione", () => {
    const carta = app.slice(app.indexOf("function card(a){"), app.indexOf("// ───────────── numeri in apertura"));
    expect(carta).not.toMatch(/Prezzo base|a\.base/);
    expect(carta).toContain("<span class=\"etq\">Offerta minima</span><strong>' + euro(a.off)");
    expect(carta).toContain("(a.stima ? 'Valore di stima ' + euro(a.stima) : '')");
    expect(app).toContain("['Prezzo base', euro(a.base)]");
    expect(notaPrezzoBase({ base: 100000, off: 75000 })).toBe("Prezzo base: il riferimento fissato dal tribunale. Puoi offrire anche meno, fino all'offerta minima.");
    expect(notaPrezzoBase({ base: 100000, off: 100000 })).toBe("Prezzo base: il riferimento fissato dal tribunale.");
    expect(notaPrezzoBase({ base: 100000, off: null })).toBe("Prezzo base: il riferimento fissato dal tribunale.");
  });
  it("riquadro laterale della pagina dell'asta: offerta minima e valore di stima, senza prezzo base (Daniele, 21/12/2026)", () => {
    const riquadro = home.slice(home.indexOf('<div class="box prezzo-box">'), home.indexOf('id="sc-vai-modulo"'));
    expect(riquadro).toContain('<span class="m">Offerta minima</span><br><strong id="sc-off">');
    expect(riquadro).toContain('id="sc-stima"');
    expect(riquadro).not.toMatch(/sc-base|Prezzo base/i);
    expect(app).not.toContain("sc-base");
    expect(app.match(/Prezzo base/g)!.length).toBe(app.match(/\['Prezzo base', euro\(a\.base\)\]|'Prezzo base: il riferimento/g)!.length);
    expect(home).toContain('<p class="m" id="sc-nota-base"></p>');
    expect(home).toContain('<p class="m" id="sc-nota-base"></p>');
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
  it("pagina dell'asta: «Informazioni sull'asta», le voci con il lucchetto e la frase approvata", () => {
    expect(home).toContain('<h2 id="h-sintesi">Informazioni sull\'asta</h2>');
    expect(home).not.toContain("In sintesi");
    expect(vociScheda(SPENTE, {}).slice(0, 4)).toEqual(["Punti di attenzione", "Occupazione", "Conformità", "Costi e spese a tuo carico"]);
    expect(app).toContain("var NELLA_SCHEDA = 'Disponibile nella Scheda Analisi';");
    // la frase approvata promette il costo: esce solo con il costo totale attivo nel PDF
    expect(fraseScheda({ costoTotale: true })).toBe("Quanto ti costa davvero questa casa e quali rischi ci sono lo trovi nella Scheda Analisi.");
    expect(fraseScheda(SPENTE)).toBe("Rischi, costi e controlli da fare prima di offrire sono nella Scheda Analisi.");
    expect(app).toContain("fraseScheda(window.SCHEDA_ANALISI) + ' Se preferisci parlarne, la prima consulenza è gratuita.'");
    expect(app).not.toMatch(/occupazione e difformità sono da verificare|Quanto pesano le difformità/);
  });
  it("riquadro «Scheda Analisi di questa asta»: sotto il prezzo, sopra il modulo di consulenza, con il pulsante", () => {
    const riquadro = home.slice(home.indexOf('id="sc-analisi"'), home.indexOf('id="consulenza"'));
    expect(home.indexOf('class="box prezzo-box"')).toBeLessThan(home.indexOf('id="sc-analisi"'));
    expect(home.indexOf('id="sc-analisi"')).toBeLessThan(home.indexOf('id="consulenza"'));
    for (const t of ["Scheda Analisi di questa asta", "Dentro trovi:", "il confronto con i prezzi della zona", "cosa controllare prima di fare un'offerta",
      ">Ricevi la Scheda Analisi</a>", "Le prime 2 sono gratuite, poi da 9 €. La ricevi per email in PDF."]) expect(riquadro, t).toContain(t);
    // con tutto acceso il riquadro dice i testi approvati; oggi (voci spente) non promette ciò che il PDF non ha
    const acceso = visibile(riquadro, ACCESE), oggi = visibile(riquadro, SPENTE);
    for (const t of ["i punti di attenzione, l'occupazione e la conformità, con la pagina della perizia", "i costi e le spese a tuo carico indicati in perizia", "quanto ti costa davvero: il costo totale stimato dell'operazione", "Guarda un esempio"])
      expect(acceso, t).toContain(t);
    expect(oggi).toContain("i punti di attenzione, l'occupazione e la conformità\n");
    expect(oggi).toContain("i costi e le spese a tuo carico indicati in perizia");
    expect(oggi).not.toMatch(/pagina della perizia|costo totale|Guarda un esempio/);
    // la planimetria del riquadro la decide la pagina, asta per asta: nasce nascosta
    expect(riquadro).toContain('<li id="sc-li-plan" hidden>la planimetria</li>');
    expect(app).toContain("$('sc-li-plan').hidden = !planimetriaInScheda(window.SCHEDA_ANALISI, a);");
    expect(riquadro).toContain('<li id="sc-li-storia" hidden>la storia dei ribassi</li>');
    expect(riquadro).toContain('<li id="sc-li-zona" hidden>il confronto con i prezzi della zona</li>');
    // il pulsante porta il numero dell'asta al modulo di richiesta
    expect(app).toContain("$('sc-ricevi').href = 'analisi.html?asta=' + encodeURIComponent(a.id);");
  });
  it("il modulo di richiesta manda il numero dell'asta al posto del link", () => {
    expect(analisi).toContain("if (astaPvp) d.append('asta', astaPvp); else d.append('link', link_);");
    expect(analisi).toContain("/^[1-9][0-9]{0,8}$/.test(qa)");
  });
});

describe("home: testi nuovi (Daniele, 21/12/2026)", () => {
  it("descrizione, sottotitolo, passo 2, esempio di ricerca, occasioni, FAQ", () => {
    for (const t of [
      `<meta name="description" content="Cerca un'asta immobiliare in tutta Italia: prezzo, data di vendita, descrizione e link agli atti sono gratuiti.">`,
      `<p class="hero__lead">Prezzo, data di vendita, descrizione e link agli atti di ogni asta, gratis e in tutta Italia. Per rischi e costi c'è la Scheda Analisi.</p>`,
      "<p>Per ogni asta vedi gratis offerta minima, data, tribunale, procedura e descrizione. Occupazione, conformità, rischi e costi sono nella Scheda Analisi.</p>",
      "<span><i>Occupazione</i><b>Disponibile nella Scheda Analisi</b></span><span><i>Conformità</i><b>Disponibile nella Scheda Analisi</b></span>",
      `<button class="esempio" type="button">Casa con giardino in Tuscia</button>`,
      `id="occ-nota">Abitazioni con la perizia già letta, in vendita nelle prossime settimane. Prima quelle con foto.</p>`,
      "Nella Scheda Analisi, occupazione e conformità sono quelle indicate in perizia.",
      "Le informazioni sull'asta (dati della vendita, descrizione, foto, link agli atti) sono sempre gratuite. Occupazione, conformità, rischi",
      "Le prime due Schede Analisi sono sempre gratuite.",
    ]) expect(home, t).toContain(t);
    for (const vecchio of ["Casa libera", "prima quelle con foto e libere", ">Libero<", "Nessuna difformità in perizia", "schede analisi", "Stato di occupazione e difformità sono quelli indicati"])
      expect(home, vecchio).not.toContain(vecchio);
  });
  it("menu e sezione «Schede Analisi e prezzi», fra il metodo e chi siamo", () => {
    expect(home).toMatch(/<a href="#metodo">Metodo C\.A\.S\.A\.<\/a>\s*<a href="#prezzi">Schede Analisi e prezzi<\/a>\s*<a href="#chi">Chi siamo<\/a>/);
    const [metodo, prezzi, chi] = ['<section id="metodo"', '<section id="prezzi"', '<section id="chi"'].map((s) => home.indexOf(s));
    expect(metodo).toBeGreaterThan(0);
    expect(prezzi).toBeGreaterThan(metodo);
    expect(chi).toBeGreaterThan(prezzi);
    const sezione = home.slice(prezzi, chi);
    for (const t of ["La Scheda Analisi: quello che ti serve per decidere", "Le prime 2 Schede Analisi sono gratuite.", "<span>1 Scheda Analisi</span><strong>9 €</strong>",
      "<span>3 Schede Analisi</span><strong>15 €</strong>", "<span>10 Schede Analisi</span><strong>19 €</strong>", "<strong>29 € al mese</strong><small>fino a 50 al mese</small>",
      "Prezzi IVA inclusa, Schede valide 12 mesi. Hai un codice? Lo inserisci al pagamento.", 'href="pagamento.html">Acquista</a>']) expect(sezione, t).toContain(t);
  });
  it("il metodo C.A.S.A. e la citazione OMI non cambiano", () => {
    expect(home).toContain("<h3>Analizzare l'immobile</h3><p>Perizia, occupazione, pesi, abusi.</p>");
  });
  it("ricerca e occasioni non usano più occupazione e conformità", () => {
    expect(app).not.toMatch(/p\.libero|liber\[oa\]/);
    const occasioni = app.slice(app.indexOf("function occasioni()"), app.indexOf("fProv.addEventListener('change', occasioni)"));
    expect(occasioni).toContain("a.cat === 'residenziale' && (a.mq || a.cam) && a.off");
    expect(occasioni).not.toMatch(/npa|a\.occ\b|b\.occ\b|\.ab\b/);
  });
});

describe("pagamento.html", () => {
  it("titolo e testo approvati; le frasi del recesso restano quelle", () => {
    expect(pagamento).toContain("<title>Acquista le Schede Analisi | ASTEONLINE ITALIA</title>");
    expect(pagamento).toContain('<h1 id="titolo">Acquista le Schede Analisi</h1>');
    expect(visibile(pagamento, SPENTE)).toContain("Ogni Scheda Analisi è lo studio completo di un'asta: rischi, confronto con i prezzi della zona e cosa controllare prima di offrire. La ricevi per email in PDF.");
    expect(visibile(pagamento, ACCESE)).toContain("Ogni Scheda Analisi è lo studio completo di un'asta: costo totale stimato, rischi con il rimando alla perizia, confronto con i prezzi della zona e cosa controllare prima di offrire. La ricevi per email in PDF. Prezzi IVA inclusa.");
    const principale = readFileSync("sito/pagamento.html", "utf8");
    expect(principale).toContain("Chiedo che il servizio inizi subito e che le schede omaggio siano attivate ora.");
  });
  it("sotto il nome di ogni offerta non si ripete quante sono", () => {
    expect(descrizioneOfferta({ nome: "1 Scheda Analisi", schede: 1, mesi_validita: 12 })).toBe("valida 12 mesi");
    expect(descrizioneOfferta({ nome: "3 Schede Analisi", schede: 3, mesi_validita: 12 })).toBe("valide 12 mesi");
    expect(descrizioneOfferta({ nome: "10 Schede Analisi", schede: 10, mesi_validita: 12 })).toBe("valide 12 mesi");
    expect(descrizioneOfferta({ nome: "Abbonamento mensile — fino a 50 Schede Analisi al mese", schede: 50, ricorrente: true })).toBe("disdici quando vuoi");
    // se un nome del listino non dice quante sono, la riga sotto lo dice ancora
    expect(descrizioneOfferta({ nome: "Pacchetto", schede: 3, mesi_validita: 12 })).toBe("3 Schede Analisi, valide 12 mesi");
    expect(descrizioneOfferta({ nome: "Abbonamento mensile", schede: 50, ricorrente: true })).toBe("fino a 50 Schede Analisi al mese, disdici quando vuoi");
  });
});

describe("interruttori: le pagine promettono solo ciò che il PDF contiene (Daniele, 21/12/2026)", () => {
  it("oggi sono tutti spenti: costo totale, pagina della perizia, planimetria, storia dei ribassi, esempio", () => {
    expect(SPENTE).toEqual({ costoTotale: false, paginaPerizia: false, planimetria: false, storia: false, esempio: "" });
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
    expect(acceso).toContain("La Scheda Analisi ti dice se conviene offrire e quanto: costo totale stimato, rischi con il rimando alla perizia, confronto con la zona, planimetria quando c'è e cosa controllare prima dell'offerta.");
    expect(acceso).toContain("Occupazione, conformità, rischi, costi e planimetria sono nella Scheda Analisi.");
    const oggi = visibile(home, SPENTE);
    expect(oggi).toContain("La Scheda Analisi ti dà quello che serve per decidere: rischi, confronto con la zona e cosa controllare prima dell'offerta.");
    expect(oggi).toContain("Occupazione, conformità, rischi e costi sono nella Scheda Analisi.");
  });
  it("voce «Planimetria» con il lucchetto: solo con la funzione attiva E una planimetria utilizzabile per quell'asta", () => {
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
