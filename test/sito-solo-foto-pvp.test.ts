/**
 * Foto pubbliche: SOLO PVP (Daniele, 19/12/2026); perizie e dati da qualunque portale (19/12 22:30). Le foto di astalegale, Aste Giudiziarie e Fallco stanno
 * nell'archivio interno; le perizie (e i loro dati) si usano da qualunque portale.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// solo il testo del sorgente: importare esporta.ts lancerebbe l'esportazione (main() all'avvio, vuole il database)

// dal 21/12 i dati pubblici di un'asta li costruisce pubblico.ts: le due parti si leggono insieme
const sorgente = readFileSync("src/sito/esporta.ts", "utf8") + readFileSync("src/sito/pubblico.ts", "utf8");

describe("sito: solo foto del PVP, perizie da tutti i portali", () => {
  it("la galleria legge solo immagini con fonte 'pvp'", () => {
    expect(sorgente).toMatch(/i\.drive_file_id is not null and i\.fonte = 'pvp'\) foto/);
  });
  it("le foto esterne già sul server non contano come online", () => {
    expect(sorgente).toMatch(/fotoOnline\.has\(id\) && !r\.foto_esterne/);
  });
  it("perizie e dati da QUALUNQUE portale (Daniele 19/12 22:30): nessun filtro sulla fonte delle perizie", () => {
    expect(sorgente).toMatch(/left join caratteristiche c on c\.id_annuncio = a\.id_annuncio and c\.esito = 'ok'\n\s+where/);
    expect(sorgente).not.toMatch(/SOLO_PVP/);
    expect(sorgente).toMatch(/perEst: r\.esito === "ok" && !!r\.perizia_esterna/);
  });
});
