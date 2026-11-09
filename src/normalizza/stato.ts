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

function daTesto(t: string): StatoAsta | null {
  const s = t.toLowerCase();
  if (s.includes("revoc")) return "revocata";
  if (s.includes("sospe")) return "sospesa";
  if (s.includes("rinvi") || s.includes("differ")) return "rinviata";
  if (s.includes("desert") || s.includes("non aggiudic")) return "deserta";
  if (s.includes("aggiudic")) return "aggiudicata";
  return null;
}

/** Ricava lo stato dell'asta dalla scheda del PVP. `adesso` in formato ISO locale. */
export function statoAsta(d: Dettaglio, adesso: string = isoLocaleRoma()): StatoAsta {
  // 1. esito ufficiale
  if (d.codEsito === "ASDES") return "deserta";
  if (d.codEsito === "AGGIU") return "aggiudicata";
  const daEsito = daTesto(`${d.descEsito ?? ""} ${d.descTipoEsito ?? ""}`);
  if (daEsito) return daEsito;

  // 2. eventi significativi (ultimo per data)
  const eventi = [...(d.eventiSignificativiEstesi ?? [])].sort((a, b) =>
    (dataPvp(a.data) ?? "").localeCompare(dataPvp(b.data) ?? ""),
  );
  for (const ev of eventi.reverse()) {
    const s = daTesto(`${ev.tipologia ?? ""} ${ev.codTipologia ?? ""}`);
    if (s) return s;
  }

  // 3. data della vendita
  const quando = dataOraPvp(d.dataVendita, d.oraVendita);
  if (!quando) return "sconosciuto";
  return quando > adesso ? "in_corso" : "in_attesa_esito";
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
