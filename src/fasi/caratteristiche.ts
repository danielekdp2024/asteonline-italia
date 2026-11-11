/**
 * Fase 4 — caratteristiche degli immobili dalle perizie (con l'AI).
 *
 * Per ogni asta futura non ancora letta: scarica le perizie da Google Drive (nessuna richiesta
 * al PVP), ne estrae il testo; se il testo è illeggibile o la perizia è una scansione, la manda
 * come PDF. Una chiamata a Claude per asta compila la scheda, salvata nella tabella `caratteristiche`.
 *
 * Senza ANTHROPIC_API_KEY la fase viene saltata. Si ferma da sola allo scadere del tempo
 * dell'esecuzione e riprende la volta successiva.
 */
import Anthropic from "@anthropic-ai/sdk";
import { leggiPerizia, MODELLO_PERIZIE, unitaPrincipale, type Perizia, type SchedaPerizia } from "../perizie/estrazione.js";
import { bastaIlTesto, paginaLeggibile, testoPdf } from "../perizie/testo.js";
import { controllaTempo, TempoScaduto, type Contesto } from "./contesto.js";

/** Oltre questa dimensione totale i PDF non si mandano (limite della richiesta: 32 MB in base64). */
const MAX_BYTE_PDF = 20 * 1024 * 1024;

export interface StatPerizie {
  lette: number;
  errori: number;
  tokenIngresso: number;
  tokenUscita: number;
}

export async function leggiPerizie(ctx: Contesto, opz: { massimo: number; parallele: number }): Promise<StatPerizie | null> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("\n📄 Perizie: manca ANTHROPIC_API_KEY, lettura saltata.");
    return null;
  }
  const client = new Anthropic();
  const ids = await ctx.repo.asteDaLeggere(opz.massimo);
  console.log(`\n📄 Perizie da leggere con l'AI (${MODELLO_PERIZIE}): ${ids.length}`);
  const stat: StatPerizie = { lette: 0, errori: 0, tokenIngresso: 0, tokenUscita: 0 };
  const esiti: Record<string, number> = {};
  let fatali: unknown = null;
  let i = 0;

  async function lavoratore() {
    while (!fatali) {
      const id = ids[i++];
      if (id === undefined) return;
      try {
        controllaTempo(ctx);
        const esito = await leggiUna(ctx, client, id, stat);
        esiti[esito] = (esiti[esito] ?? 0) + 1;
        stat.lette++;
        if (stat.lette % 20 === 0) console.log(`   ${stat.lette}/${ids.length} — token ${stat.tokenIngresso} + ${stat.tokenUscita}`);
      } catch (err) {
        // tempo scaduto o chiave API non valida: si fermano tutti
        if (err instanceof TempoScaduto || err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
          fatali = err;
          return;
        }
        stat.errori++;
        const m = err instanceof Error ? err.message : String(err);
        console.error(`   ⚠️  perizia dell'asta ${id}: ${m}`);
        await ctx.repo
          .salvaCaratteristiche({ id_annuncio: id, esito: "errore", dati: { errore: m.slice(0, 500) }, perizie: [] })
          .catch(() => {});
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, opz.parallele) }, lavoratore));
  console.log(`   esiti: ${JSON.stringify(esiti)} — token ingresso ${stat.tokenIngresso}, uscita ${stat.tokenUscita}`);
  if (fatali instanceof TempoScaduto) throw fatali;
  if (fatali) throw new Error(`Chiave API Anthropic non valida o senza permessi: ${(fatali as Error).message}`);
  return stat;
}

async function leggiUna(ctx: Contesto, client: Anthropic, id: number, stat: StatPerizie): Promise<string> {
  const righe = await ctx.repo.perizieAsta(id);
  const idsPerizie = righe.map((r) => Number(r.id_allegato));
  if (!righe.length) {
    await ctx.repo.salvaCaratteristiche({ id_annuncio: id, esito: "senza_perizia", dati: {}, perizie: [] });
    return "senza_perizia";
  }

  // testo dove basta, PDF dove serve (scansioni, testo "spazzatura"), entro il limite di dimensione
  const perizie: Perizia[] = [];
  let bytePdf = 0;
  for (const r of righe) {
    const contenuto = await ctx.archivio.leggi(r.drive_file_id);
    const t = await testoPdf(contenuto).catch(() => null);
    if (t && bastaIlTesto(t)) {
      perizie.push({ tipo: "testo", nome: r.nome_file, testo: t.pagine.join("\n\n") });
    } else if (bytePdf + contenuto.length <= MAX_BYTE_PDF) {
      perizie.push({ tipo: "pdf", nome: r.nome_file, pdf: contenuto });
      bytePdf += contenuto.length;
    } else if (t && t.leggibili > 0) {
      perizie.push({ tipo: "testo", nome: r.nome_file, testo: t.pagine.filter(paginaLeggibile).join("\n\n") });
    }
  }
  if (!perizie.length) {
    await ctx.repo.salvaCaratteristiche({ id_annuncio: id, esito: "perizia_illeggibile", dati: {}, perizie: idsPerizie });
    return "perizia_illeggibile";
  }

  const a = await ctx.repo.annuncioPerPerizia(id);
  const r = await leggiPerizia(
    client,
    {
      id,
      lotto: a?.numero_lotto ?? null,
      prezzoBase: a?.prezzo_base != null ? Number(a.prezzo_base) : null,
      comune: a?.comune ?? null,
      indirizzo: a?.indirizzo ?? null,
      descrizione: a?.descrizione ?? null,
    },
    perizie,
  );
  stat.tokenIngresso += r.tokenIngresso;
  stat.tokenUscita += r.tokenUscita;
  const fonte = perizie.some((p) => p.tipo === "pdf") ? "pdf" : "testo";
  const base = { id_annuncio: id, perizie: idsPerizie, fonte, modello: MODELLO_PERIZIE, token_ingresso: r.tokenIngresso, token_uscita: r.tokenUscita };

  if (!r.scheda) {
    await ctx.repo.salvaCaratteristiche({ ...base, esito: "errore", dati: { stop: r.stop } });
    return "errore";
  }
  const esito = !r.scheda.leggibile ? "perizia_illeggibile" : !r.scheda.lotto_trovato ? "lotto_non_trovato" : "ok";
  await ctx.repo.salvaCaratteristiche({ ...base, esito, ...colonne(r.scheda) });
  return esito;
}

/** Colonne di ricerca dalla scheda (unità principale + dati del lotto). */
export function colonne(s: SchedaPerizia) {
  const u = unitaPrincipale(s);
  const intero = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x));
  return {
    tipologia: u?.tipologia ?? null,
    camere: intero(u?.camere_da_letto),
    bagni: intero(u?.bagni),
    locali: intero(u?.locali),
    vani_catastali: u?.vani_catastali ?? null,
    mq: intero(u?.mq),
    mq_tipo: u?.mq_tipo ?? null,
    piano: u?.piano ?? null,
    ascensore: u?.ascensore ?? null,
    unita: s.unita.length,
    stato_occupazione: s.stato_occupazione,
    abusi: s.abusi,
    costo_regolarizzazione: s.costo_regolarizzazione_euro,
    spese_condominiali_insolute: s.spese_condominiali_insolute_euro,
    anno_costruzione: intero(s.anno_costruzione),
    classe_energetica: s.classe_energetica,
    stato_manutenzione: s.stato_manutenzione,
    pertinenze: s.pertinenze,
    sintesi: s.sintesi,
    dati: s,
  };
}
