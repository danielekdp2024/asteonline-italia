/**
 * Quartieri da un file GeoJSON (decisione del 2/12/2026): per Roma le zone urbanistiche degli open data
 * di Roma Capitale, per gli altri comuni i quartieri di OpenStreetMap (esportati per esempio con
 * Overpass e osmtogeojson). Le coordinate devono essere WGS84 (gradi): un file in coordinate metriche
 * va convertito prima (per esempio con QGIS o ogr2ogr -t_srs EPSG:4326).
 *
 * Ogni Feature Polygon o MultiPolygon diventa un quartiere del comune indicato; tutti gli anelli (pezzi e
 * buchi) finiscono in un solo poligono GeoJSON e un punto è dentro se cade in un numero dispari di anelli.
 */
import type { Query } from "../db/repo.js";
import { slug } from "../normalizza/geografia.js";

export interface Quartiere {
  chiave: string; cod_comune: number; nome: string; livello: string | null; fonte: string;
  geometria: { type: "Polygon"; coordinates: number[][][] };
  lat_min: number; lat_max: number; lon_min: number; lon_max: number;
}

/** Campi dove i file più comuni scrivono il nome (OSM: name; open data: nome, DEN_*, ...). */
const CAMPI_NOME = ["name", "nome", "NOME", "Nome", "DEN_Z_URB", "DEN_ZU", "DENOMINAZI", "denominazione", "quartiere", "QUARTIERE"];

export interface OpzioniQuartieri {
  codComune: number;
  fonte: string;
  campoNome?: string;
  livello?: string;
}

export function leggiQuartieri(dati: any, o: OpzioniQuartieri): Quartiere[] {
  if (!Number.isInteger(o.codComune) || o.codComune <= 0) throw new Error("Codice ISTAT del comune non valido.");
  if (!o.fonte?.trim()) throw new Error("Indica la fonte da citare (per esempio «© OpenStreetMap contributors (ODbL)»).");
  const elementi: any[] = dati?.type === "FeatureCollection" ? dati.features : dati?.type === "Feature" ? [dati] : null!;
  if (!Array.isArray(elementi)) throw new Error("Il file non è un GeoJSON con Feature.");
  const visti = new Map<string, Quartiere>();
  for (const f of elementi) {
    const g = f?.geometry;
    if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) continue; // punti e linee: non sono confini
    const p = f.properties ?? {};
    const campo = o.campoNome ?? CAMPI_NOME.find((c) => typeof p[c] === "string" && p[c].trim());
    const nome = campo ? String(p[campo] ?? "").trim() : "";
    if (!nome) throw new Error(`Un confine non ha il nome (campi provati: ${o.campoNome ?? CAMPI_NOME.join(", ")}). Indica il campo con --campo-nome.`);
    const poligoni: number[][][][] = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    const anelli = poligoni.flat().filter((a) => Array.isArray(a) && a.length >= 3).map((a) => {
      const punti = a.map((c: number[]) => [Number(c[0]), Number(c[1])]);
      for (const [lon, lat] of punti) {
        if (!(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) {
          throw new Error(`«${nome}»: coordinate non in gradi (${lon}, ${lat}). Converti il file in WGS84 (EPSG:4326).`);
        }
      }
      const [p0, pn] = [punti[0], punti.at(-1)!];
      return p0[0] === pn[0] && p0[1] === pn[1] ? punti : [...punti, p0];
    });
    if (!anelli.length) continue;
    const chiave = `${o.codComune}:${slug(nome)}`;
    const prima = visti.get(chiave);
    // stesso nome in più Feature (pezzi separati): un solo quartiere con tutti gli anelli
    const tutti = [...(prima?.geometria.coordinates ?? []), ...anelli];
    const lon = tutti.flat().map((c) => c[0]), lat = tutti.flat().map((c) => c[1]);
    visti.set(chiave, {
      chiave, cod_comune: o.codComune, nome, livello: o.livello ?? (p.admin_level ? `admin_level ${p.admin_level}` : p.place ?? null),
      fonte: o.fonte.trim(), geometria: { type: "Polygon", coordinates: tutti },
      lat_min: Math.min(...lat), lat_max: Math.max(...lat), lon_min: Math.min(...lon), lon_max: Math.max(...lon),
    });
  }
  if (!visti.size) throw new Error("Nel file non c'è nessun confine (Polygon o MultiPolygon).");
  return [...visti.values()];
}

/** Scrive i quartieri (aggiorna quelli con la stessa chiave) e ricalcola il quartiere delle aste. */
export async function caricaQuartieri(q: Query, quartieri: Quartiere[]): Promise<{ quartieri: number; aste: number }> {
  for (const x of quartieri) {
    await q(
      `insert into quartieri (chiave, cod_comune, nome, livello, fonte, geometria, lat_min, lat_max, lon_min, lon_max)
       values ($1, $2, $3, $4, $5, $6::text::jsonb, $7, $8, $9, $10)
       on conflict (chiave) do update set nome = excluded.nome, livello = excluded.livello, fonte = excluded.fonte,
         geometria = excluded.geometria, lat_min = excluded.lat_min, lat_max = excluded.lat_max,
         lon_min = excluded.lon_min, lon_max = excluded.lon_max, caricato_il = now()`,
      [x.chiave, x.cod_comune, x.nome, x.livello, x.fonte, JSON.stringify(x.geometria), x.lat_min, x.lat_max, x.lon_min, x.lon_max],
    );
  }
  const [{ n }] = await q<{ n: number }>("select assegna_quartieri() n");
  return { quartieri: quartieri.length, aste: Number(n) };
}
