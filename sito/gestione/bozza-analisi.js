// Bozza dell'analisi della perizia per lo staff. Due origini, in ordine di preferenza:
//  1. la lettura dedicata fatta di notte dal motore (colonna `bozza` di analisi_perizie);
//  2. la scheda che il motore ha già letto per il sito (colonna `scheda_perizia` della vista):
//     c'è subito, ma copre poco il metodo di stima e i vincoli.
// È solo un punto di partenza: il cliente vede il testo che lo staff salva e rende pronto.

export const PARTI_BOZZA = ["occupazione", "difformita", "stima", "vincoli_spese"];
const euro = (n) => `${Number(n).toLocaleString("it-IT", { maximumFractionDigits: 2, useGrouping: "always" })} €`;
const righe = (r) => r.filter(Boolean).map((x) => `- ${x}`).join("\n");
const frase = (s) => { const t = String(s).trim(); return /[.!?]$/.test(t) ? t : `${t}.`; };
const MANCA = "Dato non presente nella scheda letta dal motore: da ricavare dalla perizia.";

/**
 * La bozza dai dati già letti lascia dei promemoria per lo staff ("da ricavare dalla perizia"):
 * finché ce n'è uno, il testo non è pronto per il cliente.
 */
export const restaDaCompletare = (testi) => testi.some((t) => /da ricavare dalla perizia|Dato non presente nella scheda/i.test(t ?? ""));

/** Bozza dai dati che il motore ha già letto dalla perizia (scheda) e dall'annuncio. */
export function bozzaDaScheda(s, asta = {}) {
  if (!s || typeof s !== "object" || !Object.keys(s).length) return null;
  const haValore = (x) => x != null && x !== "";
  return {
    occupazione: righe([
      haValore(s.stato_occupazione) ? `Stato indicato in perizia: ${s.stato_occupazione}.` : MANCA,
      haValore(s.stato_occupazione_nota) && frase(s.stato_occupazione_nota),
    ]),
    difformita: righe([
      s.abusi === true ? "La perizia segnala abusi o difformità." : s.abusi === false ? "La perizia non segnala abusi o difformità." : MANCA,
      haValore(s.abusi_nota) && frase(s.abusi_nota),
      haValore(s.costo_regolarizzazione_euro) && `Costo di regolarizzazione indicato dal perito: ${euro(s.costo_regolarizzazione_euro)}.`,
    ]),
    stima: righe([
      haValore(s.valore_stima_euro) ? `Valore di stima finale del perito: ${euro(s.valore_stima_euro)}.` : MANCA,
      haValore(s.valore_mercato_euro) && `Valore di mercato prima degli abbattimenti: ${euro(s.valore_mercato_euro)}.`,
      haValore(asta.prezzo_base) && `Dall'annuncio (non dalla perizia): prezzo base ${euro(asta.prezzo_base)}`
        + (haValore(asta.offerta_minima) ? `, offerta minima ${euro(asta.offerta_minima)}.` : "."),
      "Metodo di stima, valori unitari e detrazioni: da ricavare dalla perizia.",
    ]),
    vincoli_spese: righe([
      haValore(s.spese_condominiali_insolute_euro) && `Spese condominiali non pagate indicate in perizia: ${euro(s.spese_condominiali_insolute_euro)}.`,
      "Formalità, servitù, vincoli e costi di cancellazione: da ricavare dalla perizia.",
    ]),
  };
}

/**
 * La bozza da proporre allo staff per una riga di `gestione_analisi`.
 * Restituisce { origine: "lettura" | "scheda", parti, daVerificare, info } oppure null; `problema`
 * dice perché la lettura dedicata non c'è (ancora), se si sa.
 */
export function bozzaPer(p) {
  const b = p?.bozza;
  const problema = b?.errore ? `La lettura dedicata non è riuscita: ${b.errore}` : null;
  if (b && !b.errore && PARTI_BOZZA.some((k) => b[k])) {
    return { origine: "lettura", parti: Object.fromEntries(PARTI_BOZZA.map((k) => [k, b[k] ?? ""])),
      daVerificare: Array.isArray(b.da_verificare) ? b.da_verificare : [],
      info: { creataIl: b.creata_il ?? null, documenti: Array.isArray(b.documenti) ? b.documenti : [], accorciata: !!b.accorciata }, problema: null };
  }
  const parti = bozzaDaScheda(p?.scheda_perizia, p);
  if (!parti) return problema ? { origine: null, parti: null, daVerificare: [], info: null, problema } : null;
  return { origine: "scheda", parti, daVerificare: [], info: null, problema };
}
