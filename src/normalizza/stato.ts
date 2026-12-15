import type { Dettaglio } from "../pvp/schemi.js";

export const STATI = [
  "in_corso",
  "rinviata",
  "sospesa",
  "revocata",
  "deserta",
  "aggiudicata",
  "in_attesa_esito",
  "sconosciuto",
] as const;
export type StatoAsta = (typeof STATI)[number];

/** "18/02/2027" + "14:00" → "2027-02-18T14:00:00" (ora italiana, senza fuso). */
export function dataOraPvp(data?: string | null, ora?: string | null): string | null {
  if (!data) return null;
  const m = data.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return data.match(/^\d{4}-\d{2}-\d{2}/) ? data : null;
  const hh = ora && /^\d{1,2}:\d{2}$/.test(ora) ? ora.padStart(5, "0") : "00:00";
  return `${m[3]}-${m[2]}-${m[1]}T${hh}:00`;
}

export function dataPvp(data?: string | null): string | null {
  return dataOraPvp(data)?.slice(0, 10) ?? null;
}

/**
 * Eventi del PVP che chiudono o fermano la vendita (codici visti nei dati veri, 14/12/2026):
 *   SOSPE  Sospensione
 *   VECAN  Eliminazione Inserzione (nota tipica: «PROCEDURA ESTINTA»)
 *   RSPPO  Rinvio Senza Possibilità di Presentazione Offerte
 * Eventi che NON dicono nulla sulla vendita:
 *   AVRET  Avviso Di Rettifica
 *   SORED  Sostituzione O Revoca Delegato (è revocato il delegato, non la vendita)
 */
const STATO_DA_CODICE: Record<string, Indicazione> = {
  SOSPE: "sospesa",
  VECAN: "revocata", // per il sito un'inserzione eliminata vale come vendita revocata: non si terrà
  RSPPO: "rinviata",
  AVRET: null,
  SORED: null,
  ASDES: "deserta",
  AGGIU: "aggiudicata",
};

/** Uno stato, `null` (il testo non dice nulla sulla vendita) oppure "aperta" (la vendita è tornata o resta aperta). */
type Indicazione = StatoAsta | "aperta" | null;

function daTesto(t: string): Indicazione {
  const s = t.toLowerCase();
  if (s.includes("delegat")) return null; // sostituzione o revoca del delegato
  if (/revoca\s+(della\s+)?sospensione/.test(s)) return "aperta";
  if (s.includes("rinvi") && s.includes("con possibilit")) return "aperta"; // nuove offerte ammesse alla nuova data
  if (s.includes("revoc")) return "revocata";
  if (/estint|estinz|eliminazione|cancellaz|annullat/.test(s)) return "revocata";
  if (s.includes("sospe")) return "sospesa";
  if (s.includes("rinvi") || s.includes("differ")) return "rinviata";
  if (s.includes("desert") || s.includes("non aggiudic")) return "deserta";
  if (s.includes("aggiudic")) return "aggiudicata";
  return null;
}

/** Prima il codice del PVP, se è tra quelli noti; altrimenti il testo. */
function indicazione(codice: string | null | undefined, testo: string): Indicazione {
  const c = (codice ?? "").trim().toUpperCase();
  if (Object.hasOwn(STATO_DA_CODICE, c)) return STATO_DA_CODICE[c]!;
  return daTesto(testo);
}

/**
 * Ricava lo stato dell'asta dalla scheda del PVP. `adesso` in formato ISO locale.
 *
 * Solo `in_corso` vuol dire «si può ancora partecipare»: il sito pubblica solo quelle (vedi ASTA_IN_VENDITA
 * in src/db/repo.ts). Un annuncio chiuso sul PVP (flgStatoAnnuncio «C») prima della data di vendita non è
 * mai `in_corso`, anche quando il motivo non è tra quelli riconosciuti.
 */
export function statoAsta(d: Dettaglio, adesso: string = isoLocaleRoma()): StatoAsta {
  // 1. esito ufficiale
  const daEsito = indicazione(d.codEsito, `${d.descEsito ?? ""} ${d.descTipoEsito ?? ""}`);
  if (daEsito && daEsito !== "aperta") return daEsito;

  // 2. eventi significativi, dal più recente: vale il primo che dice qualcosa sulla vendita
  const eventi = [...(d.eventiSignificativiEstesi ?? [])].sort((a, b) =>
    (dataPvp(a.data) ?? "").localeCompare(dataPvp(b.data) ?? ""),
  );
  for (const ev of eventi.reverse()) {
    const s = indicazione(ev.codTipologia, `${ev.tipologia ?? ""} ${ev.codTipologia ?? ""}`);
    if (s === "aperta") break;
    if (s) return s;
  }

  // 3. data della vendita
  const quando = dataOraPvp(d.dataVendita, d.oraVendita);
  if (!quando) return "sconosciuto";
  if (quando <= adesso) return "in_attesa_esito";
  // 4. annuncio chiuso prima della vendita senza un motivo riconosciuto: la vendita non si tiene
  return annuncioChiuso(d.flgStatoAnnuncio) ? "revocata" : "in_corso";
}

/** Il PVP segna «C» gli annunci chiusi (sospesi, eliminati, conclusi) e «P» quelli pubblicati. */
export function annuncioChiuso(flg: string | null | undefined): boolean {
  return (flg ?? "").trim().toUpperCase() === "C";
}

/** Data/ora corrente a Roma come "YYYY-MM-DDTHH:mm:ss". */
export function isoLocaleRoma(d = new Date()): string {
  const p = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
  return p.replace(" ", "T");
}
