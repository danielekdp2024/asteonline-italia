/**
 * Foto e planimetrie dei portali, SOLO nelle versioni pulite (Daniele, 21/12/2026).
 *
 * Regole:
 * - foto pubbliche, in quest'ordine: PVP (mai modificate); se mancano, astalegale.net; se mancano anche quelle, Fallco.
 *   Una sola fonte per asta: non si mescolano foto di portali diversi.
 * - dei portali vanno online solo le versioni pulite (pulizia/archivio.py): niente filigrane, loghi o scritte del
 *   portale; le «scartata» restano fuori. Fallco: solo «pulita» (le sue foto senza watermark hanno spesso i marchi di
 *   altri siti: GiustiziaIVG, IVG Modena, i-asta… controllo a campione del 21/12); astalegale: «pulita» o «invariata»
 *   (le piccole col solo marchio della fotocamera, ok di Daniele). Ogni foto deve avere passato il controllo delle
 *   scritte (colonna «testo» = ok: niente marchi di siti, niente scritte con possibili nomi).
 * - Aste Giudiziarie: mai (solo archivio interno finché non conferma lo stesso accordo).
 * - planimetrie (solo astalegale): SOLO nella Scheda Analisi. Nel sito c'è solo il numero, per la voce
 *   «Planimetria: Disponibile nella Scheda Analisi»: nessun file né link nelle pagine o nei JSON pubblici.
 * - nessuna citazione della fonte nelle pagine.
 *
 * L'elenco delle versioni pulite caricate su Drive («ARCHIVIO PORTALI – VERSIONI PULITE», creata dal programma) lo
 * scrive `npm run pulite:carica` sul Mac mini; la raccolta su GitHub lo legge da Drive.
 */
import { createHash } from "node:crypto";

export const CARTELLA_PULITE = "ARCHIVIO PORTALI – VERSIONI PULITE";
export const CHIAVE_ELENCO = "elenco-pubblicabili";
/** Portali di cui si possono pubblicare le versioni pulite, in ordine di precedenza (dopo il PVP). */
export const PORTALI_PUBBLICABILI = ["astalegale.net", "fallcoaste.it"] as const;
const ESITI_PUBBLICABILI = new Set(["pulita", "invariata"]);

export interface RigaRegistro {
  portale: string;
  tipo: string; // foto | planimetria
  originale: string; // <portale>/<PROV>/<asta>/<file>
  sha256: string;
  esito: string; // pulita | invariata | scartata
  dettaglio: string;
  pulito: string; // percorso della versione pulita (vuoto se scartata)
  testo?: string; // «ok» = controllo delle scritte superato (solo foto)
}

export interface AstaPulita {
  foto: string[]; // id Drive delle versioni pulite, in ordine
  planimetrie: number; // quante planimetrie pulite (solo per la Scheda Analisi)
}

export interface ElencoPulite {
  versione: 1;
  generato: string;
  aste: Record<string, AstaPulita>;
}

/** Il file di una riga del registro si può pubblicare? (portale ammesso ed esito pulito) */
export function pubblicabile(r: RigaRegistro): boolean {
  if (!(PORTALI_PUBBLICABILI as readonly string[]).includes(r.portale) || !ESITI_PUBBLICABILI.has(r.esito) || !r.pulito) return false;
  if (r.portale === "fallcoaste.it" && r.esito !== "pulita") return false;
  return r.tipo !== "foto" || r.testo === "ok";
}

export function astaDi(originale: string): number {
  const parti = originale.split(/[\\/]/);
  return Number(parti[2]);
}

const naturale = (a: string, b: string) => a.localeCompare(b, "it", { numeric: true });

/**
 * Elenco delle aste con versioni pulite: per ogni asta le foto di UN solo portale (astalegale se ne ha almeno una
 * pubblicabile, altrimenti Fallco), in ordine di nome file, e il numero di planimetrie pulite.
 * `idDrive` dà l'id Drive di una versione pulita (dal percorso); un file non ancora caricato resta fuori.
 */
