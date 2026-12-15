/**
 * Indicizzazione, font locali e link della privacy (Daniele, 15/12/2026):
 * - la home esce dal «noindex, nofollow» della prova; robots.txt e sitemap.xml; immagine di anteprima che esiste davvero;
 * - niente Google Fonts: i font stanno in sito/assets/fonts, così l'informativa («non carica font … da servizi esterni») è vera;
 * - nel piè di pagina della home «Privacy» e «Cookie» sono link veri.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const SITO = "sito";
const leggi = (f: string) => readFileSync(join(SITO, f), "utf8");
const PAGINE = ["index.html", "libro.html", "il-prezzo-basso-non-basta.html"];
const DOMINIO = "https://www.asteonlineitalia.it/";

describe("font ospitati sul nostro server", () => {
  it.each(PAGINE)("%s non chiama Google Fonts né altri server esterni per stili e font", (p) => {
    const html = leggi(p);
    expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
    expect(html).toMatch(/<link rel="stylesheet" href="assets\/fonts\/fonts\.css\?v=[0-9a-f]{8}">/);
    // fogli di stile e script solo dal nostro dominio
    const esterni = [...html.matchAll(/<(?:link|script)\b[^>]*(?:href|src)="(https?:\/\/[^"]+)"/g)]
      .map((m) => m[1])
      .filter((u) => !u.startsWith(DOMINIO));
    expect(esterni).toEqual([]);
  });

  it("fonts.css dichiara Inter e Space Grotesk da file che esistono, con la licenza OFL accanto", () => {
    const css = readFileSync(join(SITO, "assets/fonts/fonts.css"), "utf8");
    const file = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
    expect(file).toEqual(["inter-latin.woff2", "space-grotesk-latin.woff2"]);
    for (const f of file) expect(readFileSync(join(SITO, "assets/fonts", f)).subarray(0, 4).toString("latin1")).toBe("wOF2");
    expect(css).toMatch(/font-family:"Inter";[^}]*font-weight:400 500/);
    expect(css).toMatch(/font-family:"Space Grotesk";[^}]*font-weight:400 500/);
    expect(existsSync(join(SITO, "assets/fonts/OFL-Inter.txt"))).toBe(true);
    expect(existsSync(join(SITO, "assets/fonts/OFL-SpaceGrotesk.txt"))).toBe(true);
  });

  it("i nomi dei font coincidono con quelli usati in styles.css", () => {
    const stili = leggi("styles.css");
    expect(stili).toContain('--f-display:"Space Grotesk"');
    expect(stili).toContain('--f-body:"Inter"');
  });

  it("l'informativa dice che il sito non carica font da servizi esterni", () => {
    expect(leggi("privacy.html")).toMatch(/non carica font, immagini o altri contenuti da servizi esterni/);
  });
});

describe("indicizzazione", () => {
  it("la home non ha più il noindex della prova e ha il canonical del dominio", () => {
    const html = leggi("index.html");
    expect(html).not.toMatch(/name="robots"/);
    expect(html).toContain(`<link rel="canonical" href="${DOMINIO}">`);
  });

  it.each(PAGINE)("%s ha un'immagine di anteprima con indirizzo completo, che esiste ed è 1200×630", async (p) => {
    const m = leggi(p).match(/<meta property="og:image" content="([^"]+)">/);
    expect(m?.[1]).toBe(`${DOMINIO}assets/share.jpg`);
    const info = await sharp(join(SITO, "assets/share.jpg")).metadata();
    expect([info.format, info.width, info.height]).toEqual(["jpeg", 1200, 630]);
  });

  it("robots.txt lascia indicizzare il sito e indica la sitemap", () => {
    const r = leggi("robots.txt");
    expect(r).toMatch(/^User-agent: \*$/m);
    expect(r).not.toMatch(/^Disallow: \/$/m);
    expect(r).toContain(`Sitemap: ${DOMINIO}sitemap.xml`);
  });

  it("la sitemap elenca solo pagine che esistono e che non hanno il noindex", () => {
    const urls = [...leggi("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(urls[0]).toBe(DOMINIO);
    for (const u of urls) {
      expect(u.startsWith(DOMINIO)).toBe(true);
      const f = u.slice(DOMINIO.length) || "index.html";
      expect(existsSync(join(SITO, f))).toBe(true);
      expect(leggi(f)).not.toMatch(/name="robots" content="noindex/);
    }
  });

  it("robots.txt e sitemap.xml partono con il giro del sito (FILE_SITO)", () => {
    const pubblica = readFileSync("src/sito/pubblica.ts", "utf8");
    const lista = pubblica.slice(pubblica.indexOf("const FILE_SITO"), pubblica.indexOf("];", pubblica.indexOf("const FILE_SITO")));
    expect(lista).toContain('"robots.txt"');
    expect(lista).toContain('"sitemap.xml"');
    expect(lista).toContain('"assets"'); // font e share.jpg stanno in assets/
  });
});

describe("piè di pagina della home", () => {
  it("«Privacy» e «Cookie» sono link veri all'informativa", () => {
    const html = leggi("index.html");
    expect(html).toContain('<li><a href="privacy.html">Privacy</a></li>');
    expect(html).toContain('<li><a href="privacy.html#cookie">Cookie</a></li>');
    expect(html).not.toMatch(/<li>(Privacy|Cookie)<\/li>/);
    expect(leggi("privacy.html")).toContain('<h2 id="cookie">Cookie e risorse esterne</h2>');
  });
});
