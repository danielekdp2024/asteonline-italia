/**
 * Validazione delle risposte del PVP. Se lo schema cambia, il programma si ferma
 * con un messaggio che indica quale campo manca, invece di salvare dati sbagliati.
 * `.passthrough()` tollera campi nuovi aggiunti dal PVP.
 */
import { z } from "zod";

const num = z.number().nullable().optional();
const str = z.string().nullable().optional();

export const Coordinate = z.object({ latitudine: z.number(), longitudine: z.number() }).nullable().optional();

export const IndirizzoPvp = z
  .object({
    via: str,
    numeroCivico: str,
    cap: str,
    citta: str,
    provincia: str,
    coordinate: Coordinate,
    codNazione: str,
    codRegione: z.union([z.string(), z.number()]).nullable().optional(),
    codProvincia: str,
    codComune: z.union([z.string(), z.number()]).nullable().optional(),
    descComune: str,
    descProvincia: str,
    descRegione: str,
  })
  .passthrough();

/** Elemento dell'elenco di /ricerca/vendite */
export const ElementoRicerca = z
  .object({
    id: z.number().int().positive(),
    tipoLotto: z.string(),
    categoriaLotto: str,
    categoriaBene: z.array(z.string()).nullable().optional(),
    indirizzo: IndirizzoPvp.nullable(),
    numeroLotto: str,
    procedura: str,
    prezzoBaseAsta: num,
    offertaMinima: num,
    rialzoMinimo: num,
    dataOraVendita: str,
    dataPubblicazione: z.string(),
    disponibilita: z.array(z.string()).nullable().optional(),
    descLotto: str,
    tribunale: str,
    codiceTribunale: str,
    esito: str,
  })
  .passthrough();
export type ElementoRicerca = z.infer<typeof ElementoRicerca>;

export const PaginaRicerca = z.object({
  body: z
    .object({
      content: z.array(z.unknown()),
      totalPages: z.number(),
      totalElements: z.number(),
      last: z.boolean(),
      number: z.number(),
    })
    .passthrough(),
});

const Allegato = z
  .object({
    idAllegato: z.number(),
    nomeFile: z.string(),
    linkAllegato: z.string(),
    dimensioneAllegato: num,
    codiceTipoAllegato: str,
  })
  .passthrough();

const Bene = z
  .object({
    idBene: z.number(),
    descrizione: str,
    codTipologiaBene: str,
    descTipologiaBene: str,
    disponibilita: str,
    disponibilitaDesc: str,
    datiCatastali: z
      .array(z.object({ textFoglio: str, textParticella: str, textSubalterno: str }).passthrough())
      .nullable()
      .optional(),
    allegati: z.array(Allegato).nullable().optional(),
  })
  .passthrough();

const Evento = z
  .object({ idEventiSignificativi: z.number(), data: str, tipologia: str, codTipologia: str, note: str })
  .passthrough();

/** Scheda di dettaglio /vendite/{id} (campo body) */
export const Dettaglio = z
  .object({
    idVendita: z.number(),
    codTipoVendita: str,
    descTipoVendita: str,
    dataVendita: str, // "18/02/2027"
    oraVendita: str, // "14:00"
    impoOffertaMinima: num,
    impoOffertaAumento: num,
    impoBaseAsta: num,
    codModVendita: str,
    descModVendita: str,
    dataTermPresOff: str,
    oraTermPresOff: str,
    dataDiPubblicazione: str,
    lotto: z
      .object({
        idLotto: z.number(),
        codLotto: str,
        descLotto: str,
        codTipoCategLotto: str,
        codTipoLotto: str,
        indirizzo: IndirizzoPvp.nullable().optional(),
      })
      .passthrough(),
    beni: z.array(Bene).nullable().optional(),
    procedura: z
      .object({
        idProcedura: z.number().nullable().optional(),
        numeRg: z.union([z.number(), z.string()]).nullable().optional(),
        numeAnnoRg: z.union([z.number(), z.string()]).nullable().optional(),
        descTipoRito: str,
        codUfficio: str,
        descUfficio: str,
      })
      .passthrough()
      .nullable()
      .optional(),
    allegati: z.array(Allegato).nullable().optional(),
    eventiSignificativiEstesi: z.array(Evento).nullable().optional(),
    flgStatoAnnuncio: str,
    codEsito: str,
    descTipoEsito: str,
    descEsito: str,
    dataConclusione: str,
  })
  .passthrough();
export type Dettaglio = z.infer<typeof Dettaglio>;

export const RispostaDettaglio = z.object({ body: z.unknown() }).passthrough();
export const RispostaStorico = z.object({ body: z.array(z.unknown()).nullable() }).passthrough();

/** Valida e, se fallisce, lancia un errore leggibile con i primi problemi. */
export function valida<T>(schema: z.ZodType<T>, dati: unknown, contesto: string): T {
  const r = schema.safeParse(dati);
  if (r.success) return r.data;
  const problemi = r.error.issues
    .slice(0, 5)
    .map((i) => `  - ${i.path.join(".") || "(radice)"}: ${i.message}`)
    .join("\n");
  throw new ErroreSchema(
    `Lo schema del PVP è cambiato (${contesto}). Campi non conformi:\n${problemi}\n` +
      "Raccolta fermata per non salvare dati incoerenti: aggiorna src/pvp/schemi.ts.",
  );
}

export class ErroreSchema extends Error {}
