import { describe, expect, it } from "vitest";
import {
  eImmagineVera, eUrlAg, inFasciaNotturna, leggiFotoAg, lottoAg, ordineFotoAg,
} from "../src/fonti/astegiudiziarie.js";
import { readFileSync } from "node:fs";

// struttura della galleria di una scheda di www.astegiudiziarie.it (17/12/2026), ridotta
const HTML = `
<meta property="og:image" content="https://www.astegiudiziarie.it/allegato/Foto-AN-EI-200-2025-1.jpg/2345317" />
<div class="swiper swiperFoto swiperScheda"><div class="swiper-wrapper position-relative">
 <div class="swiper-slide"><a data-fslightbox="galleryFoto" href="/Allegato/Foto-AN-EI-200-2025-1.jpg/2345317" title="Vista del Bene">
  <img src="/allegato/foto-an-ei-200-2025-1.jpg/2345317" alt="Fotografia del bene" /></a></div>
 <div class="swiper-slide"><a data-fslightbox="galleryFoto" href="/Allegato/Foto-AN-EI-200-2025-10.jpg/2345317" title="Vista del Bene">
  <img src="/allegato/foto-an-ei-200-2025-10.jpg/2345317" /></a></div>
 <div class="swiper-slide"><a data-fslightbox="galleryFoto" href="/Allegato/Foto-AN-EI-200-2025-2.jpg/2345317" title="Vista del Bene"></a></div>
 <div class="swiper-slide"><a data-fslightbox="galleryFoto" href="/Allegato/Foto-AN-EI-200-2025-2.jpg/2345317" title="doppione"></a></div>
</div></div>
<div class="swiper swiperFotoThumb"><img src="/allegato/foto-an-ei-200-2025-1.jpg/2345317" /></div>
<a data-fslightbox="galleryPlanimetrie" href="/Allegato/Planimetria-AN-EI-200-2025-1.jpg/2345317"></a>
<a data-fslightbox="galleryFoto" href="/Allegato/Foto-AN-EI-999-2025-1.jpg/9999999"></a>
<a href="/allegato/perizia-an-ei-200-2025.pdf/2345317">Perizia</a>
`;

describe("foto da Aste Giudiziarie", () => {
  it("prende solo le foto della galleria del lotto, in ordine e senza doppioni", () => {
    const f = leggiFotoAg(HTML, 2345317);
    expect(f.map((x) => x.n)).toEqual([1, 2, 10]);
    expect(f[0].url).toBe("https://www.astegiudiziarie.it/Allegato/Foto-AN-EI-200-2025-1.jpg/2345317");
    expect(f.some((x) => /planimetria|perizia|9999999/i.test(x.url))).toBe(false);
  });

  it("accetta solo schede di www.astegiudiziarie.it e ne legge il lotto", () => {
    const u = "https://www.astegiudiziarie.it/vendita-asta-appartamento-fabriano-an-italia-l2345317-p1321772";
    expect(eUrlAg(u)).toBe(true);
    expect(lottoAg(u)).toBe(2345317);
    expect(eUrlAg("https://www.rivistaastegiudiziarie.it/aste/pvp/4640430")).toBe(false);
    expect(eUrlAg("http://www.astegiudiziarie.it/x-l1-p2")).toBe(false);
    expect(lottoAg("https://www.astegiudiziarie.it/pagina-qualsiasi")).toBeNull();
  });

  it("numero d'ordine lontano da PVP e Fallco e dentro l'intero del database", () => {
    const o = ordineFotoAg(2345317, 10);
    expect(o).toBeGreaterThan(200_000_000);
    expect(ordineFotoAg(99_999_999, 150)).toBeLessThan(2 ** 31);
    expect(ordineFotoAg(2345317, 1)).not.toBe(ordineFotoAg(2345317, 2));
  });

  it("riconosce le immagini vere e scarta le pagine", () => {
    expect(eImmagineVera(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
    expect(eImmagineVera(Buffer.from("<!DOCTYPE html><html>"))).toBe(false);
  });

  it("non lavora tra le 01:00 e le 06:30 di Roma", () => {
    expect(inFasciaNotturna(new Date("2026-12-17T00:30:00Z"))).toBe(true); // 01:30
    expect(inFasciaNotturna(new Date("2026-12-17T05:29:00Z"))).toBe(true); // 06:29
    expect(inFasciaNotturna(new Date("2026-12-17T05:30:00Z"))).toBe(false); // 06:30
    expect(inFasciaNotturna(new Date("2026-12-17T09:00:00Z"))).toBe(false); // 10:00
    expect(inFasciaNotturna(new Date("2026-07-17T22:59:00Z"))).toBe(false); // ora legale: 00:59
    expect(inFasciaNotturna(new Date("2026-07-17T23:00:00Z"))).toBe(true); // ora legale: 01:00
  });

  it("il workflow non parte da solo di notte e non tocca il sito", () => {
    const y = readFileSync(".github/workflows/foto-ag.yml", "utf8");
    expect(y).not.toMatch(/schedule:/);
    expect(y).toMatch(/npm run foto:ag/);
    expect(y).not.toMatch(/FTP_/);
  });
});
