/**
 * Ponte per il servizio Python sul Mac mini: riceve un JSON (dati dell'annuncio + perizie come testo o
 * come percorso di un PDF) e restituisce la scheda compilata da `leggiPerizia`. Nessuna logica nuova:
 * la lettura resta quella di estrazione.ts, il servizio non la riscrive.
 */
import { readFile } from "node:fs/promises";
import type Anthropic from "@anthropic-ai/sdk";
import {
  leggiPerizia,
  VERSIONE_SCHEDA,
  VERSIONE_SCHEDA_ESTESA,
  MODELLO_PERIZIE,
  type DatiAnnuncio,
  type EsitoLettura,
  type Perizia,
} from "./estrazione.js";

export interface RichiestaServizio {
  annuncio: DatiAnnuncio;
  /** ruolo "avviso": avviso di vendita letto insieme alla perizia (assente = perizia). */
  perizie: Array<
    { nome: string; nota?: string; ruolo?: "perizia" | "avviso" } & ({ tipo: "testo"; testo: string } | { tipo: "pdf"; percorso: string })
  >;
  /** "estesa": scheda versione 3 (dati catastali, diritto, conformità, formalità…). Assente = versione 2. */
  schema?: "base" | "estesa";
  /** "avviso": il documento è l'avviso di vendita (perizia non pubblicata). Assente = perizia. */
  documento?: "perizia" | "avviso";
}

export interface RispostaServizio {
  ok: boolean;
  errore?: string;
  versioneScheda: number;
  modello: string;
  esito?: EsitoLettura;
}

export async function eseguiRichiesta(
  client: Anthropic,
  r: RichiestaServizio,
  leggi: typeof leggiPerizia = leggiPerizia,
): Promise<RispostaServizio> {
  const base = { versioneScheda: r?.schema === "estesa" ? VERSIONE_SCHEDA_ESTESA : VERSIONE_SCHEDA, modello: MODELLO_PERIZIE };
  if (!r?.annuncio || !Array.isArray(r.perizie) || r.perizie.length === 0) {
    return { ok: false, errore: "richiesta incompleta: servono annuncio e almeno una perizia", ...base };
  }
  try {
    const perizie: Perizia[] = [];
    for (const p of r.perizie) {
      const ruolo = p.ruolo === "avviso" ? ("avviso" as const) : undefined;
      if (p.tipo === "pdf") perizie.push({ nome: p.nome, nota: p.nota, ruolo, tipo: "pdf", pdf: await readFile(p.percorso) });
      else perizie.push({ nome: p.nome, nota: p.nota, ruolo, tipo: "testo", testo: p.testo });
    }
    const opzioni = { schema: r.schema === "estesa" ? ("estesa" as const) : ("base" as const), documento: r.documento === "avviso" ? ("avviso" as const) : ("perizia" as const) };
    return { ok: true, esito: await leggi(client, r.annuncio, perizie, opzioni), ...base };
  } catch (e) {
    return { ok: false, errore: `${(e as Error).name}: ${(e as Error).message}`.slice(0, 300), ...base };
  }
}
