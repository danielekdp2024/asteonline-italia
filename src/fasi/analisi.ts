/**
 * Fase 4b — bozze di analisi della perizia chieste dai clienti registrati (area clienti).
 *
 * Per ogni analisi richiesta e ancora senza bozza: rilegge la perizia (e le integrazioni) da
 * Google Drive e fa scrivere all'AI le quattro parti. La bozza resta nella colonna `bozza`,
 * che vede solo lo staff: il cliente legge il testo solo quando una persona lo rende pronto.
 *
 * Poche letture a notte (al massimo 3 analisi per cliente). Se due clienti chiedono la stessa
 * asta la bozza si scrive una volta sola. Se qualcosa non riesce, nella bozza resta il motivo e
 * si riprova per tre notti; lo staff può comunque scrivere l'analisi a mano.
 *
 * Senza ANTHROPIC_API_KEY, o se la migrazione 0007 non è applicata, la fase viene saltata.
 */
import Anthropic from "@anthropic-ai/sdk";
import { BozzaAnalisi, contaTokenAnalisi, MODELLO_ANALISI, scriviBozza, VERSIONE_BOZZA, type EsitoBozza } from "../perizie/analisi.js";
import type { DatiAnnuncio, Perizia } from "../perizie/estrazione.js";
import { bastaIlTesto, contaPagine, testoPdf } from "../perizie/testo.js";
import { eLimiteSpesa, LimiteSpesa, MAX_BYTE_PDF, prepara, type FilePerizia } from "./caratteristiche.js";
import { TempoScaduto, type Contesto } from "./contesto.js";

/** Tetto di token in ingresso per una bozza: sopra, la perizia si accorcia (e la bozza lo dice). */
const MAX_TOKEN_ANALISI = Number(process.env.MAX_TOKEN_ANALISI ?? 300_000);

/** Quello che finisce nella colonna `bozza` quando la lettura riesce. */
export type BozzaSalvata = Omit<BozzaAnalisi, "lotto_trovato" | "leggibile"> & {
  versione: number;
  modello: string;
  creata_il: string;
  documenti: string[];
  accorciata: boolean;
};

export interface StatAnalisi {
  scritte: number;
  riusate: number;
  non_riuscite: number;
  tokenIngresso: number;
  tokenUscita: number;
}

type Scrivi = (annuncio: DatiAnnuncio, perizie: Perizia[]) => Promise<EsitoBozza>;
type Conta = (annuncio: DatiAnnuncio, perizie: Perizia[]) => Promise<number>;

export async function bozzeAnalisi(
  ctx: Pick<Contesto, "repo" | "archivio" | "scadenza">,
  opz: { massimo?: number; scrivi?: Scrivi; conta?: Conta } = {},
): Promise<StatAnalisi | null> {
  const daFare = await ctx.repo.analisiDaPreparare(opz.massimo ?? 30);
  if (daFare === null) return null; // area clienti non ancora attiva sul database
  if (!daFare.length) return { scritte: 0, riusate: 0, non_riuscite: 0, tokenIngresso: 0, tokenUscita: 0 };

  let scrivi = opz.scrivi;
  let conta = opz.conta;
  if (!scrivi) {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.log(`\n📝 Analisi delle perizie: ${daFare.length} da preparare, ma manca ANTHROPIC_API_KEY: saltate.`);
      return null;
    }
    const client = new Anthropic();
    scrivi = (a, p) => scriviBozza(client, a, p);
    conta = (a, p) => contaTokenAnalisi(client, a, p);
  }
  console.log(`\n📝 Analisi delle perizie da preparare per lo staff (${MODELLO_ANALISI}): ${daFare.length}`);
  const stat: StatAnalisi = { scritte: 0, riusate: 0, non_riuscite: 0, tokenIngresso: 0, tokenUscita: 0 };

  for (const r of daFare) {
    if (Date.now() > ctx.scadenza) throw new TempoScaduto("Tempo massimo dell'esecuzione raggiunto: riprendo alla prossima.");
    try {
      const pronta = await ctx.repo.bozzaAnalisiEsistente(r.id_annuncio);
      if (pronta) {
        await ctx.repo.salvaBozzaAnalisi(r.id, pronta);
        stat.riusate++;
        continue;
      }
      const esito = await unaBozza(ctx, r.id_annuncio, scrivi, conta, stat);
      if ("errore" in esito) {
        stat.non_riuscite++;
        console.warn(`   ⚠️  analisi ${r.id} (asta ${r.id_annuncio}): ${esito.errore}`);
        await ctx.repo.salvaBozzaAnalisi(r.id, { errore: esito.errore, tentativi: r.tentativi + 1, creata_il: new Date().toISOString() });
      } else {
        await ctx.repo.salvaBozzaAnalisi(r.id, esito);
        stat.scritte++;
      }
    } catch (err) {
      // chiave non valida o limite di spesa: inutile continuare (le analisi restano da preparare)
      if (eLimiteSpesa(err)) {
        throw new LimiteSpesa(`Limite di spesa (o credito) Anthropic raggiunto durante le analisi delle perizie: ${(err as Error).message}`);
      }
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new Error(`Chiave API Anthropic non valida o senza permessi: ${err.message}`);
      }
      stat.non_riuscite++;
      const m = err instanceof Error ? err.message : String(err);
      console.error(`   ⚠️  analisi ${r.id} (asta ${r.id_annuncio}): ${m}`);
      await ctx.repo
        .salvaBozzaAnalisi(r.id, { errore: m.slice(0, 500), tentativi: r.tentativi + 1, creata_il: new Date().toISOString() })
        .catch(() => {});
    }
  }
  console.log(
    `   scritte ${stat.scritte}, riusate ${stat.riusate}, non riuscite ${stat.non_riuscite} — token ingresso ${stat.tokenIngresso}, uscita ${stat.tokenUscita}`,
  );
  return stat;
}

