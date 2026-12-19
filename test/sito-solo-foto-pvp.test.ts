/**
 * Foto e perizie pubbliche: SOLO PVP (Daniele, 19/12/2026). Le foto di astalegale, Aste Giudiziarie e Fallco stanno
 * nell'archivio interno; le analisi di una perizia presa solo da un sito di pubblicità non si mostrano.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// solo il testo del sorgente: importare esporta.ts lancerebbe l'esportazione (main() all'avvio, vuole il database)

const sorgente = readFileSync("src/sito/esporta.ts", "utf8");

describe("sito: solo foto e perizie del PVP", () => {
  it("la galleria legge solo immagini con fonte 'pvp'", () => {
    expect(sorgente).toMatch(/i\.drive_file_id is not null and i\.fonte = 'pvp'\) foto/);
  });
  it("le foto esterne già sul server non contano come online", () => {
    expect(sorgente).toMatch(/fotoOnline\.has\(id\) && !r\.foto_esterne/);
  });
  it("analisi della perizia solo da perizie PVP o da una identica (sha256) a una del PVP", () => {
    expect(sorgente).toContain(`export const SOLO_PVP = "coalesce(l.fonte, 'pvp') = 'pvp'";`);
    expect(sorgente).toMatch(/l\.sha256 is not null and p\.sha256 = l\.sha256/);
    expect(sorgente).toMatch(/perEst: false/);
  });
});
