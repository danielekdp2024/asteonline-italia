/**
 * Fase 2 e 3 — scarica la scheda, la salva (transazione unica) e archivia i PDF.
 * Un'asta diventa "dettaglio_completo" solo quando tutti i suoi allegati sono archiviati:
 * se l'esecuzione si interrompe, la successiva riprende da lì.
 */
import { createHash } from "node:crypto";
import { righeDaDettaglio, rigaStorico } from "../normalizza/asta.js";
import { ErroreNonTrovato } from "../pvp/client.js";
import { scaricaAllegato, scaricaDettaglio, scaricaStorico } from "../pvp/dettaglio.js";
import type { ElementoRicerca } from "../pvp/schemi.js";
import { eImmagine } from "../storage/archivio.js";
import { controllaTempo, provinciaInQualcheZona, type Contesto } from "./contesto.js";

export type Esito = "nuova" | "aggiornata" | "fuori_zona" | "rimossa" | "assente";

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
  // l'asta corrente entra sempre nello storico del suo lotto
  storico.push(rigaStorico(scheda.dettaglio.lotto.idLotto, scheda.dettaglio));

  const r = await ctx.repo.salvaAsta({ ...righe, storico, raw_elenco: opz.elenco ?? null });
  if (r.nuova) ctx.conta.nuove++;
  else ctx.conta.aggiornate++;
  ctx.conta.variazioni += r.variazioni;

  await archiviaAllegati(ctx, id);
  return r.nuova ? "nuova" : "aggiornata";
}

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
