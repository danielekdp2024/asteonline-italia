/**
 * Ponte per il servizio Python sul Mac mini: riceve un JSON (dati dell'annuncio + perizie come testo o
 * come percorso di un PDF) e restituisce la scheda compilata da `leggiPerizia`. Nessuna logica nuova:
 * la lettura resta quella di estrazione.ts, il servizio non la riscrive.
 */
import { readFile } from "node:fs/promises";
import type Anthropic from "@anthropic-ai/sdk";
import { leggiPerizia, VERSIONE_SCHEDA, MODELLO_PERIZIE, type DatiAnnuncio, type EsitoLettura, type Perizia } from "./estrazione.js";

export interface RichiestaServizio {
  annuncio: DatiAnnuncio;
  perizie: Array<{ nome: string; nota?: string; tipo: "testo"; testo: string } | { nome: string; nota?: string; tipo: "pdf"; percorso: string }>;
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
  const base = { versioneScheda: VERSIONE_SCHEDA, modello: MODELLO_PERIZIE };
  if (!r?.annuncio || !Array.isArray(r.perizie) || r.perizie.length === 0) {
    return { ok: false, errore: "richiesta incompleta: servono annuncio e almeno una perizia", ...base };
  }
  try {
    const perizie: Perizia[] = [];
    for (const p of r.perizie) {
      if (p.tipo === "pdf") perizie.push({ nome: p.nome, nota: p.nota, tipo: "pdf", pdf: await readFile(p.percorso) });
      else perizie.push({ nome: p.nome, nota: p.nota, tipo: "testo", testo: p.testo });
    }
    return { ok: true, esito: await leggi(client, r.annuncio, perizie), ...base };
  } catch (e) {
    return { ok: false, errore: `${(e as Error).name}: ${(e as Error).message}`.slice(0, 300), ...base };
  }
}
