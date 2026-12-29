/**
 * Interruttore C: foto dai PDF di foto degli allegati PVP (Daniele, 29/12/2026). Nasce SPENTO con la migrazione 0036 e
 * lo accende solo Daniele, dopo la fase A.
 *
 * Il giro (estrazione-giro.ts, Mac mini, 04:30) parte solo se la coda della fase A è vuota. Prende le aste SENZA foto
 * online e senza foto PVP nel database che hanno un PDF di foto in fonti_foto «da estrarre»: prima le case con la
 * vendita entro il 28/2, poi le altre case, il resto, i terreni per ultimi. Per ogni asta estrae le foto (#134),
 * controlla di quale lotto sono (lotto-pdf.ts), toglie scarti e doppioni, ne sceglie al massimo 12 diverse
 * (scelta-pdf.ts) e le registra in `immagini` come foto PVP:
 *  - lotto certo → «da_controllare»: le corregge la fase A (05:15) con le stesse regole di tutte le foto;
 *  - lotto incerto → «da_guardare»: non vanno al controllo e non vanno online finché qualcuno non le guarda.
 * Nessuna foto va online da qui: online va solo la copia corretta e approvata, quando il controllo dell'asta è finito.
 */
import { ASTA_IN_VENDITA } from "../db/repo.js";
import { FOTO_DA_CONTROLLARE_PER_ASTA } from "../sito/foto.js";

export const CHIAVE_ESTRAZIONE = "estrazione_pdf_foto";
export const INTERRUTTORE_C_SQL = `select valore from pvp_config where chiave = '${CHIAVE_ESTRAZIONE}'`;

/** Foto da mandare al controllo per asta: le stesse 12 della correzione. */
export const FOTO_DA_PDF_PER_ASTA = FOTO_DA_CONTROLLARE_PER_ASTA;

/** Nome di un PDF di foto (stesso criterio di nomeDaFoto e genereFonteFoto della #134), in SQL. */
export const NOME_PDF_FOTO_SQL = `(l.nome_file ~* '\\.pdf' and l.nome_file ~* '(foto|fotograf|immagin|rilievo|sopralluog)'
      and coalesce(l.tipo, '') not in ('ORDIN', 'AVEND', 'PROVV', 'PERIZ', 'STIMA'))`;

const ASTA_DA_FARE = `${ASTA_IN_VENDITA} and a.dettaglio_completo and a.categoria not in ('beni_mobili', 'crediti_societa')
     and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     and not exists (select 1 from immagini i where i.id_annuncio = a.id_annuncio and i.fonte = 'pvp')
     and a.id_annuncio <> all($2::bigint[])`;

const ORDINE = `order by (a.categoria = 'residenziale' and (a.data_ora_vendita at time zone 'Europe/Rome')::date <= $3::date) desc,
            case a.categoria when 'residenziale' then 0 when 'terreni' then 2 else 1 end, a.data_ora_vendita, a.id_annuncio`;

/**
 * Le aste del giro: $1 quante, $2 aste con foto online (dall'indice del sito: restano fuori, le foto presenti nel sito
 * non si toccano), $3 la data che separa le case «prima» (28/2).
 */
export const ASTE_C_SQL = `
  select a.id_annuncio from aste a
   where ${ASTA_DA_FARE}
     and exists (select 1 from fonti_foto f where f.id_annuncio = a.id_annuncio and f.stato = 'da estrarre' and f.genere = 'pdf-foto')
   ${ORDINE}
   limit $1`;

/** I PDF di foto delle aste scelte, con quello che serve a capire il lotto. $1 le aste. */
export const FONTI_DI_ASTE_SQL = `
  select f.id_allegato, a.id_annuncio, l.nome_file, l.drive_file_id, a.numero_lotto, a.categoria,
         coalesce(a.sigla_provincia, 'XX') provincia, to_char(a.data_ora_vendita, 'YYYY-MM-DD') vendita,
         (select count(*) from aste b where b.tribunale = a.tribunale and b.procedura = a.procedura
             and b.anno_procedura is not distinct from a.anno_procedura
             and b.stato = 'in_corso' and b.stato_annuncio_pvp is distinct from 'C')::int lotti_procedura,
         (select count(distinct m.id_annuncio) from allegati m where m.sha256 = l.sha256)::int aste_stesso_file
    from fonti_foto f join allegati l on l.id_allegato = f.id_allegato join aste a on a.id_annuncio = f.id_annuncio
   where f.id_annuncio = any($1::bigint[]) and f.stato = 'da estrarre' and f.genere = 'pdf-foto' and l.drive_file_id is not null
   order by a.id_annuncio, f.id_allegato`;

