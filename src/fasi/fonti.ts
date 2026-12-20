/**
 * Fase 3 — perizie e foto mancanti dai siti di pubblicità indicati dal PVP.
 * Qui solo Fallco Aste (fallcoaste.it), dentro la raccolta notturna. Le foto di astegiudiziarie.it
 * hanno un lavoro a parte, di giorno (src/foto-ag.ts): decisione di Daniele del 17/12/2026, sentito il legale.
 * Stesse regole del PVP: una richiesta alla volta, con pausa, stop dopo 3 errori.
 */
import { createHash } from "node:crypto";
import { ErroreFatale, ErroreNonTrovato, getBinario, getTesto } from "../pvp/client.js";
import { eUrlFallco, leggiSchedaFallco } from "../fonti/fallco.js";
import { controllaTempo, TempoScaduto, type Contesto } from "./contesto.js";

const SITO = "fallco";
const FOTO_MAX = 8;
/** Pausa in più tra una scheda e l'altra, oltre a quella del client (2–3,5 s). */
const PAUSA_SCHEDA_MS = 1500;
const MB_MAX = 60;

/**
 * Id (negativo) di un file esterno, distinto per asta: Fallco può usare lo stesso file per più
 * lotti della stessa procedura. Resta un intero esatto in JavaScript (< 2^53).
 * Es. asta 4612748, file 180992971 → -1809929712748.
 */
export const idEsterno = (idAnnuncio: number, idFile: number) => -(idFile * 10_000 + (idAnnuncio % 10_000));

const dormi = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function perizieDaFonti(ctx: Contesto, opz: { limite: number }) {
  const aste = await ctx.repo.asteDaFonteEsterna(SITO, "fallcoaste", opz.limite);
  console.log(`\n🔎 Fallco Aste: ${aste.length} aste senza perizia o senza foto da controllare`);
  const conta = { trovate: 0, perizie: 0, foto: 0, niente: 0, errori: 0 };
  let erroriDiFila = 0;
  let i = 0;
  for (const a of aste) {
    i++;
    try {
      controllaTempo(ctx);
    } catch (e) {
      if (e instanceof TempoScaduto) break;
      throw e;
    }
    if (!eUrlFallco(a.url)) continue;
    let perizie = 0;
    let foto = 0;
    try {
      await dormi(PAUSA_SCHEDA_MS);
      const scheda = leggiSchedaFallco(await getTesto(a.url));
      if (a.manca_perizia) {
        for (const d of scheda.perizie) {
          const contenuto = await getBinario(d.url);
          if (contenuto.length > MB_MAX * 1e6 || contenuto.subarray(0, 4).toString() !== "%PDF") continue;
          const id = idEsterno(a.id, d.id);
          const f = await ctx.archivio.carica({ idAllegato: id, idAnnuncio: a.id, provincia: a.sigla_provincia ?? "ND", tipo: "PERIZ", nome: d.nome, contenuto });
          await ctx.repo.salvaAllegatoEsterno({
            id_allegato: id, id_annuncio: a.id, tipo: "PERIZ", nome_file: d.nome, url: d.url, fonte: SITO,
            drive_file_id: f.id, drive_link: f.link, sha256: createHash("sha256").update(contenuto).digest("hex"), dimensione: contenuto.length,
          });
          perizie++;
        }
      }
      if (a.mancano_foto) {
        for (const ft of scheda.foto.slice(0, FOTO_MAX)) {
          const contenuto = await getBinario(ft.url);
          const nome = ft.url.split("/").pop() ?? `${ft.id}.jpg`;
          const f = await ctx.archivio.carica({ idAllegato: idEsterno(a.id, ft.id), idAnnuncio: a.id, provincia: a.sigla_provincia ?? "ND", tipo: "FOTO", nome, contenuto });
          await ctx.repo.salvaImmagineEsterna(a.id, ft.id, ft.url, f.id, f.link, SITO);
          foto++;
        }
      }
      const esito = perizie || foto ? "trovata" : "niente";
      await ctx.repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO, url: a.url, esito, perizie, foto });
      if (esito === "trovata") conta.trovate++;
      else conta.niente++;
      conta.perizie += perizie;
      conta.foto += foto;
      ctx.conta.file += perizie + foto;
      erroriDiFila = 0;
    } catch (err) {
      if (err instanceof ErroreNonTrovato) {
        // scheda tolta da Fallco: niente da prendere, riprovo tra una settimana
        await ctx.repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO, url: a.url, esito: "niente", perizie, foto }).catch(() => {});
        conta.niente++;
        continue;
      }
      const m = err instanceof Error ? err.message : String(err);
      conta.errori++;
      console.warn(`   ⚠️  Fallco, asta ${a.id}: ${m}`);
      await ctx.repo.segnaFonteEsterna({ id_annuncio: a.id, sito: SITO, url: a.url, esito: "errore", perizie, foto }).catch(() => {});
      // il sito non risponde bene: mi fermo qui, la raccolta va avanti
      if (err instanceof ErroreFatale || ++erroriDiFila >= 3) {
        console.warn("   ⛔ 3 errori di fila su Fallco Aste: interrompo questa fase.");
        break;
      }
    }
    if (i % 25 === 0) console.log(`   ${i}/${aste.length} — perizie ${conta.perizie}, foto ${conta.foto}`);
  }
  console.log(`   Fallco: ${conta.trovate} aste con materiale (perizie ${conta.perizie}, foto ${conta.foto}), ${conta.niente} senza nulla, ${conta.errori} errori`);
}
