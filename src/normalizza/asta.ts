/**
 * Trasforma una scheda PVP nelle righe del database (aste, beni, allegati, eventi, lotto).
 * Funzione pura: nessun accesso a rete o DB, quindi testabile sulle fixture.
 */
import { createHash } from "node:crypto";
import type { Dettaglio, ElementoRicerca } from "../pvp/schemi.js";
import { categoriaInterna } from "./categorie.js";
import type { Geografia } from "./geografia.js";
import { nomeTribunale } from "./geografia.js";
import { dataOraPvp, dataPvp, statoAsta } from "./stato.js";

const intOrNull = (v: unknown) => {
  const n = Number(v);
  return v == null || v === "" || Number.isNaN(n) ? null : n;
};

export function righeDaDettaglio(d: Dettaglio, raw: unknown, geo: Geografia, elenco?: ElementoRicerca) {
  const ind = d.lotto.indirizzo ?? d.beni?.[0]?.indirizzo ?? elenco?.indirizzo ?? null;
  const g = geo.risolvi({
    codProvincia: (ind as any)?.codProvincia,
    codComune: (ind as any)?.codComune,
    descComune: (ind as any)?.descComune,
    provinciaTesto: (ind as any)?.descProvincia ?? elenco?.indirizzo?.provincia,
    cittaTesto: elenco?.indirizzo?.citta,
  });
  const tipologie = [...new Set((d.beni ?? []).map((b) => b.codTipologiaBene).filter(Boolean) as string[])];
  const disp = [...new Set((d.beni ?? []).map((b) => b.disponibilitaDesc ?? b.disponibilita).filter(Boolean))];
  const p = d.procedura ?? null;
  const cap = (ind as any)?.cap ?? (ind as any)?.via?.match(/\b(\d{5})\b/)?.[1] ?? null;

  const asta = {
    id_annuncio: d.idVendita,
    id_lotto: d.lotto.idLotto,
    tribunale: nomeTribunale(p?.descUfficio ?? elenco?.tribunale ?? null),
    cod_tribunale: p?.codUfficio ?? elenco?.codiceTribunale ?? null,
    procedura: p?.numeRg != null ? String(p.numeRg) : (elenco?.procedura ?? null),
    anno_procedura: intOrNull(p?.numeAnnoRg),
    rito: p?.descTipoRito ?? null,
    registro: (p as any)?.descTipoRegistro ?? null,
    numero_lotto: d.lotto.codLotto ?? elenco?.numeroLotto ?? null,
    tipo_lotto: d.lotto.codTipoLotto ?? elenco?.tipoLotto ?? null,
    categoria_pvp: d.lotto.codTipoCategLotto ?? elenco?.categoriaLotto ?? null,
    tipologie_pvp: tipologie.length ? tipologie : (elenco?.categoriaBene ?? []),
    categoria: categoriaInterna(
      d.lotto.codTipoLotto ?? elenco?.tipoLotto,
      d.lotto.codTipoCategLotto ?? elenco?.categoriaLotto,
      tipologie.length ? tipologie : elenco?.categoriaBene,
    ),
    descrizione: d.lotto.descLotto ?? elenco?.descLotto ?? null,
    indirizzo: (ind as any)?.via ?? null,
    cap,
    ...g,
    lat: (ind as any)?.coordinate?.latitudine ?? null,
    lon: (ind as any)?.coordinate?.longitudine ?? null,
    prezzo_base: d.impoBaseAsta ?? null,
    offerta_minima: d.impoOffertaMinima ?? null,
    rialzo_minimo: d.impoOffertaAumento ?? null,
    tipo_vendita: d.descTipoVendita ?? null,
    modalita_vendita: d.descModVendita ?? null,
    data_ora_vendita: dataOraPvp(d.dataVendita, d.oraVendita),
    termine_offerte: dataOraPvp(d.dataTermPresOff, d.oraTermPresOff),
    data_pubblicazione: dataPvp(d.dataDiPubblicazione) ?? elenco?.dataPubblicazione ?? null,
    stato_occupazione: disp.join(", ") || null,
    stato: statoAsta(d),
    esito_pvp: d.codEsito ?? null,
    desc_esito: d.descEsito ?? null,
    data_conclusione: dataPvp(d.dataConclusione),
    stato_annuncio_pvp: d.flgStatoAnnuncio ?? null,
    raw_dettaglio: raw,
    hash_dettaglio: hashStabile(raw),
  };

  const beni = (d.beni ?? []).map((b) => ({
    id_bene: b.idBene,
    id_annuncio: d.idVendita,
    tipologia: b.codTipologiaBene ?? null,
    descrizione: b.descrizione ?? null,
    disponibilita: b.disponibilitaDesc ?? b.disponibilita ?? null,
    dati_catastali: b.datiCatastali ?? [],
  }));

  // allegati della vendita + eventuali allegati dei singoli beni (senza duplicati)
  const tuttiAllegati = new Map<number, any>();
  for (const a of [...(d.allegati ?? []), ...(d.beni ?? []).flatMap((b) => b.allegati ?? [])]) tuttiAllegati.set(a.idAllegato, a);
  const allegati = [...tuttiAllegati.values()].map((a) => ({
    id_allegato: a.idAllegato,
    id_annuncio: d.idVendita,
    tipo: a.codiceTipoAllegato ?? null,
    nome_file: a.nomeFile,
    dimensione: a.dimensioneAllegato ?? null,
    link_pvp: a.linkAllegato,
  }));

  const eventi = (d.eventiSignificativiEstesi ?? []).map((e) => ({
    id_evento: e.idEventiSignificativi,
    id_annuncio: d.idVendita,
    data: dataPvp(e.data),
    cod_tipo: e.codTipologia ?? null,
    tipo: e.tipologia ?? null,
    note: e.note ?? null,
  }));

  const lotto = {
    id_lotto: d.lotto.idLotto,
    tribunale: asta.tribunale,
    procedura: asta.procedura,
    anno_procedura: asta.anno_procedura,
    numero_lotto: asta.numero_lotto,
  };

  return { asta, beni, allegati, eventi, lotto };
}

export function rigaStorico(idLotto: number, d: Dettaglio) {
  return {
    id_lotto: idLotto,
    id_annuncio: d.idVendita,
    data_vendita: dataOraPvp(d.dataVendita, d.oraVendita),
    prezzo_base: d.impoBaseAsta ?? null,
    offerta_minima: d.impoOffertaMinima ?? null,
    esito: d.codEsito ?? null,
    desc_esito: d.descEsito ?? null,
  };
}

/** Hash indipendente dall'ordine delle chiavi, per rilevare variazioni della scheda. */
export function hashStabile(v: unknown): string {
  const ordina = (x: any): any =>
    Array.isArray(x)
      ? x.map(ordina)
      : x && typeof x === "object"
        ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ordina(x[k])]))
        : x;
  return createHash("sha256").update(JSON.stringify(ordina(v))).digest("hex");
}

/** Campi confrontati per registrare le variazioni leggibili. */
export const CAMPI_VARIAZIONE = [
  "prezzo_base",
  "offerta_minima",
  "rialzo_minimo",
  "data_ora_vendita",
  "termine_offerte",
  "stato",
  "esito_pvp",
  "stato_occupazione",
  "stato_annuncio_pvp",
] as const;
