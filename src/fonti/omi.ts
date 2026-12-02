/**
 * Zone OMI (Agenzia delle Entrate, Osservatorio del Mercato Immobiliare): perimetri e quotazioni di
 * un comune per un semestre, nel formato che RADAR cattura dai servizi pubblici dell'Agenzia
 * (servizio delle zone della mappa e consultazione delle quotazioni).
 *
 * Il file di RADAR: { provincia, comune, codice, semestre, zone: [{ zona, fascia, descrizione,
 * anelli: [[[lat, lon], …], …] }], quotazioni: [{ zona, destinazione, tipologia, stato, min, max,
 * superficie, affitto_min, affitto_max }] }. Gli anelli di una zona sono pezzi e buchi insieme: nel
 * database diventano un solo poligono GeoJSON [lon, lat] e un punto è dentro se cade in un numero
 * dispari di anelli (punto_in_area, migrazione 0010).
 */
import { z } from "zod";
import type { Query } from "../db/repo.js";

const numero = z.union([z.string(), z.number()]).nullish()
  .transform((v) => (v == null || v === "" ? null : Number(String(v).replace(",", "."))))
  .refine((v) => v == null || Number.isFinite(v), "numero non valido");

const FileOmi = z.object({
  provincia: z.string().regex(/^[A-Za-z]{2}$/),
  comune: z.string().min(1),
  codice: z.string().regex(/^[A-Za-z]\d{3}$/),
  semestre: z.string().regex(/^\d{4}[12]$/),
  zone: z.array(z.object({
    zona: z.string().min(1),
    fascia: z.string().nullish(),
    descrizione: z.string().nullish(),
    anelli: z.array(z.array(z.tuple([z.number(), z.number()]).rest(z.number()))).min(1),
  })),
  quotazioni: z.array(z.object({
    zona: z.string(),
    destinazione: z.string().min(1),
    tipologia: z.string().min(1),
    stato: z.string().nullish(),
    min: numero, max: numero,
    superficie: z.string().nullish(),
    affitto_min: numero, affitto_max: numero,
  })).default([]),
});

export interface ZonaOmi {
  chiave: string; cod_catastale: string; comune: string; sigla_provincia: string; semestre: string;
  zona: string; fascia: string | null; descrizione: string | null;
  geometria: { type: "Polygon"; coordinates: number[][][] };
  lat_min: number; lat_max: number; lon_min: number; lon_max: number;
  quotazioni: { destinazione: string; tipologia: string; stato: string; min: number | null; max: number | null;
    superficie: string | null; affitto_min: number | null; affitto_max: number | null }[];
}

/** "NORMALE" → "Normale" (la consultazione scrive lo stato in modi diversi). */
const comeNome = (s: string | null | undefined) => {
  const t = (s ?? "").trim().toLowerCase();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
};

/** Legge e controlla il file di un comune. Errore chiaro se il formato non torna. */
export function leggiOmi(dati: unknown): ZonaOmi[] {
  const f = FileOmi.parse(dati);
  const cod = f.codice.toUpperCase();
  return f.zone.map((zona) => {
    // RADAR scrive [lat, lon]; in Italia la latitudine è sempre maggiore della longitudine: se un
    // anello arriva rovesciato lo si raddrizza, come fa RADAR.
    const anelli = zona.anelli.filter((a) => a.length >= 3).map((a) => {
      const punti = a.map(([x, y]) => (x > y ? [y, x] : [x, y])); // → [lon, lat]
      const [p0, pn] = [punti[0], punti.at(-1)!];
      return p0[0] === pn[0] && p0[1] === pn[1] ? punti : [...punti, p0];
    });
    if (!anelli.length) throw new Error(`Zona OMI ${cod}:${zona.zona} senza perimetro.`);
    const tutti = anelli.flat();
    const lon = tutti.map((p) => p[0]), lat = tutti.map((p) => p[1]);
    const visti = new Set<string>();
    return {
      chiave: `${cod}:${zona.zona}`, cod_catastale: cod, comune: f.comune.trim(), sigla_provincia: f.provincia.toUpperCase(),
      semestre: f.semestre, zona: zona.zona, fascia: zona.fascia ?? null, descrizione: zona.descrizione ?? null,
      geometria: { type: "Polygon", coordinates: anelli },
      lat_min: Math.min(...lat), lat_max: Math.max(...lat), lon_min: Math.min(...lon), lon_max: Math.max(...lon),
      quotazioni: f.quotazioni.filter((q) => q.zona === zona.zona).map((q) => ({
        destinazione: q.destinazione.trim(), tipologia: q.tipologia.trim(), stato: comeNome(q.stato),
        min: q.min, max: q.max, superficie: q.superficie ?? null, affitto_min: q.affitto_min, affitto_max: q.affitto_max,
      })).filter((q) => {
        const k = `${q.destinazione}|${q.tipologia}|${q.stato}`;
        return !visti.has(k) && visti.add(k);
      }),
    };
  });
}

/**
 * Scrive le zone di un comune (sostituisce quelle dello stesso semestre) e ricalcola la zona delle
 * aste in corso. Restituisce quante zone e quotazioni ha scritto.
 */
export async function caricaOmi(q: Query, zone: ZonaOmi[]): Promise<{ zone: number; quotazioni: number }> {
  let quotazioni = 0;
  for (const z of zone) {
    const [{ id }] = await q<{ id: string }>(
      `insert into zone_omi (chiave, cod_catastale, comune, sigla_provincia, semestre, zona, fascia, descrizione, geometria,
                             lat_min, lat_max, lon_min, lon_max)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text::jsonb, $10, $11, $12, $13)
       on conflict (chiave, semestre) do update set comune = excluded.comune, fascia = excluded.fascia, descrizione = excluded.descrizione,
         geometria = excluded.geometria, lat_min = excluded.lat_min, lat_max = excluded.lat_max, lon_min = excluded.lon_min,
         lon_max = excluded.lon_max, caricata_il = now()
       returning id`,
      [z.chiave, z.cod_catastale, z.comune, z.sigla_provincia, z.semestre, z.zona, z.fascia, z.descrizione, JSON.stringify(z.geometria),
        z.lat_min, z.lat_max, z.lon_min, z.lon_max],
    );
    await q("delete from quotazioni_omi where zona_id = $1", [id]);
    for (const x of z.quotazioni) {
      await q(
        `insert into quotazioni_omi (zona_id, destinazione, tipologia, stato, min, max, superficie, affitto_min, affitto_max)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, x.destinazione, x.tipologia, x.stato, x.min, x.max, x.superficie, x.affitto_min, x.affitto_max],
      );
      quotazioni++;
    }
  }
  return { zone: zone.length, quotazioni };
}
