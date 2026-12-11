import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { daAggiornare, pagine, versiona, SITO } from "../src/sito/versioni";
import { readFileSync } from "node:fs";

describe("versioni nei link del sito (cache)", () => {
  it("ogni pagina ha i ?v= aggiornati al contenuto dei file (se fallisce: npm run sito:versioni)", () => {
    expect([...daAggiornare().keys()]).toEqual([]);
  });
  it("nessun link a file che non esistono e ogni css/js/svg/pdf locale ha ?v=", () => {
    for (const p of pagine()) {
      const html = readFileSync(join(SITO, p), "utf8");
      expect(versiona(html).mancanti, p).toEqual([]);
      const senza = html.match(/\b(?:href|src)="(?!https?:|\/\/|assets\/kit\/moments\/)[^"?#]+\.(?:css|js|svg|pdf)"/g) ?? [];
      expect(senza, p).toEqual([]);
    }
  });
  it("cambia il file, cambia la versione; i link esterni non si toccano", () => {
    const d = mkdtempSync(join(tmpdir(), "v-"));
    writeFileSync(join(d, "a.css"), "x");
    const h = '<link href="a.css"><a href="https://e.it/b.pdf">';
    const v1 = versiona(h, d).html;
    writeFileSync(join(d, "a.css"), "y");
    const v2 = versiona(v1, d).html;
    expect(v1).toMatch(/a\.css\?v=[0-9a-f]{8}"/);
    expect(v2).not.toEqual(v1);
    expect(v2).toContain('href="https://e.it/b.pdf"');
  });
  it("srcset: ogni immagine con la sua versione, i descrittori restano", () => {
    const d = mkdtempSync(join(tmpdir(), "v-"));
    writeFileSync(join(d, "a.webp"), "x");
    writeFileSync(join(d, "b.webp"), "y");
    const v = versiona('<source srcset="a.webp 400w, b.webp?v=0 800w"><img srcset="https://e.it/c.jpg 1x">', d);
    expect(v.html).toMatch(/srcset="a\.webp\?v=[0-9a-f]{8} 400w, b\.webp\?v=[0-9a-f]{8} 800w"/);
    expect(v.html).toContain('srcset="https://e.it/c.jpg 1x"');
    expect(versiona('<img srcset="manca.jpg 1x">', d).mancanti).toEqual(["manca.jpg"]);
  });
});