/**
 * Per la prova (--prova --aste …): gli stessi PDF letti da `allegati`, senza bisogno di fonti_foto. $1 le aste.
 */
export const FONTI_PROVA_SQL = `
  select l.id_allegato, a.id_annuncio, l.nome_file, l.drive_file_id, a.numero_lotto, a.categoria,
         coalesce(a.sigla_provincia, 'XX') provincia, to_char(a.data_ora_vendita, 'YYYY-MM-DD') vendita,
         (select count(*) from aste b where b.tribunale = a.tribunale and b.procedura = a.procedura
             and b.anno_procedura is not distinct from a.anno_procedura
             and b.stato = 'in_corso' and b.stato_annuncio_pvp is distinct from 'C')::int lotti_procedura,
         (select count(distinct m.id_annuncio) from allegati m where m.sha256 = l.sha256)::int aste_stesso_file
    from allegati l join aste a on a.id_annuncio = l.id_annuncio
   where a.id_annuncio = any($1::bigint[]) and ${NOME_PDF_FOTO_SQL} and l.drive_file_id is not null
   order by a.id_annuncio, l.id_allegato`;

/**
 * Registrazione in fonti_foto dei PDF di foto già archiviati (fonti-foto-registra.ts): la tabella si riempie solo con
 * gli allegati scaricati dopo il 27/12 (#134). Senza --scrivi conta e basta. $1 aste con foto online.
 */
export const DA_REGISTRARE_SQL = `
  select l.id_allegato, a.id_annuncio from allegati l join aste a on a.id_annuncio = l.id_annuncio
   where ${ASTA_IN_VENDITA} and a.dettaglio_completo and a.categoria not in ('beni_mobili', 'crediti_societa')
     and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     and a.id_annuncio <> all($1::bigint[])
     and ${NOME_PDF_FOTO_SQL} and l.drive_file_id is not null
     and not exists (select 1 from fonti_foto f where f.id_allegato = l.id_allegato)`;

/** La coda della fase A è vuota? (foto da controllare di aste senza foto online). $1 aste con foto online. */
export const CODA_A_SQL = `
  select count(*)::int n from immagini i join aste a on a.id_annuncio = i.id_annuncio
   where i.stato = 'da_controllare' and i.fonte = 'pvp' and i.drive_file_id is not null
     and ${ASTA_IN_VENDITA} and a.dettaglio_completo and a.categoria not in ('beni_mobili', 'crediti_societa')
     and a.data_ora_vendita >= (now() at time zone 'Europe/Rome')
     and a.id_annuncio <> all($1::bigint[])`;

export interface FontePdf {
  id_allegato: string;
  id_annuncio: string;
  nome_file: string;
  drive_file_id: string;
  numero_lotto: string | null;
  categoria: string;
  provincia: string;
  vendita: string;
  lotti_procedura: number;
  aste_stesso_file: number;
}

/** Lo stato di una foto estratta in `immagini`: lotto certo → al controllo; lotto incerto → la guarda una persona. */
export function statoFotoEstratta(lottoCerto: boolean): "da_controllare" | "da_guardare" {
  return lottoCerto ? "da_controllare" : "da_guardare";
}

/** url_pvp di una foto estratta: da quale allegato, pagina e posizione viene (la colonna non può essere vuota). */
export function urlFotoEstratta(idAllegato: string | number, pagina: number, posizione: number): string {
  return `pdf:${idAllegato}#p${pagina}-${posizione}`;
}

/**
 * `ordine` in immagini di una foto estratta (k = 1…12, posto in galleria). Negativo, da -999: non incontra mai gli
 * ordini delle foto PVP (id_allegato) né quelli delle foto di altri siti, e nella galleria (order by ordine) le foto
 * estratte restano nell'ordine scelto, con l'esterno per primo.
 */
export function ordineFotoEstratta(k: number): number {
  if (!Number.isInteger(k) || k < 1 || k > 99) throw new Error(`posto in galleria non valido: ${k}`);
  return -1000 + k;
}
