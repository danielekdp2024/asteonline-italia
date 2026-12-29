/**
 * Caricamento degli allegati su Google Drive (account personale, OAuth).
 * Struttura: <cartella radice>/allegati/<provincia>/<id_annuncio>/<TIPO>-<id_allegato>-<nome>.pdf
 *
 * Scope "drive.file": l'app vede e tocca SOLO i file che crea lei, non il resto del tuo Drive.
 * Idempotenza: ogni file porta appProperties.id_allegato; prima di caricare si cerca se esiste già.
 */
import { google, type drive_v3 } from "googleapis";
import { Readable } from "node:stream";

export const SCOPE_DRIVE = ["https://www.googleapis.com/auth/drive.file"];
const CARTELLA = "application/vnd.google-apps.folder";

export function clientOAuth() {
  const id = process.env.GOOGLE_CLIENT_ID;
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Mancano GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (vedi README, sezione Google Drive).");
  return new google.auth.OAuth2(id, secret, "http://127.0.0.1:53682/oauth2callback");
}

export class Drive {
  private api: drive_v3.Drive;
  private cartelle = new Map<string, string>();

  constructor(private nomeRadice = process.env.DRIVE_CARTELLA ?? "AsteOnline Italia") {
    const token = process.env.GOOGLE_REFRESH_TOKEN;
    if (!token) throw new Error("Manca GOOGLE_REFRESH_TOKEN: esegui `npm run drive:auth` (vedi README).");
    const auth = clientOAuth();
    auth.setCredentials({ refresh_token: token });
    this.api = google.drive({ version: "v3", auth });
  }

  private async cartella(nome: string, padre: string | null): Promise<string> {
    const chiave = `${padre ?? "root"}/${nome}`;
    const inCache = this.cartelle.get(chiave);
    if (inCache) return inCache;
    const q = [
      `mimeType='${CARTELLA}'`,
      `name='${nome.replace(/'/g, "\\'")}'`,
      "trashed=false",
      padre ? `'${padre}' in parents` : "'root' in parents",
    ].join(" and ");
    const trovate = await this.api.files.list({ q, fields: "files(id)", spaces: "drive" });
    let id = trovate.data.files?.[0]?.id;
    if (!id) {
      const creata = await this.api.files.create({
        requestBody: { name: nome, mimeType: CARTELLA, parents: padre ? [padre] : undefined },
        fields: "id",
      });
      id = creata.data.id!;
    }
    this.cartelle.set(chiave, id);
    return id;
  }

  async percorso(...parti: string[]): Promise<string> {
    let padre: string | null = null;
    for (const p of [this.nomeRadice, ...parti]) padre = await this.cartella(p, padre);
    return padre!;
  }

  /** Carica (o ritrova) un allegato. Restituisce id e link del file su Drive. */
  async caricaAllegato(opz: {
    idAllegato: number;
    idAnnuncio: number;
    provincia: string;
    nome: string;
    contenuto: Buffer;
    mime?: string;
  }): Promise<{ id: string; link: string }> {
    const esistente = await this.api.files.list({
      q: `appProperties has { key='id_allegato' and value='${opz.idAllegato}' } and trashed=false`,
      fields: "files(id, webViewLink)",
      spaces: "drive",
    });
    const f = esistente.data.files?.[0];
    if (f?.id) return { id: f.id, link: f.webViewLink ?? "" };

    const padre = await this.percorso("allegati", opz.provincia, String(opz.idAnnuncio));
    const creato = await this.api.files.create({
      requestBody: {
        name: opz.nome,
        parents: [padre],
        appProperties: { id_allegato: String(opz.idAllegato), id_annuncio: String(opz.idAnnuncio) },
      },
      media: { mimeType: opz.mime ?? "application/pdf", body: Readable.from(opz.contenuto) },
      fields: "id, webViewLink",
    });
    return { id: creato.data.id!, link: creato.data.webViewLink ?? "" };
  }