async function unaBozza(
  ctx: Pick<Contesto, "repo" | "archivio">,
  id: number,
  scrivi: Scrivi,
  conta: Conta | undefined,
  stat: StatAnalisi,
): Promise<BozzaSalvata | { errore: string }> {
  const righe = await ctx.repo.perizieAsta(id);
  if (!righe.length) return { errore: "Nessuna perizia tra i documenti archiviati di questa asta." };

  const file: FilePerizia[] = [];
  for (const r of righe) {
    const contenuto = await ctx.archivio.leggi(r.drive_file_id);
    const t = await testoPdf(contenuto).catch(() => null);
    const pagine = t?.pagine.length || (await contaPagine(contenuto).catch(() => 0));
    if (!pagine) continue; // file non leggibile come PDF
    file.push({ nome: r.nome_file, contenuto, testo: t, pagine, comeTesto: !!t && bastaIlTesto(t) });
  }
  if (!file.length) return { errore: "I file della perizia non si aprono come PDF." };

  const a = await ctx.repo.annuncioPerPerizia(id);
  const annuncio: DatiAnnuncio = {
    id,
    lotto: a?.numero_lotto ?? null,
    prezzoBase: a?.prezzo_base != null ? Number(a.prezzo_base) : null,
    comune: a?.comune ?? null,
    indirizzo: a?.indirizzo ?? null,
    descrizione: a?.descrizione ?? null,
  };

  // tutte le pagine, salvo PDF troppo pesanti o troppi token: allora si accorcia, e la bozza lo dice
  const peso = (pp: Perizia[]) => pp.reduce((s, p) => s + (p.tipo === "pdf" ? p.pdf.length : 0), 0);
  let quota = 1;
  let perizie = await prepara(file, annuncio.lotto, quota);
  for (let tentativo = 0; tentativo < 4 && peso(perizie) > MAX_BYTE_PDF; tentativo++) {
    quota = quota * (MAX_BYTE_PDF / peso(perizie)) * 0.8;
    perizie = await prepara(file, annuncio.lotto, quota);
  }
  if (peso(perizie) > MAX_BYTE_PDF) return { errore: `PDF troppo pesante anche accorciato (${Math.round(peso(perizie) / 1e6)} MB).` };
  if (conta) {
    for (let tentativo = 0; tentativo < 3; tentativo++) {
      const token = await conta(annuncio, perizie);
      if (token <= MAX_TOKEN_ANALISI) break;
      quota = quota * (MAX_TOKEN_ANALISI / token) * 0.9;
      perizie = await prepara(file, annuncio.lotto, quota);
    }
  }
  const accorciata = perizie.some((p) => p.nota);

  const r = await scrivi(annuncio, perizie);
  stat.tokenIngresso += r.tokenIngresso;
  stat.tokenUscita += r.tokenUscita;
  if (!r.bozza) return { errore: `La lettura non è arrivata in fondo (${r.stop ?? "motivo non indicato"}).` };
  if (!r.bozza.leggibile) return { errore: "Perizia quasi del tutto illeggibile." };
  if (!r.bozza.lotto_trovato) return { errore: "La perizia descrive più lotti e non si capisce quale corrisponde all'annuncio." };

  const { lotto_trovato: _l, leggibile: _g, ...parti } = r.bozza;
  return {
    ...parti,
    da_verificare: accorciata
      ? [...parti.da_verificare, "La perizia è stata letta solo in parte perché troppo lunga: controllare le pagine mancanti."]
      : parti.da_verificare,
    versione: VERSIONE_BOZZA,
    modello: MODELLO_ANALISI,
    creata_il: new Date().toISOString(),
    documenti: file.map((f) => `${f.nome} (${f.pagine} pagine)`),
    accorciata,
  };
}
