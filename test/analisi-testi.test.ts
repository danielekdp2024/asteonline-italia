/**
 * «Ho visto un annuncio» (sito/analisi.html e sito/analizza.php), decisioni di Daniele del 21/12/2026:
 * - esito positivo con i tempi veri di consegna;
 * - un solo messaggio per tutti gli altri casi, «Asta non disponibile o annuncio non riconosciuto»;
 * - «Scheda Analisi» al posto di «scheda» in tutti i testi che il cliente legge.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pagina = readFileSync("sito/analisi.html", "utf8");
const php = readFileSync("sito/analizza.php", "utf8");
const UNICO = "Asta non disponibile o annuncio non riconosciuto.";
// Casella del consenso e riga sulla privacy sotto il modulo: testi visti dal legale (7/12/2026), qui NON si toccano.
const CONSENSO = "Accetto di ricevere per email la scheda e le comunicazioni relative alla mia richiesta.";
const PRIVACY = "usa il numero o il link dell'asta e la tua email per cercare l'asta, prepararti la scheda e inviartela.";
/** Testi che il cliente legge: fuori i commenti, gli identificatori (a-ok-scheda, consenso_scheda, schede_gratuite…) e i due testi del legale. */
const testiPagina = pagina.replace(/\/\/.*$/gm, "").replace(/a-ok-scheda(-err)?|consenso_scheda|schede_(gratuite|pagate)/g, "")
  .replace(CONSENSO, "").replace(PRIVACY, "");
const testiPhp = [...php.matchAll(/=> \[\d+, (?:'((?:[^'\\]|\\.)*)'|[A-Z_]+)\]/g)].map((m) => m[1] ?? "").join("\n")
  + [...php.matchAll(/errore\(\d+, '((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1]).join("\n");

describe("un solo messaggio quando la Scheda Analisi non si può fare", () => {
  it("la pagina usa quel messaggio per la richiesta non trovata e per il link scritto male", () => {
    expect(pagina).toContain(`var TITOLO_NON_DISPONIBILE = '${UNICO}';`);
    expect(pagina).toContain("if (x.stato === 'non_trovata') { chiudi(); if (x.asta_chiusa) astaChiusa(x.asta_chiusa); else nonTrovata(); return; }");
    expect(pagina).toMatch(/!link_ \? 'Incolla il link dell\\'annuncio\.' : .* \? '' : TITOLO_NON_DISPONIBILE\)/);
  });
  it("non restano i testi che distinguevano i casi", () => {
    for (const vecchio of ["potrebbe essere stato rimosso", "vendita già conclusa", "al momento non è disponibile", "portale che non riusciamo",
      "deve cominciare con https", "non è più in vendita", "Numero dell\\'asta non valido"]) {
      expect(pagina + php, vecchio).not.toContain(vecchio);
    }
  });
  it("nel PHP link non valido e sito non letto rispondono con quel messaggio", () => {
    expect(php).toContain(`const NON_RICONOSCIUTO = '${UNICO}';`);
    for (const chiave of ["link_non_valido", "portale_non_supportato"]) {
      expect(php, chiave).toMatch(new RegExp(`'${chiave}' => \\[\\d+, NON_RICONOSCIUTO\\]`));
    }
    // i problemi che il cliente può risolvere da solo restano distinti
    expect(php).toMatch(/'email_non_valida' => \[400, 'Scrivi un indirizzo email valido\.'\]/);
    expect(php).toMatch(/'troppe_richieste' => \[429, /);
  });
});

describe("tempi veri di consegna", () => {
  const corpo = pagina.match(/function tempoConsegna\(posizione\)\{([\s\S]*?)\n  \}/)?.[1];
  const tempo = new Function("posizione", corpo ?? "throw new Error('tempoConsegna non trovata')") as (p?: unknown) => string;
  it("con poche richieste davanti: entro 5 minuti (non più 15)", () => {
    for (const p of [undefined, null, 1, 5]) expect(tempo(p)).toBe("di solito entro 5 minuti");
    expect(pagina).not.toContain("entro 15 minuti");
  });
  it("con la coda: un minuto a richiesta, arrotondato ai 5 minuti in su, e dice quante richieste ci sono prima", () => {
    expect(tempo(6)).toBe("ci sono 5 richieste prima della tua: di solito entro 10 minuti");
    expect(tempo(23)).toBe("ci sono 22 richieste prima della tua: di solito entro 25 minuti");
    expect(tempo(60)).toBe("ci sono 59 richieste prima della tua: di solito entro 60 minuti");
    expect(tempo(200)).toBe("ci sono 199 richieste prima della tua: di solito entro circa 4 ore");
  });
  it("la conferma usa la posizione che torna dalla richiesta", () => {
    expect(pagina).toContain("ricevuta(x.posizione); attendi(3000);");
    expect(pagina).toContain("', ' + tempoConsegna(posizione) + '. Puoi chiudere questa pagina.'");
  });
});

describe("«Scheda Analisi» al posto di «scheda»", () => {
  it("nella pagina nessun testo per il cliente dice ancora «scheda» o «schede» da solo", () => {
    const rimaste = [...testiPagina.matchAll(/[^\n]{0,40}\bsched[ae]\b(?! Analisi)[^\n]{0,20}/gi)].map((m) => m[0])
      .filter((r) => !/Schede Analisi|Scheda Analisi/.test(r) || /\bsched[ae]\b(?! Analisi)/.test(r.replace(/Sched[ae] Analisi/g, "")));
    expect(rimaste).toEqual([]);
  });
  it("nel PHP i messaggi per il cliente dicono «Scheda Analisi»", () => {
    expect(testiPhp).toContain("Per ricevere la Scheda Analisi devi accettare");
    expect(testiPhp.replace(/Sched[ae] Analisi/g, "")).not.toMatch(/\bsched[ae]\b/i);
  });
  it("la casella del consenso e la riga sulla privacy restano quelle viste dal legale", () => {
    expect(pagina).toContain(CONSENSO);
    expect(pagina).toContain(PRIVACY);
  });
  it("attesa, problema tecnico e consegna", () => {
    for (const t of ["Stiamo preparando la tua Scheda Analisi, ma ci vuole più del solito. Ti arriverà per email entro 24 ore: puoi chiudere questa pagina.",
      "La Scheda Analisi non ti è stata scalata: ti scriviamo entro 24 ore.", "Asta trovata: sto preparando la Scheda Analisi…",
      "'Scheda Analisi inviata a ' + dove + '.'", "Hai usato le tue Schede Analisi gratuite"]) expect(pagina, t).toContain(t);
  });
});
