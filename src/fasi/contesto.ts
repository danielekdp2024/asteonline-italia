import { TIPI_LOTTO, TUTTA_ITALIA, ZONE, type Zona } from "../../config/zone.js";
import type { Repo } from "../db/repo.js";
import type { Geografia } from "../normalizza/geografia.js";
import { slug } from "../normalizza/geografia.js";
import type { Endpoint } from "../pvp/discovery.js";
import type { Archivio } from "../storage/archivio.js";

export class TempoScaduto extends Error {}

export interface Contesto {
  ep: Endpoint;
  repo: Repo;
  geo: Geografia;
  archivio: Archivio;
  /** Timestamp (ms) oltre il quale non si iniziano nuove aste: l'esecuzione chiude in ordine. */
  scadenza: number;
  /** Limite di aste nuove da processare (per prove). */
  limiteNuove?: number;
  conta: { nuove: number; aggiornate: number; variazioni: number; file: number; rimosse: number };
}

export function controllaTempo(ctx: Contesto) {
  if (Date.now() > ctx.scadenza) throw new TempoScaduto("Tempo massimo dell'esecuzione raggiunto: riprendo alla prossima.");
}

/** Zone effettive: con TUTTA_ITALIA una sola "zona" senza filtro di regione. */
export function zoneAttive(): (Zona & { chiave: string })[] {
  if (TUTTA_ITALIA) return [{ regione: "", province: "*", chiave: "ITALIA" }];
  return ZONE.map((z) => ({ ...z, chiave: z.regione }));
}

/** La regione va sul sito? Senza regione nota (null) sì, salvo diversa stima dal tribunale. */
export function regioneSulSito(regione: string | null | undefined): boolean {
  if (TUTTA_ITALIA || !regione) return true;
  const s = slug(regione);
  return !ZONE.some((z) => slug(z.regione) === s && z.sulSito === false);
}

export function tipoAmmesso(tipoLotto: string | null | undefined): boolean {
  return TIPI_LOTTO.length === 0 || (!!tipoLotto && TIPI_LOTTO.includes(tipoLotto));
}

/** La provincia (nome PVP, es. "Roma") rientra nella zona? */
export function provinciaAmmessa(zona: Zona, provincia: string | null | undefined): boolean {
  if (zona.province === "*") return true;
  if (!provincia) return false;
  const s = slug(provincia);
  return zona.province.some((p) => slug(p) === s);
}

/** Vale per qualsiasi zona configurata? (usato dopo il dettaglio, quando la provincia è certa) */
export function provinciaInQualcheZona(provincia: string | null | undefined, regione: string | null | undefined): boolean {
  return zoneAttive().some(
    (z) => (TUTTA_ITALIA || !regione || slug(z.regione) === slug(regione)) && provinciaAmmessa(z, provincia),
  );
}

/** Province di una zona in forma confrontabile ("*" oppure slug ordinati). */
export function provinceZona(zona: Zona): string[] | "*" {
  return zona.province === "*" ? "*" : [...zona.province].map(slug).sort();
}

/** Firma delle zone configurate: se cambia, la memoria degli annunci "fuori zona" non vale più. */
export function firmaZone(): string {
  return JSON.stringify(zoneAttive().map((z) => [slug(z.regione), provinceZona(z)]));
}
