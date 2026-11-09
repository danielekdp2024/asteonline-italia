/**
 * Ricava a ogni esecuzione gli indirizzi dei microservizi del PVP.
 *
 * Catena (solo HTTP, niente browser):
 *  1. GET /pvp/it/lista_annunci.page  → nell'HTML i widget hanno config con l'URL di bo-ms
 *  2. GET {bo-ms}/fe-config/lista-annunci → JSON con host, bucketsHost e msUrl.{ricerca,vendite,backoffice}
 *
 * Il risultato viene messo in cache (vedi CacheConfig). Se una chiamata risponde 404
 * l'orchestratore chiama `invalida()` e la discovery si ripete da capo.
 */
import { z } from "zod";
import { ErroreNonTrovato, getJson, getTesto } from "./client.js";

export const PVP_HOME = "https://pvp.giustizia.it";
const PAGINA_SEME = `${PVP_HOME}/pvp/it/lista_annunci.page`;

export const EndpointPvp = z.object({
  host: z.string().url(),
  bucketsHost: z.string().url(),
  ricerca: z.string().url(),
  vendite: z.string().url(),
  backoffice: z.string().url(),
  trovatoIl: z.string(),
});
export type EndpointPvp = z.infer<typeof EndpointPvp>;

export interface CacheConfig {
  leggi(): Promise<EndpointPvp | null>;
  scrivi(e: EndpointPvp): Promise<void>;
}

const FeConfig = z.object({
  host: z.string().url(),
  bucketsHost: z.string().url(),
  msUrl: z.object({
    ricerca: z.string().min(3),
    vendite: z.string().min(3),
    backoffice: z.string().min(3),
  }),
});

/** Estrae dall'HTML il percorso di bo-ms (es. "/bo-5897bc47-986a1b71/bo-ms"). */
export function estraiBoMs(html: string): string {
  const decod = html.replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  const m = decod.match(/"bo-ms"\s*:\s*\{\s*"url"\s*:\s*"([^"]+)"/);
  if (m) return m[1];
  const m2 = decod.match(/\/bo-[0-9a-f]{6,}-[0-9a-f]{6,}\/bo-ms/);
  if (m2) return m2[0];
  throw new Error(
    "Discovery PVP: non trovo l'URL di bo-ms nella pagina pubblica. " +
      "Il frontend del PVP è cambiato: prova `npm run discovery -- --playwright` e aggiorna src/pvp/discovery.ts.",
  );
}

export async function scopriEndpoint(): Promise<EndpointPvp> {
  const html = await getTesto(PAGINA_SEME);
  const boMs = estraiBoMs(html);
  const raw = await getJson(`${PVP_HOME}${boMs.startsWith("/") ? "" : "/"}${boMs}/fe-config/lista-annunci`);
  const parsed = FeConfig.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      "Discovery PVP: fe-config non ha più la forma attesa (host, bucketsHost, msUrl.ricerca/vendite/backoffice).\n" +
        parsed.error.message,
    );
  }
  const { host, bucketsHost, msUrl } = parsed.data;
  const unisci = (p: string) => `${host.replace(/\/$/, "")}/${p.replace(/^\//, "")}`;
  return {
    host,
    bucketsHost,
    ricerca: unisci(msUrl.ricerca),
    vendite: unisci(msUrl.vendite),
    backoffice: unisci(msUrl.backoffice),
    trovatoIl: new Date().toISOString(),
  };
}

/** Cache su file locale (usata quando il DB non è configurato). */
export function cacheSuFile(percorso = ".cache/pvp-endpoint.json"): CacheConfig {
  return {
    async leggi() {
      const fs = await import("node:fs/promises");
      try {
        const r = EndpointPvp.safeParse(JSON.parse(await fs.readFile(percorso, "utf8")));
        return r.success ? r.data : null;
      } catch {
        return null;
      }
    },
    async scrivi(e) {
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      await fs.mkdir(path.dirname(percorso), { recursive: true });
      await fs.writeFile(percorso, JSON.stringify(e, null, 2));
    },
  };
}

/** Gestore degli endpoint: usa la cache, la verifica, e rifà la discovery quando serve. */
export class Endpoint {
  private corrente: EndpointPvp | null = null;
  constructor(private cache: CacheConfig) {}

  async ottieni(): Promise<EndpointPvp> {
    if (this.corrente) return this.corrente;
    this.corrente = (await this.cache.leggi()) ?? (await this.rifai());
    return this.corrente;
  }

  /**
   * Esegue `fn` con gli endpoint correnti. Se riceve un 404 rifà la discovery:
   * se i codici sono cambiati ritenta una volta, altrimenti il 404 è "vero"
   * (es. annuncio rimosso) e viene rilanciato al chiamante.
   */
  async usa<T>(fn: (e: EndpointPvp) => Promise<T>): Promise<T> {
    const e = await this.ottieni();
    try {
      return await fn(e);
    } catch (err) {
      if (!(err instanceof ErroreNonTrovato)) throw err;
      const nuovi = await this.rifai();
      if (nuovi.ricerca === e.ricerca && nuovi.vendite === e.vendite && nuovi.backoffice === e.backoffice) throw err;
      console.log("   ↺ codici degli endpoint cambiati, ritento");
      return fn(nuovi);
    }
  }

  /** Forza una nuova discovery (es. dopo un 404) e aggiorna la cache. */
  async rifai(): Promise<EndpointPvp> {
    console.log("🔎 Discovery degli endpoint PVP…");
    const e = await scopriEndpoint();
    await this.cache.scrivi(e);
    this.corrente = e;
    console.log(`   ricerca: ${e.ricerca}\n   vendite: ${e.vendite}`);
    return e;
  }
}
