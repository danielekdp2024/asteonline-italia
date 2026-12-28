/**
 * Link all'asta sul Portale delle Vendite Pubbliche (decisione di Daniele, 28/12/2026): sta solo nella Scheda Analisi a
 * pagamento. Non deve comparire nella pagina gratuita, nel suo codice né nei dati pubblici. Restano i dati della procedura.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAMPI_VIETATI, RX_LINK_PVP, datiPubblici, senzaLinkPvp, verificaPubblico, type Riga } from "../src/sito/pubblico.js";

const LINK = "https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=9000001";
const riga = (extra: Partial<Riga> = {}): Riga =>
  ({
    id_annuncio: 9000001, categoria: "IMMOBILE_RESIDENZIALE", tipologie_pvp: ["Appartamento"], comune: "Viterbo", provincia: "VT",
    regione: "Lazio", tribunale: "Viterbo", indirizzo: `Via Roma 1 (${LINK})`, procedura: "117", anno_procedura: 2023, numero_lotto: "LOTTO UNICO", prezzo_base: 100000,
    offerta_minima: 75000, data_ora_vendita: new Date("2027-01-12T10:00:00Z"), termine_offerte: new Date("2027-01-11T11:00:00Z"),
    descrizione: `Appartamento al piano secondo. Dettagli su ${LINK} e su www.pvp.giustizia.it.`, link_pvp: LINK,
    ultimo_controllo: new Date("2026-12-28T04:00:00Z"), lat: 42.42, lon: 12.1, esito: null, stato_occupazione: null, abusi: null,
    ...extra,
  }) as unknown as Riga;
const pubblici = (r: Riga) => {
  const { breve, scheda } = datiPubblici(r, { nFoto: 0, oggi: new Date("2026-12-28T12:00:00Z") });
  return { breve: JSON.parse(JSON.stringify(breve)), scheda: JSON.parse(JSON.stringify(scheda)) } as Record<"breve" | "scheda", Record<string, any>>;
};

describe("il link all'asta sul Portale sta solo nella Scheda Analisi", () => {
  it("i file pubblici di un'asta non hanno il link: né il campo né dentro la descrizione", () => {
    const { breve, scheda } = pubblici(riga());
    for (const file of [breve, scheda]) {
      for (const campo of ["pvp", "link_pvp", "linkPvp"]) expect(file).not.toHaveProperty(campo);
      expect(JSON.stringify(file)).not.toContain("giustizia.it");
      expect(verificaPubblico(file)).toEqual([]);
    }
    expect(scheda.descr).toBe("Appartamento al piano secondo. Dettagli su e su.");
    expect(scheda.ind).toBe("Via Roma 1 ()"); // in qualunque campo di testo, non solo nella descrizione
    for (const campo of ["pvp", "link_pvp", "linkPvp"]) expect(CAMPI_VIETATI).toContain(campo);
  });

  it("restano i dati della procedura: tribunale, numero di procedura e lotto", () => {
    const { scheda } = pubblici(riga());
    expect(scheda).toMatchObject({ trib: "Viterbo", rge: "117/2023", lotto: "LOTTO UNICO" });
  });

  it("il controllo prima della pubblicazione ferma un file che contiene il link, dovunque sia", () => {
    const { scheda } = pubblici(riga());
    expect(verificaPubblico({ ...scheda, pvp: LINK })).toContain("campo vietato «pvp»");
    expect(verificaPubblico({ ...scheda, descr: `vedi ${LINK}` })).toContain("link al Portale delle Vendite Pubbliche");
    expect(verificaPubblico({ ...scheda, altro: { nota: "resource-pvp.giustizia.it/allegati/1/perizia.pdf" } })).toContain("link al Portale delle Vendite Pubbliche");
  });

  it("senzaLinkPvp toglie solo gli indirizzi del Portale", () => {
    expect(senzaLinkPvp(`Vedi ${LINK}.`)).toBe("Vedi.");
    expect(senzaLinkPvp("Testo  con due spazi , senza indirizzi")).toBe("Testo  con due spazi , senza indirizzi");
    expect(senzaLinkPvp("Sito del custode: https://www.esempio.it/asta")).toBe("Sito del custode: https://www.esempio.it/asta");
    expect(senzaLinkPvp(null)).toBeNull();
    expect("PVP.GIUSTIZIA.IT/x".match(RX_LINK_PVP)).toHaveLength(1);
  });

  it("nessun file servito dal sito contiene l'indirizzo del Portale", () => {
    // pagine, codice e stili arrivano al visitatore così come sono. I file PHP no: lì l'indirizzo è ammesso solo nella
    // mail interna della richiesta di consulenza (richiesta.php), costruito dal numero dell'asta
    const serviti = readdirSync("sito").filter((f) => /\.(html|js|css|json|txt|xml|svg)$/.test(f));
    expect(serviti.length).toBeGreaterThan(5);
    for (const f of serviti) expect(readFileSync(`sito/${f}`, "utf8"), f).not.toMatch(/giustizia\.it|detail_annuncio|idAnnuncio/);
    const php = readdirSync("sito").filter((f) => f.endsWith(".php") && /giustizia\.it/.test(readFileSync(`sito/${f}`, "utf8")));
    expect(php).toEqual(["richiesta.php"]);
    const richiesta = readFileSync("sito/richiesta.php", "utf8");
    expect(richiesta.split("giustizia.it").length - 1).toBe(1);
    expect(richiesta).toContain("'  Asta sul PVP: ' . (ctype_digit((string) $astaId) ?");
    expect(richiesta).not.toContain("$asta['pvp']");
  });

  it("la pagina dell'asta nomina il Portale ma non lo collega, e il link è una voce della Scheda Analisi", () => {
    const home = readFileSync("sito/index.html", "utf8");
    const app = readFileSync("sito/app.js", "utf8");
    const vista = home.slice(home.indexOf('<main id="vista-scheda"'));
    expect(vista).toContain("Portale delle Vendite Pubbliche");
    expect(vista).not.toMatch(/<a[^>]*>[^<]*Portale delle Vendite Pubbliche/);
    expect(app).not.toMatch(/a\.pvp|linkPvp|sc-pvp/);
    expect(app).toContain("v.push('Link diretto all\\'asta sul Portale delle Vendite Pubbliche');");
  });
});
