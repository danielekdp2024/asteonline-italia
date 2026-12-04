/**
 * Fase 2 e 3 — scarica la scheda, la salva (transazione unica) e archivia i PDF.
 * Un'asta diventa "dettaglio_completo" solo quando tutti i suoi allegati sono archiviati:
 * se l'esecuzione si interrompe, la successiva riprende da lì.
 */
import { createHash } from "node:crypto";
import { righeDaDettaglio, rigaStorico } from "../normalizza/asta.js";
import { ErroreNonTrovato, ErroreRichiestaFallita } from "../pvp/client.js";
import { scaricaAllegato, scaricaDettaglio, scaricaStorico } from "../pvp/dettaglio.js";
import type { ElementoRicerca } from "../pvp/schemi.js";
import { eImmagine } from "../storage/archivio.js";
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
      if (err instanceof ErroreRichiestaFallita) {
        // un file che non si scarica non ferma la raccolta: lo conto e lo riprovo ai giri successivi, poi lo abbandono
        const r = await ctx.repo.registraErroreAllegato(Number(a.id_allegato), MAX_TENTATIVI_FILE);
        console.warn(
          `   ⚠️ allegato ${a.id_allegato} dell'asta ${idAnnuncio} non scaricabile (${err.motivo}): tentativo ${r.tentativi}/${MAX_TENTATIVI_FILE}` +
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
    if (eImmagine(a.nome_file)) await ctx.repo.registraImmagine(idAnnuncio, Number(a.id_allegato), a.link_pvp, f.id, f.link);
    ctx.conta.file++;
  }
  await ctx.repo.chiudiSeCompleta(idAnnuncio);
}
