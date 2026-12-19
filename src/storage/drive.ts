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
   * Carica (o ritrova, con la stessa `chiave`) un file in <radice>/<parti…>/ (archivio interno dei portali, 19/12).
   */
  async caricaIn(parti: string[], nome: string, contenuto: Buffer, mime: string, chiave: string): Promise<{ id: string; link: string }> {
    const esistente = await this.api.files.list({
      q: `appProperties has { key='archivio_chiave' and value='${chiave.replace(/'/g, "")}' } and trashed=false`,
      fields: "files(id, webViewLink)",
      spaces: "drive",
    });
    const f = esistente.data.files?.[0];
    if (f?.id) return { id: f.id, link: f.webViewLink ?? "" };
    const padre = await this.percorso(...parti);
    const creato = await this.api.files.create({
      requestBody: { name: nome, parents: [padre], appProperties: { archivio_chiave: chiave } },
      media: { mimeType: mime, body: Readable.from(contenuto) },
      fields: "id, webViewLink",
    });
    return { id: creato.data.id!, link: creato.data.webViewLink ?? "" };
  }

  /** Id di <radice>/<parti…> se esiste, senza crearla. */
  async trovaCartella(...parti: string[]): Promise<string | null> {
    let padre: string | null = null;
    for (const nome of [this.nomeRadice, ...parti]) {
      const q: string = [`mimeType='${CARTELLA}'`, `name='${nome.replace(/'/g, "\\'")}'`, "trashed=false", padre ? `'${padre}' in parents` : "'root' in parents"].join(" and ");
      const r = await this.api.files.list({ q, fields: "files(id)", spaces: "drive" });
      const id: string | null | undefined = r.data.files?.[0]?.id;
      if (!id) return null;
      padre = id;
    }
    return padre;
  }

  /** Sposta un file (già dell'app) in <radice>/<parti…>/, senza copiarlo né cancellarlo. */
  /** Sposta un file in <radice>/<parti…> (stesso id: chi lo legge per id continua a trovarlo). false se era già lì. */
  async spostaIn(fileId: string, parti: string[]): Promise<boolean> {
    const padre = await this.percorso(...parti);
    const f = await this.api.files.get({ fileId, fields: "parents" });
    const prima = f.data.parents ?? [];
    if (prima.length === 1 && prima[0] === padre) return false;
    await this.api.files.update({ fileId, addParents: padre, removeParents: prima.filter((x) => x !== padre).join(",") || undefined, fields: "id" });
    return true;
  }

  /** Permessi «chiunque abbia il link» del file (per l'archivio interno non ce ne devono essere). */
  async permessiPubblici(fileId: string): Promise<string[]> {
    const r = await this.api.permissions.list({ fileId, fields: "permissions(id,type,role)" });
    return (r.data.permissions ?? []).filter((x) => x.type === "anyone").map((x) => x.id!);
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
