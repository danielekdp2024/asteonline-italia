import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Condizioni di vendita (Daniele, 21/12/2026: ok del legale al nome «Scheda Analisi»).
 * Il nome del prodotto e delle offerte è quello che il cliente vede al pagamento; le tre frasi della casella del recesso
 * sono parola per parola quelle di pagamento.html.
 * Legale, 22/12/2026: il recesso è sempre «entro 14 giorni dal pagamento»; la disdetta dell'abbonamento ha un solo canale,
 * la mail a clienti@ (il portale clienti di Stripe resta solo per carta e storico dei pagamenti).
 */
const condizioni = readFileSync("sito/condizioni-di-vendita.html", "utf8");
const pagamento = readFileSync("sito/pagamento.html", "utf8");
const testo = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");

describe("condizioni di vendita: nome del prodotto e recesso", () => {
  it("il prodotto si chiama «Scheda Analisi» e le offerte hanno i nomi del pagamento", () => {
    const t = testo(condizioni);
    expect(t).toContain("Una Scheda Analisi (di seguito «scheda»)");
    for (const nome of ["1 Scheda Analisi", "3 Schede Analisi", "10 Schede Analisi", "Abbonamento mensile"]) expect(t).toContain(nome);
    for (const vecchio of ["scheda dell'asta", "Pacchetto da 3", "Pacchetto da 10", "Pacchetti da 3"]) expect(t).not.toContain(vecchio);
  });

  it("prezzi, quantità e validità non sono cambiati", () => {
    const righe = [...condizioni.matchAll(/<tr><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g)].map((r) => r.slice(1, 5));
    expect(righe).toEqual([
      ["1 Scheda Analisi", "9 €", "1", "12 mesi dall'acquisto"],
      ["3 Schede Analisi", "15 €", "3", "12 mesi dall'acquisto"],
      ["10 Schede Analisi", "19 €", "10", "12 mesi dall'acquisto"],
      ["Abbonamento mensile", "29 € al mese", "fino a 50 al mese", "mese per mese, rinnovo automatico"],
    ]);
  });

  it("le tre frasi della casella del recesso sono identiche a quelle di pagamento.html", () => {
    const frasi = Object.fromEntries(
      [...pagamento.matchAll(/^\s*(singola|pacchetto|abbonamento): '((?:[^'\\]|\\.)*)',?$/gm)].map((m) => [m[1], m[2].replace(/\\'/g, "'")]),
    );
    expect(Object.keys(frasi).sort()).toEqual(["abbonamento", "pacchetto", "singola"]);
    const t = testo(condizioni);
    for (const frase of Object.values(frasi)) expect(t).toContain(`☐ «${frase}»`);
    expect(frasi.pacchetto).toBe("Chiedo che il servizio inizi subito. So che posso recedere entro 14 giorni dal pagamento con rimborso completo solo se ho usato al massimo una scheda; dalla seconda scheda il diritto di recesso si perde.");
    // la casella già scritta nella pagina (prima che lo script la aggiorni) è la stessa
    expect(testo(pagamento)).toContain(frasi.pacchetto);
  });

  it("recesso: ovunque «entro 14 giorni dal pagamento»", () => {
    for (const [nome, pagina] of [["condizioni", condizioni], ["pagamento", pagamento]] as const) {
      const volte = [...testo(pagina).matchAll(/reced\w+ entro 14 giorni(.{0,14})/g)].map((m) => m[1]);
      expect([nome, volte.length > 0]).toEqual([nome, true]);
      for (const dopo of volte) expect([nome, dopo.startsWith(" dal pagamento")]).toEqual([nome, true]);
    }
  });

  it("disdetta dell'abbonamento: un solo canale, la mail a clienti@; il portale resta per carta e pagamenti", () => {
    const c = testo(condizioni), p = testo(pagamento);
    expect(c).toContain("Come si disdice: in qualsiasi momento, scrivendo a clienti@asteonlineitalia.it dall'indirizzo email dell'abbonamento.");
    expect(c).toContain("può riattivare l'abbonamento scrivendo allo stesso indirizzo");
    expect(c).toContain("Si chiude solo con la disdetta per email, con effetto a fine periodo");
    expect(c).toContain("Dal portale non si disdice e non si cambia piano.");
    expect(p).toContain("L'abbonamento si disdice scrivendo a clienti@asteonlineitalia.it");
    expect(pagamento).toContain("L\\u2019abbonamento si disdice scrivendo a clienti@asteonlineitalia.it. Le regole sono nelle");
    for (const pagina of [condizioni, pagamento]) {
      expect(pagina).not.toMatch(/Gestisci o disdici/);
      expect(testo(pagina)).not.toMatch(/disd\w+ (dal|nel|con il|tramite il) (link|portale)/i);
    }
    expect(pagamento).toContain("a.textContent = 'Aggiorna la carta o vedi i pagamenti'");
  });

  // Daniele, 22/12/2026 (decisione definitiva): le Schede Analisi sono un acquisto a sé, senza collegamento con la
  // consulenza. Nessuno sconto né restituzione delle Schede con la firma del mandato: nessuna pagina può prometterlo.
  it("nessuna pagina promette uno sconto o una restituzione delle Schede sulla consulenza", () => {
    const VIETATE = [
      /scont\w*[^.]{0,80}(consulen|mandato|incarico)/i, /(consulen|mandato|incarico)[^.]{0,80}scont/i,
      /scal\w*[^.]{0,40}(costo|prezzo|compenso|onorario)[^.]{0,40}(consulen|mandato|incarico)/i,
      /(restitu|rimbors|detra|decurt)\w*[^.]{0,60}sched\w*[^.]{0,80}(consulen|mandato|incarico)/i,
      /(consulen|mandato|incarico)[^.]{0,80}(restitu|rimbors|detra|decurt)\w*[^.]{0,40}sched/i,
    ];
    const file = readdirSync("sito").filter((f) => /\.(html|js|php)$/.test(f));
    expect(file).toEqual(expect.arrayContaining(["index.html", "condizioni-di-vendita.html", "pagamento.html", "analisi.html", "app.js"]));
    for (const f of file) {
      const t = testo(readFileSync(`sito/${f}`, "utf8"));
      for (const r of VIETATE) expect([f, r.source, r.test(t)]).toEqual([f, r.source, false]);
    }
    // la regola riconosce le frasi che deve fermare
    for (const frase of ["Se firmi il mandato ti scontiamo le Schede acquistate", "Il costo delle Schede viene scalato dal compenso della consulenza",
                         "con il mandato ti rimborsiamo le Schede Analisi"]) expect(VIETATE.some((r) => r.test(frase))).toBe(true);
  });
});