export function costruisciElenco(righe: RigaRegistro[], idDrive: (pulito: string) => string | undefined): ElencoPulite {
  const perAsta = new Map<number, Map<string, string[]>>();
  const planimetrie = new Map<number, number>();
  for (const r of [...righe].sort((a, b) => naturale(a.originale, b.originale))) {
    if (!pubblicabile(r)) continue;
    const asta = astaDi(r.originale);
    if (!Number.isInteger(asta) || asta <= 0) continue;
    const id = idDrive(r.pulito);
    if (!id) continue;
    if (r.tipo === "planimetria") {
      if (r.portale === "astalegale.net") planimetrie.set(asta, (planimetrie.get(asta) ?? 0) + 1);
      continue;
    }
    if (r.tipo !== "foto") continue;
    const m = perAsta.get(asta) ?? new Map<string, string[]>();
    m.set(r.portale, [...(m.get(r.portale) ?? []), id]);
    perAsta.set(asta, m);
  }
  const aste: Record<string, AstaPulita> = {};
  for (const asta of new Set([...perAsta.keys(), ...planimetrie.keys()])) {
    const m = perAsta.get(asta);
    const portale = PORTALI_PUBBLICABILI.find((p) => (m?.get(p)?.length ?? 0) > 0);
    aste[String(asta)] = { foto: portale ? m!.get(portale)! : [], planimetrie: planimetrie.get(asta) ?? 0 };
  }
  return { versione: 1, generato: new Date().toISOString(), aste };
}

/** Controllo dell'elenco letto da Drive: se non è valido non si usa (nessuna foto dei portali quella notte). */
export function leggiElenco(testo: string): ElencoPulite {
  const e = JSON.parse(testo);
  if (!e || e.versione !== 1 || typeof e.aste !== "object" || e.aste === null) throw new Error("elenco delle versioni pulite non valido");
  for (const [k, v] of Object.entries(e.aste as Record<string, AstaPulita>)) {
    if (!/^\d+$/.test(k) || !Array.isArray(v?.foto) || !v.foto.every((x) => typeof x === "string" && /^[\w-]+$/.test(x)) || !Number.isInteger(v.planimetrie))
      throw new Error(`elenco delle versioni pulite non valido (asta ${k})`);
  }
  return e as ElencoPulite;
}

/** Chiave della fonte delle foto online di un'asta (nel manifest): «pvp» o «p:<impronta dell'elenco>». */
export type FonteFoto = string;

export function firma(ids: string[]): FonteFoto {
  return "p:" + createHash("sha1").update(ids.join(",")).digest("hex").slice(0, 10);
}

/**
 * Le foto che l'asta deve avere online. `pulite` = elenco delle versioni pulite (null se spento o non leggibile).
 * PVP prima di tutto; senza PVP, le versioni pulite dei portali.
 */
export function fotoVolute(pvp: string[], pulite: AstaPulita | undefined | null): { foto: string[]; fonte: FonteFoto | null } {
  if (pvp.length) return { foto: pvp, fonte: "pvp" };
  if (pulite?.foto.length) return { foto: pulite.foto, fonte: firma(pulite.foto) };
  return { foto: [], fonte: null };
}

/**
 * Fonte delle foto che l'asta ha ORA sul server, secondo il manifest. Le aste caricate prima di questa modifica non
 * hanno voce: sono «pvp», oppure «esterne» se nel database hanno foto di altri siti (giri fino al 17/12: Fallco
 * col watermark, da sostituire con le pulite o da togliere).
 */
export function fonteOnline(fotoFonte: Record<string, string> | undefined, id: number, fotoEsterne: boolean): FonteFoto {
  return fotoFonte?.[id] ?? (fotoEsterne ? "esterne" : "pvp");
}
