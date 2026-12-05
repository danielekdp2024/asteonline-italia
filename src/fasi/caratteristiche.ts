/**
 * Fase 4 — caratteristiche degli immobili dalle perizie (con l'AI).
 *
 * Ogni notte legge in automatico solo abitazioni, negozi e uffici (regole in config/perizie.ts);
 * il resto si legge a richiesta (`--leggi-aste 123,456`). Le perizie arrivano da Google Drive
 * (nessuna richiesta al PVP): testo dove basta, PDF per scansioni o testo illeggibile.
 * Le perizie molto lunghe si accorciano sotto MAX_TOKEN_PERIZIA (prime pagine + pagine del lotto),
 * contando i token prima di spendere (il conteggio è gratuito).
 *
 * Senza ANTHROPIC_API_KEY la fase viene saltata. Si ferma da sola allo scadere del tempo,
 * con chiave non valida (errore) o al limite di spesa mensile (LimiteSpesa: avviso, non errore).
 */
import Anthropic from "@anthropic-ai/sdk";
import {
  MAX_TOKEN_PERIZIA,
  PAROLE_DA_LEGGERE,
  SOGLIA_LOTTI_COMMERCIALI,
  TIPOLOGIE_ABITAZIONE,
  TIPOLOGIE_NEGOZI_UFFICI,
} from "../../config/perizie.js";
import { PERTINENZE } from "../../config/tassonomia.js";
import {
  contaToken,
  leggiPerizia,
  MODELLO_PERIZIE,
  VERSIONE_SCHEDA,
  unitaPrincipale,
  type DatiAnnuncio,
  type Perizia,
  type SchedaPerizia,
} from "../perizie/estrazione.js";
import { bastaIlTesto, contaPagine, scegliPagine, soloPagine, testoPdf, type TestoPdf } from "../perizie/testo.js";
import { controllaTempo, TempoScaduto, type Contesto } from "./contesto.js";

/** Oltre questa dimensione totale i PDF si accorciano subito (limite della richiesta: 32 MB in base64). */
export const MAX_BYTE_PDF = 20 * 1024 * 1024;

/** Il limite di spesa (o il credito) dell'account Anthropic è esaurito: si riprende quando si libera. */
export class LimiteSpesa extends Error {}

/** L'errore dell'API indica limite di spesa o credito esaurito? */
export function eLimiteSpesa(err: unknown): boolean {
  if (!(err instanceof Anthropic.APIError)) return false;
  const tipo = (err as { type?: string }).type ?? "";
  if (err.status === 402 || tipo === "billing_error") return true;
  const m = err.message ?? "";
  return /credit balance|spend(ing)? limit|usage limit|billing/i.test(m) && !/rate limit/i.test(m);
}

export interface StatPerizie {
  lette: number;
  errori: number;
  accorciate: number;
  tokenIngresso: number;
  tokenUscita: number;
}

export async function leggiPerizie(
  ctx: Contesto,
  opz: { massimo: number; parallele: number; ids?: number[] },
): Promise<StatPerizie | null> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.log("\n📄 Perizie: manca ANTHROPIC_API_KEY, lettura saltata.");
    return null;
  }
  const client = new Anthropic();
  const ids =
    opz.ids ??
    (await ctx.repo.asteDaLeggere(opz.massimo, {
      abitazioni: TIPOLOGIE_ABITAZIONE,
      negoziUffici: TIPOLOGIE_NEGOZI_UFFICI,
      sogliaCommerciali: SOGLIA_LOTTI_COMMERCIALI,
      parole: PAROLE_DA_LEGGERE,
      pertinenze: [...PERTINENZE],
      versione: VERSIONE_SCHEDA,
    }));
  console.log(`\n📄 Perizie da leggere con l'AI (${MODELLO_PERIZIE})${opz.ids ? " a richiesta" : ""}: ${ids.length}`);
  const stat: StatPerizie = { lette: 0, errori: 0, accorciate: 0, tokenIngresso: 0, tokenUscita: 0 };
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
        // tempo scaduto, chiave non valida, limite di spesa: si fermano tutti (l'asta resta da leggere)
        if (
          err instanceof TempoScaduto ||
          err instanceof Anthropic.AuthenticationError ||
          err instanceof Anthropic.PermissionDeniedError ||
          eLimiteSpesa(err)
        ) {
          fatali ??= err;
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
  console.log(
    `   esiti: ${JSON.stringify(esiti)} — accorciate ${stat.accorciate} — token ingresso ${stat.tokenIngresso}, uscita ${stat.tokenUscita}`,
  );
  if (fatali instanceof TempoScaduto) throw fatali;
  if (eLimiteSpesa(fatali)) {
    throw new LimiteSpesa(
      `Limite di spesa (o credito) Anthropic raggiunto dopo ${stat.lette} perizie: lettura sospesa, ` +
        `riprende da sola quando il limite si libera. Dettaglio: ${(fatali as Error).message}`,
    );
  }
  if (fatali) throw new Error(`Chiave API Anthropic non valida o senza permessi: ${(fatali as Error).message}`);
  return stat;
}

export interface FilePerizia {
  nome: string;
  contenuto: Buffer;
  testo: TestoPdf | null;
  pagine: number;
  comeTesto: boolean;
}