  /**
   * Carica (o ritrova) la copia corretta di una foto: <radice>/foto corrette/<provincia>/<id_annuncio>/<nome>.jpg.
   * L'originale non si tocca. `chiave` è l'id della riga di immagini (più «#n» per i ritagli di una pagina):
   * se la stessa chiave è già su Drive si restituisce quel file (un giro ripetuto non crea doppioni).
   */
  async caricaFotoCorretta(opz: { chiave: string; idAnnuncio: number; provincia: string; nome: string; contenuto: Buffer }): Promise<{ id: string; link: string }> {
    const esistente = await this.api.files.list({
      q: `appProperties has { key='foto_corretta' and value='${opz.chiave.replace(/[^0-9#]/g, "")}' } and trashed=false`,
      fields: "files(id, webViewLink)",
      spaces: "drive",
    });
    const f = esistente.data.files?.[0];
    if (f?.id) return { id: f.id, link: f.webViewLink ?? "" };
    const padre = await this.percorso("foto corrette", opz.provincia, String(opz.idAnnuncio));
    const creato = await this.api.files.create({
      requestBody: { name: opz.nome, parents: [padre], appProperties: { foto_corretta: opz.chiave.replace(/[^0-9#]/g, ""), id_annuncio: String(opz.idAnnuncio) } },
      media: { mimeType: "image/jpeg", body: Readable.from(opz.contenuto) },
      fields: "id, webViewLink",
    });
    return { id: creato.data.id!, link: creato.data.webViewLink ?? "" };
  }

  /**
   * Carica (o ritrova) una foto estratta da un PDF di foto: <radice>/foto estratte/<provincia>/<id_annuncio>/<nome>.jpg
   * (interruttore C, 29/12/2026). `chiave` è «<id_allegato>p<pagina>-<posizione>»: un giro ripetuto non crea doppioni.
   * È l'«originale» della foto per la correzione, come le foto PVP: online va solo la sua copia corretta e approvata.
   */
  async caricaFotoEstratta(opz: { chiave: string; idAnnuncio: number; provincia: string; nome: string; contenuto: Buffer }): Promise<{ id: string; link: string }> {
    const chiave = opz.chiave.replace(/[^0-9p-]/g, "");
    const esistente = await this.api.files.list({
      q: `appProperties has { key='foto_estratta' and value='${chiave}' } and trashed=false`,
      fields: "files(id, webViewLink)",
      spaces: "drive",
    });
    const f = esistente.data.files?.[0];
    if (f?.id) return { id: f.id, link: f.webViewLink ?? "" };
    const padre = await this.percorso("foto estratte", opz.provincia, String(opz.idAnnuncio));
    const creato = await this.api.files.create({
      requestBody: { name: opz.nome, parents: [padre], appProperties: { foto_estratta: chiave, id_annuncio: String(opz.idAnnuncio) } },
      media: { mimeType: "image/jpeg", body: Readable.from(opz.contenuto) },
      fields: "id, webViewLink",
    });
    return { id: creato.data.id!, link: creato.data.webViewLink ?? "" };
  }

  /** Scarica il contenuto di un file creato dall'app. */
  async scarica(fileId: string): Promise<Buffer> {
    const r = await this.api.files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
    return Buffer.from(r.data as ArrayBuffer);
  }

  /** Sposta nel cestino un file creato dall'app (recuperabile per 30 giorni). */
  async cestina(fileId: string) {
    await this.api.files.update({ fileId, requestBody: { trashed: true } });
  }

  /** Spazio occupato/disponibile sull'account (per avvisare prima di riempirlo). */
  async quota() {
    const r = await this.api.about.get({ fields: "storageQuota" });
    return r.data.storageQuota;
  }
}

/** Nome file leggibile e sicuro: "PERIZ-12686661-perizia.pdf" */
export function nomeFileDrive(tipo: string | null, idAllegato: number, nomeOriginale: string): string {
  const pulito = nomeOriginale
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w.\- ]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${tipo ?? "ALTRO"}-${idAllegato}-${pulito || "allegato.pdf"}`;
}
