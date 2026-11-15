import { describe, expect, it } from "vitest";
import { eUrlFallco, leggiSchedaFallco } from "../src/fonti/fallco.js";

// estratto ridotto di una scheda reale di fallcoaste.it (struttura del 15/11/2026)
const HTML = `
<div id="auction-carousel" class="auction-carousel owl-carousel owl-theme hidden-print">
 <figure class="item img-container center-block" data-src="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992962.jpg">
  <img class="img-responsive owl-lazy" data-src="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992963.jpg" src="" alt="FOTO_001.jpg"/>
 </figure>
 <figure class="item img-container center-block" data-src="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992964.jpg">
  <img class="img-responsive owl-lazy" data-src="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992965.jpg" src=""/>
 </figure>
</div>
<tr><td><div class="d-flex"><p class="mb-0 font-weight-bold pl-0 mr-2" style="white-space: nowrap;">Avviso di vendita:</p>
 <a target="_blank" rel="nofollow" class="static-long-content" title="AVVISO DI VENDITA.pdf" style="flex:1" href="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992960.pdf"> AVVISO DI VENDITA.pdf </a></div></td></tr>
<tr><td><div class="d-flex"><p class="mb-0 font-weight-bold pl-0 mr-2" style="white-space: nowrap;">Planimetria:</p>
 <a target="_blank" rel="nofollow" class="static-long-content" title="PLAN CATASTALE.pdf" style="flex:1" href="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992969.pdf"> PLAN CATASTALE.pdf </a></div></td></tr>
<tr><td><div class="d-flex"><p class="mb-0 font-weight-bold pl-0 mr-2" style="white-space: nowrap;">Perizia beni:</p>
 <a target="_blank" rel="nofollow" class="static-long-content" title="PERIZIA.pdf" style="flex:1" href="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992971.pdf"> PERIZIA.pdf </a></div></td></tr>
<!-- la sezione documenti è ripetuta per la versione mobile -->
<p class="mb-0 font-weight-bold pl-0 mr-2">Perizia beni:</p>
 <a target="_blank" title="PERIZIA.pdf" href="https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992971.pdf"> PERIZIA.pdf </a>
<!-- foto di altre aste nella colonna "simili": non vanno prese -->
<div class="single-photo"><figure class="content doc-img"><img src="https://d3h8bn4njg0vla.cloudfront.net/01/82/21/52/0182215289.jpg"></figure></div>
`;

describe("scheda Fallco Aste", () => {
  it("trova la perizia (una volta sola) e solo le foto della galleria dell'immobile", () => {
    const s = leggiSchedaFallco(HTML);
    expect(s.documenti.map((d) => d.etichetta)).toEqual(["Avviso di vendita", "Planimetria", "Perizia beni"]);
    expect(s.perizie).toEqual([
      { etichetta: "Perizia beni", nome: "PERIZIA.pdf", url: "https://d3h8bn4njg0vla.cloudfront.net/01/80/99/29/0180992971.pdf", id: 180992971 },
    ]);
    expect(s.foto.map((f) => f.id)).toEqual([180992962, 180992964]);
  });
  it("accetta solo indirizzi di fallcoaste.it", () => {
    expect(eUrlFallco("https://www.fallcoaste.it/vendita/x.html")).toBe(true);
    expect(eUrlFallco("https://www.astegiudiziarie.it/x")).toBe(false);
    expect(eUrlFallco("https://fallcoaste.it.esempio.com/x")).toBe(false);
    expect(eUrlFallco(null)).toBe(false);
  });
});

describe("id dei file esterni", () => {
  it("negativi, interi esatti e diversi per asta anche con lo stesso file", async () => {
    const { idEsterno } = await import("../src/fasi/fonti.js");
    expect(idEsterno(4612748, 180992971)).toBe(-1809929712748);
    expect(idEsterno(4606771, 999)).not.toBe(idEsterno(4606726, 999));
    expect(Number.isSafeInteger(idEsterno(9_999_999, 99_999_999_999))).toBe(true);
  });
});