async function leggiUna(ctx: Contesto, client: Anthropic, id: number, stat: StatPerizie): Promise<string> {
  const righe = await ctx.repo.perizieAsta(id);
  const idsPerizie = righe.map((r) => Number(r.id_allegato));
  if (!righe.length) {
    await ctx.repo.salvaCaratteristiche({ id_annuncio: id, esito: "senza_perizia", dati: {}, perizie: [] });
    return "senza_perizia";
  }

  const file: FilePerizia[] = [];
  for (const r of righe) {
    const contenuto = await ctx.archivio.leggi(r.drive_file_id);
    const t = await testoPdf(contenuto).catch(() => null);
    const pagine = t?.pagine.length || (await contaPagine(contenuto).catch(() => 0));
    if (!pagine) continue; // file non leggibile come PDF
    file.push({ nome: r.nome_file, contenuto, testo: t, pagine, comeTesto: !!t && bastaIlTesto(t) });
  }
  if (!file.length) {
    await ctx.repo.salvaCaratteristiche({ id_annuncio: id, esito: "perizia_illeggibile", dati: {}, perizie: idsPerizie });
    return "perizia_illeggibile";
  }

  const a = await ctx.repo.annuncioPerPerizia(id);
  const annuncio: DatiAnnuncio = {
    id,
    lotto: a?.numero_lotto ?? null,
    prezzoBase: a?.prezzo_base != null ? Number(a.prezzo_base) : null,
    comune: a?.comune ?? null,
    indirizzo: a?.indirizzo ?? null,
    descrizione: a?.descrizione ?? null,
  };

  // quota di pagine: tutte, salvo PDF troppo pesanti; poi si scende finché i token stanno sotto il tetto
  const totPagine = file.reduce((s, f) => s + f.pagine, 0);
  const bytePdf = file.filter((f) => !f.comeTesto).reduce((s, f) => s + f.contenuto.length, 0);
  let quota = bytePdf > MAX_BYTE_PDF ? (MAX_BYTE_PDF / bytePdf) * 0.9 : 1;
  let perizie = await prepara(file, annuncio.lotto, quota);
  // le pagine non pesano tutte uguale (foto ad alta risoluzione): si ricontrolla il peso reale
  for (let tentativo = 0; tentativo < 4; tentativo++) {
    const peso = perizie.reduce((s, p) => s + (p.tipo === "pdf" ? p.pdf.length : 0), 0);
    if (peso <= MAX_BYTE_PDF) break;
    quota = Math.min(quota, 1) * (MAX_BYTE_PDF / peso) * 0.8;
    perizie = await prepara(file, annuncio.lotto, quota);
  }
  const peso = perizie.reduce((s, p) => s + (p.tipo === "pdf" ? p.pdf.length : 0), 0);
  if (peso > MAX_BYTE_PDF) {
    // PDF con immagini condivise da tutte le pagine: tagliarlo non lo alleggerisce (caso raro)
    await ctx.repo.salvaCaratteristiche({
      id_annuncio: id,
      esito: "perizia_illeggibile",
      dati: { motivo: `PDF troppo pesante anche accorciato (${Math.round(peso / 1e6)} MB)` },
      perizie: idsPerizie,
    });
    return "perizia_illeggibile";
  }
  for (let tentativo = 0; tentativo < 3; tentativo++) {
    const token = await contaToken(client, annuncio, perizie);
    if (token <= MAX_TOKEN_PERIZIA) break;
    quota = Math.min(quota, 1) * (MAX_TOKEN_PERIZIA / token) * 0.9;
    perizie = await prepara(file, annuncio.lotto, quota);
  }
  const accorciata = perizie.some((p) => p.nota);
  if (accorciata) stat.accorciate++;

  const r = await leggiPerizia(client, annuncio, perizie);
  stat.tokenIngresso += r.tokenIngresso;
  stat.tokenUscita += r.tokenUscita;
  const fonte = perizie.some((p) => p.tipo === "pdf") ? "pdf" : "testo";
  const base = {
    id_annuncio: id,
    perizie: idsPerizie,
    fonte: accorciata ? `${fonte} (accorciata, ${totPagine} pagine)` : fonte,
    modello: MODELLO_PERIZIE,
    versione: VERSIONE_SCHEDA,
    token_ingresso: r.tokenIngresso,
    token_uscita: r.tokenUscita,
  };

  if (!r.scheda) {
    await ctx.repo.salvaCaratteristiche({ ...base, esito: "errore", dati: { stop: r.stop } });
    return "errore";
  }
  const esito = !r.scheda.leggibile ? "perizia_illeggibile" : !r.scheda.lotto_trovato ? "lotto_non_trovato" : "ok";
  await ctx.repo.salvaCaratteristiche({ ...base, esito, ...colonne(r.scheda) });
  return esito;
}

/** Perizie da mandare con una quota (0–1) delle pagine di ciascun file. */
export async function prepara(file: FilePerizia[], lotto: string | null, quota: number): Promise<Perizia[]> {
  const out: Perizia[] = [];
  for (const f of file) {
    const massimo = quota >= 1 ? f.pagine : Math.max(3, Math.floor(f.pagine * quota));
    const pagine = f.testo?.pagine ?? [];
    const scelte = scegliPagine(pagine, f.pagine, lotto, massimo);
    const nota = scelte.length < f.pagine ? `accorciata: ${scelte.length} pagine su ${f.pagine}` : undefined;
    if (f.comeTesto) {
      out.push({ tipo: "testo", nome: f.nome, nota, testo: scelte.map((i) => pagine[i]).join("\n\n") });
    } else {
      const pdf = nota ? await soloPagine(f.contenuto, scelte) : f.contenuto;
      out.push({ tipo: "pdf", nome: f.nome, nota, pdf });
    }
  }
  return out;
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
    valore_stima: s.valore_stima_euro,
    riscaldamento: s.riscaldamento,
    piani_edificio: intero(s.piani_edificio),
    descrizione: s.descrizione,
    dati: s,
  };
}
