/**
 * Copertina del libro per il sito (Daniele, 11/12/2026): dal JPG piatto 1000×1500 fa le versioni per il web,
 * WebP + JPG di riserva, larghe 800 px (schermi ad alta densità) e 400 px (telefono e card).
 *   npx tsx scripts/copertina-libro.ts ~/Downloads/cover_comprare_in_asta_web.jpg
 * Scrive in sito/assets/libro/; poi `npm run sito:versioni` aggiorna i ?v= nelle pagine.
 */
import sharp from "sharp";
import { join } from "node:path";

const sorgente = process.argv[2];
if (!sorgente) {
  console.error("Uso: npx tsx scripts/copertina-libro.ts <copertina.jpg>");
  process.exit(1);
}
const USCITA = "sito/assets/libro";
for (const w of [800, 400]) {
  const base = sharp(sorgente).resize({ width: w, height: Math.round(w * 1.5), fit: "cover" });
  await base.clone().webp({ quality: 82 }).toFile(join(USCITA, `copertina-${w}.webp`));
  await base.clone().jpeg({ quality: 84, mozjpeg: true, progressive: true }).toFile(join(USCITA, `copertina-${w}.jpg`));
}
console.log(`Copertina pronta in ${USCITA}: copertina-800/400 .webp e .jpg`);
