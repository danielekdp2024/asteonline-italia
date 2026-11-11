/**
 * Fase 1 — trova gli annunci nuovi.
 *
 * Prima volta per una zona (backfill): ordina per data di vendita decrescente e scorre finché
 * le vendite sono più vecchie di GIORNI_DOPO_VENDITA giorni (il PVP non ha filtri per data).
 * Esecuzioni successive: ordina per data di pubblicazione decrescente e si ferma quando
 * le pubblicazioni sono anteriori all'ultima esecuzione riuscita (meno 3 giorni di margine).
 */
import { GIORNI_DOPO_VENDITA } from "../../config/zone.js";
import { paginaRicerca, provinciaElemento } from "../pvp/ricerca.js";
import type { ElementoRicerca } from "../pvp/schemi.js";
import { isoLocaleRoma } from "../normalizza/stato.js";
import { backfillCopreZona, controllaTempo, firmaZone, provinciaAmmessa, tipoAmmesso, zoneAttive, type Contesto } from "./contesto.js";

const MAX_PAGINE = 400;

export async function trovaNuove(ctx: Contesto): Promise<{ candidati: Map<number, ElementoRicerca>; zoneInBackfill: string[] }> {
  const candidati = new Map<number, ElementoRicerca>();
  const zoneInBackfill: string[] = [];
  const limiteVendita = isoLocaleRoma(new Date(Date.now() - GIORNI_DOPO_VENDITA * 86400_000));
  const ultimaOk = await ctx.repo.ultimaEsecuzioneOk();
  const fuoriZona = await ctx.repo.fuoriZonaNoti(firmaZone());
  let saltatiFuoriZona = 0;

  for (const zona of zoneAttive()) {
    const backfill = !backfillCopreZona(await ctx.repo.leggiConfig(`backfill:${zona.chiave}`), zona);
    if (backfill) zoneInBackfill.push(zona.chiave);
    const soglia = backfill || !ultimaOk ? null : new Date(ultimaOk.getTime() - 3 * 86400_000).toISOString().slice(0, 10);
    const ordinamento = backfill ? "dataVendita,desc" : "dataPubblicazione,desc";
    console.log(`\n📋 ${zona.chiave || "Italia"}: ${backfill ? "prima raccolta (backfill)" : `nuove pubblicazioni dal ${soglia}`}`);

    let trovatiZona = 0;
    for (let pagina = 0; pagina < MAX_PAGINE; pagina++) {
      controllaTempo(ctx);
      const p = await paginaRicerca(ctx.ep, { regione: zona.regione || undefined }, ordinamento, pagina);
      const inZona = p.elementi.filter((e) => tipoAmmesso(e.tipoLotto) && (provinciaAmmessa(zona, provinciaElemento(e)) || !provinciaElemento(e)));
      const validi = backfill ? inZona.filter((e) => (e.dataOraVendita ?? "") >= limiteVendita) : inZona;
      const noti = await ctx.repo.idEsistenti(validi.map((e) => e.id));
      for (const e of validi) {
        if (fuoriZona.has(e.id)) {
          saltatiFuoriZona++;
          continue;
        }
        if (!noti.has(e.id) && !candidati.has(e.id)) {
          candidati.set(e.id, e);
          trovatiZona++;
        }
      }
      const ultimo = p.elementi.at(-1);
      process.stdout.write(`\r   pagina ${pagina + 1}/${p.totalePagine} — nuovi finora: ${trovatiZona}   `);

      if (p.ultima || !ultimo) break;
      if (backfill && (ultimo.dataOraVendita ?? "") < limiteVendita) break;
      if (!backfill) {
        if (soglia && ultimo.dataPubblicazione < soglia) break;
        // sicurezza: pagina intera senza nulla di nuovo nelle nostre zone
        if (validi.length > 0 && validi.every((e) => noti.has(e.id) || fuoriZona.has(e.id))) break;
      }
      if (ctx.limiteNuove && candidati.size >= ctx.limiteNuove) break;
    }
    console.log("");
  }
  if (saltatiFuoriZona) console.log(`   (saltati ${saltatiFuoriZona} annunci già noti come fuori zona)`);
  return { candidati, zoneInBackfill };
}
