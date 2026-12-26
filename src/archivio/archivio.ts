/**
 * Archivio interno dei portali: dove vanno i file e come si salva una foto o una planimetria (19/12/2026).
 *
 * Drive: <ARCHIVIO INTERNO PORTALI – NON PUBBLICARE>/<portale>/<provincia>/<asta>/foto-3.jpg (o foto-3-piccola.jpg,
 * planimetria-1.pdf). È separata da «AsteOnline Italia» (archivio del PVP) e nessun giro del sito la legge.
 * Disco (--disco, per le prove): stessa struttura sotto una cartella locale.
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { ePiccolaAl, tipoFile, type TipoFile } from "../fonti/astalegale.js";
import { Drive } from "../storage/drive.js";
import type { ArchivioDb, Portale } from "./db.js";

export const CARTELLA_ARCHIVIO = process.env.ARCHIVIO_CARTELLA ?? "ARCHIVIO INTERNO PORTALI – NON PUBBLICARE";

const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };

export interface Destinazione {
  descrizione: string;
  verifica(): Promise<void>;
  salva(parti: string[], nome: string, contenuto: Buffer, mime: string, chiave: string): Promise<{ id: string; link: string }>;
  /** Toglie la cartella di un portale (Drive: nel cestino, recuperabile 30 giorni). Restituisce cosa ha fatto. */
  togliPortale(p: Portale): Promise<string>;
}

export class DestinazioneDrive implements Destinazione {
  private drive = new Drive(CARTELLA_ARCHIVIO);
  descrizione = `Google Drive, cartella «${CARTELLA_ARCHIVIO}»`;
  async verifica() {
    const q = await this.drive.quota();
    const liberi = q?.limit ? (Number(q.limit) - Number(q.usage)) / 1e9 : Infinity;
    if (liberi < 5) throw new Error(`Google Drive quasi pieno (${liberi.toFixed(1)} GB liberi): archivio fermo.`);
  }
  salva(parti: string[], nome: string, contenuto: Buffer, mime: string, chiave: string) {
    return this.drive.caricaIn(parti, nome, contenuto, mime, chiave);
  }
  async togliPortale(p: Portale) {
    const id = await this.drive.trovaCartella(p);
    if (!id) return `nessuna cartella «${p}» su Drive`;
    await this.drive.cestina(id);
    return `cartella «${CARTELLA_ARCHIVIO}/${p}» nel cestino di Drive (si elimina per sempre dopo 30 giorni)`;
  }
  /** Per l'importazione dei file già su Drive (giri fino al 17/12): li sposta nella cartella del portale. */
  sposta(fileId: string, parti: string[]) {
    return this.drive.spostaIn(fileId, parti);
  }
  permessiPubblici(fileId: string) {
    return this.drive.permessiPubblici(fileId);
  }
}

export class DestinazioneDisco implements Destinazione {
  constructor(private radice: string) {}
  get descrizione() {
    return `disco del Mac, ${this.radice}`;
  }
  async verifica() {}
  async salva(parti: string[], nome: string, contenuto: Buffer) {
    const dir = join(this.radice, ...parti);
    await mkdir(dir, { recursive: true });
    const percorso = join(dir, nome);
    await writeFile(percorso, contenuto);
    return { id: `disco:${percorso}`, link: percorso };
  }
  async togliPortale(p: Portale) {
    return `disco: la cartella ${join(this.radice, p)} si toglie a mano (prove)`;
  }
}

export type Salvato = { url: string; tipo: "foto" | "planimetria"; formato: TipoFile; file: string; kb: number; larghezza?: number; altezza?: number; piccola: boolean };

/**
 * Salva una foto (n = 1, 2, 3…) o una planimetria (n = 1, 2…) già letta. Restituisce null se il file non è
 * un'immagine (foto) o non è immagine/PDF (planimetria): chi chiama lo segna fra i saltati.
 */
export async function salvaNellArchivio(
  db: ArchivioDb,
  dest: Destinazione,
  o: { portale: Portale; idAnnuncio: number; provincia: string | null; url: string; tipo: "foto" | "planimetria"; n: number; contenuto: Buffer },
): Promise<Salvato | null> {
  const formato = tipoFile(o.contenuto);
  const immagine = formato === "jpg" || formato === "png" || formato === "webp";
  if (o.tipo === "foto" ? !immagine : !(immagine || formato === "pdf")) return null;
  const m: { width?: number; height?: number } = immagine ? await sharp(o.contenuto).metadata().catch(() => ({})) : {};
  // foto sotto gli 800 px: si salva col segno «piccola» (Daniele, 19/12)
  const piccola = o.tipo === "foto" && ePiccolaAl(m.width);
  const nome = o.tipo === "foto" ? `foto-${o.n}${piccola ? "-piccola" : ""}.${formato}` : `planimetria-${o.n}.${formato}`;
  const sha256 = createHash("sha256").update(o.contenuto).digest("hex");
  const chiave = `${o.portale}:${o.idAnnuncio}:${createHash("sha256").update(o.url).digest("hex").slice(0, 20)}`;
  const s = await dest.salva([o.portale, o.provincia || "ND", String(o.idAnnuncio)], nome, o.contenuto, MIME[formato], chiave);
  db.salvaFile({
    portale: o.portale, id_annuncio: o.idAnnuncio, url: o.url, tipo: o.tipo, formato, ordine: o.tipo === "foto" ? o.n : 100 + o.n, piccola,
    larghezza: m.width ?? null, altezza: m.height ?? null, byte: o.contenuto.length, sha256, drive_id: s.id, drive_link: s.link,
  });
  return { url: o.url, tipo: o.tipo, formato, file: s.link, kb: Math.round(o.contenuto.length / 1024), larghezza: m.width, altezza: m.height, piccola };
}

/** Indirizzi delle schede di ciascun portale, come li scrive il PVP in siti[].urlInserizione. */
export const RX_SCHEDA: Record<Portale, string> = {
  "astalegale.net": "^https://www\\.astalegale\\.net/",
  "astegiudiziarie.it": "^https://(www\\.)?astegiudiziarie\\.it/",
  "fallcoaste.it": "^https://([a-z0-9-]+\\.)*fallcoaste\\.it/",
};

/** Notifica sul Mac (il controllo del servizio manda anche la mail: legge i fermi «automatico:» dall'archivio). */
export async function notifica(testo: string) {
  if (process.platform !== "darwin") return;
  const { execFile } = await import("node:child_process");
  await new Promise((r) => execFile("osascript", ["-e", `display notification ${JSON.stringify(testo)} with title "Archivio portali"`], () => r(null)));
}
