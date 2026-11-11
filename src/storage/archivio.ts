/**
 * Dove finiscono i PDF. In produzione Google Drive; per prove locali una cartella su disco.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Drive, nomeFileDrive } from "./drive.js";

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  tif: "image/tiff",
  tiff: "image/tiff",
  p7m: "application/pkcs7-mime",
  zip: "application/zip",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
export function estensione(nome: string): string {
  return (nome.split("?")[0].match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "").toLowerCase();
}
export function tipoMime(nome: string): string {
  return MIME[estensione(nome)] ?? "application/octet-stream";
}
export function eImmagine(nome: string): boolean {
  return tipoMime(nome).startsWith("image/");
}

export interface Archivio {
  carica(opz: { idAllegato: number; idAnnuncio: number; provincia: string; tipo: string | null; nome: string; contenuto: Buffer }): Promise<{
    id: string;
    link: string;
  }>;
  verifica(): Promise<void>;
  /** Rilegge un file archiviato (per id restituito da `carica`). */
  leggi(id: string): Promise<Buffer>;
}

export class ArchivioDrive implements Archivio {
  private drive = new Drive();
  async verifica() {
    const q = await this.drive.quota();
    const liberi = q?.limit ? (Number(q.limit) - Number(q.usage)) / 1e9 : Infinity;
    console.log(`☁️  Google Drive: ${Number.isFinite(liberi) ? liberi.toFixed(0) + " GB liberi" : "spazio illimitato"}`);
    if (liberi < 2) throw new Error(`Google Drive quasi pieno (${liberi.toFixed(1)} GB liberi): raccolta fermata.`);
  }
  carica(o: Parameters<Archivio["carica"]>[0]) {
    return this.drive.caricaAllegato({ ...o, nome: nomeFileDrive(o.tipo, o.idAllegato, o.nome), mime: tipoMime(o.nome) });
  }
  leggi(id: string) {
    return this.drive.scarica(id);
  }
}

export class ArchivioLocale implements Archivio {
  constructor(private radice = ".cache/archivio") {}
  async verifica() {}
  async carica(o: Parameters<Archivio["carica"]>[0]) {
    const dir = join(this.radice, o.provincia, String(o.idAnnuncio));
    await mkdir(dir, { recursive: true });
    const percorso = join(dir, nomeFileDrive(o.tipo, o.idAllegato, o.nome));
    await writeFile(percorso, o.contenuto);
    return { id: `locale:${percorso}`, link: percorso };
  }
  leggi(id: string) {
    return readFile(id.replace(/^locale:/, ""));
  }
}
