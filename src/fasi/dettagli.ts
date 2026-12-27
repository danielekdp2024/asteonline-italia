/**
 * Fase 2 e 3 — scarica la scheda, la salva (transazione unica) e archivia i PDF.
 * Un'asta diventa "dettaglio_completo" solo quando tutti i suoi allegati sono archiviati:
 * se l'esecuzione si interrompe, la successiva riprende da lì.
 */
import { createHash } from "node:crypto";
import { righeDaDettaglio, rigaStorico } from "../normalizza/asta.js";
import { ErroreFatale, ErroreNonTrovato, ErroreRichiestaFallita } from "../pvp/client.js";
import { scaricaAllegato, scaricaDettaglio, scaricaStorico } from "../pvp/dettaglio.js";
import type { ElementoRicerca } from "../pvp/schemi.js";
import { eImmagine } from "../storage/archivio.js";
import { genereFonteFoto } from "../foto/estrai.js";
import { controllaTempo, provinciaInQualcheZona, type Contesto } from "./contesto.js";

export type Esito = "nuova" | "aggiornata" | "fuori_zona" | "rimossa" | "assente" | "errore";

/** Toglie i doppioni per chiave, tenendo l'ULTIMA occorrenza (la più aggiornata). */
export function unici<T>(righe: T[], chiave: (r: T) => unknown): T[] {
  const m = new Map<unknown, T>();
  for (const r of righe) m.set(chiave(r), r);
  return [...m.values()];
}

export async function elaboraAsta(
  ctx: Contesto,
  id: number,
  opz: { elenco?: ElementoRicerca; conStorico: boolean },
): Promise<Esito> {
  controllaTempo(ctx);
  const scheda = await scaricaDettaglio(ctx.ep, id);
  if (!scheda) {
    const esiste = (await ctx.repo.idEsistenti([id])).has(id);
    if (esiste) {
      await ctx.repo.segnaRimossa(id);
      ctx.conta.rimosse++;
      return "rimossa";
    }
    return "assente";
  }
  const righe = righeDaDettaglio(scheda.dettaglio, scheda.raw, ctx.geo, opz.elenco);
  if (opz.elenco && !provinciaInQualcheZona(righe.asta.provincia, righe.asta.regione)) return "fuori_zona";

  const storico = opz.conStorico
    ? (await scaricaStorico(ctx.ep, scheda.dettaglio.lotto.idLotto)).map((s) => rigaStorico(scheda.dettaglio.lotto.idLotto, s))
    : [];
  // l'asta corrente entra sempre nello storico del suo lotto.
  // Il PVP a volte include l'annuncio stesso tra le "vendite precedenti": si tiene una riga sola.
  storico.push(rigaStorico(scheda.dettaglio.lotto.idLotto, scheda.dettaglio));

  const r = await ctx.repo.salvaAsta({
    ...righe,
    beni: unici(righe.beni, (b) => b.id_bene),
    allegati: unici(righe.allegati, (a) => a.id_allegato),
    eventi: unici(righe.eventi, (e) => e.id_evento),
    storico: unici(storico, (s) => s.id_annuncio),
    raw_elenco: opz.elenco ?? null,
  });
  if (r.nuova) ctx.conta.nuove++;
  else ctx.conta.aggiornate++;
  ctx.conta.variazioni += r.variazioni;

  await archiviaAllegati(ctx, id);
  return r.nuova ? "nuova" : "aggiornata";
}

/** Il PVP risponde? Si chiede la scheda dell'asta: qualunque risposta (anche «non esiste più») vuol dire sì. */
async function pvpRisponde(ctx: Contesto, idAnnuncio: number): Promise<boolean> {
  try {
    await scaricaDettaglio(ctx.ep, idAnnuncio);
    return true;
  } catch (err) {
    return !(err instanceof ErroreRichiestaFallita || err instanceof ErroreFatale);
  }
}

/** Giri in cui un file che dà errore viene riprovato prima di essere abbandonato. */
const MAX_TENTATIVI_FILE = 3;

export async function archiviaAllegati(ctx: Contesto, idAnnuncio: number) {
  const da = await ctx.repo.allegatiDaCaricare(idAnnuncio);
  for (const a of da) {
    controllaTempo(ctx);
    let contenuto: Buffer;
    try {
      contenuto = await scaricaAllegato(ctx.ep, a.link_pvp);
    } catch (err) {
      if (err instanceof ErroreNonTrovato) {
        // file rimosso dal PVP: lo segno per non riprovarlo all'infinito
        await ctx.repo.segnaAllegato(Number(a.id_allegato), "non-disponibile", "", "");
        continue;
      }
      if (err instanceof ErroreRichiestaFallita || err instanceof ErroreFatale) {
        // È rotto il file o è giù il PVP? Lo dice una richiesta che deve funzionare: la scheda della stessa asta.
        // Se risponde, il PVP c'è (e il conteggio delle richieste fallite di fila riparte da zero): il file si conta,
        // si salta e la raccolta continua. Prima tre file rotti di fila bastavano a fermare tutta la notte (13/12),
        // e il terzo non veniva nemmeno contato, così il blocco si ripeteva a ogni avvio.
        if (!(await pvpRisponde(ctx, idAnnuncio))) {
          throw new ErroreFatale(`Il PVP non risponde (allegato ${a.id_allegato} dell'asta ${idAnnuncio} e scheda dell'asta), interrompo.`);
        }
        const motivo = err instanceof ErroreRichiestaFallita ? err.motivo : (err as Error).message;
        const r = await ctx.repo.registraErroreAllegato(Number(a.id_allegato), MAX_TENTATIVI_FILE);
        console.warn(
          `   ⚠️ allegato ${a.id_allegato} dell'asta ${idAnnuncio} non scaricabile (${motivo}): tentativo ${r.tentativi}/${MAX_TENTATIVI_FILE}` +
            (r.abbandonato ? ", abbandonato (non-disponibile)" : ", lo riprovo al prossimo giro"),
        );
        continue;
      }
      throw err;
    }
    const sha = createHash("sha256").update(contenuto).digest("hex");
    const f = await ctx.archivio.carica({
      idAllegato: Number(a.id_allegato),
      idAnnuncio,
      provincia: a.sigla_provincia ?? "ND",
      tipo: a.tipo,
      nome: a.nome_file,
      contenuto,
    });
    await ctx.repo.segnaAllegato(Number(a.id_allegato), f.id, f.link, sha);
    // Un PNG animato contiene più pagine: in galleria si vedrebbe solo il primo fotogramma (la copertina), quindi non
    // si registra come foto ma come fonte da cui estrarre. Lo stesso per i PDF di foto e le perizie, prima mai letti.
    const genere = genereFonteFoto(a.nome_file, a.tipo, contenuto);
    if (genere) {
      // solo un segno per l'estrazione (spenta): se non riesce, il giro va avanti come prima
      try {
        await ctx.repo.registraFonteFoto(idAnnuncio, Number(a.id_allegato), genere);
      } catch (err) {
        console.warn(`   ⚠️  asta ${idAnnuncio}, fonte foto non registrata: ${err instanceof Error ? err.message : err}`);
      }
    } else if (eImmagine(a.nome_file)) await ctx.repo.registraImmagine(idAnnuncio, Number(a.id_allegato), a.link_pvp, f.id, f.link);
    ctx.conta.file++;
  }
  await ctx.repo.chiudiSeCompleta(idAnnuncio);
}
