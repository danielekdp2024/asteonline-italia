/**
 * Client HTTP "educato" verso il PVP.
 * - una richiesta alla volta (coda seriale)
 * - almeno MIN_INTERVALLO_MS tra due richieste + pausa casuale
 * - ritentativi con attesa crescente
 * - una richiesta che dopo i ritenti continua a fallire lancia ErroreRichiestaFallita: chi la fa decide se saltarla
 * - dopo MAX_RICHIESTE_FALLITE_CONSECUTIVE richieste DIVERSE fallite di fila (nessun successo in mezzo)
 *   l'esecuzione si interrompe (ErroreFatale): il PVP è giù, non è un file rotto
 */
export const USER_AGENT =
  process.env.PVP_USER_AGENT ??
  "AsteOnlineItalia-bot/1.0 (+https://www.asteonlineitalia.it)";

const MIN_INTERVALLO_MS = 2000;
const JITTER_MAX_MS = 1500;
const ATTESE_RETRY_MS = [5000, 15000, 45000];
const MAX_TENTATIVI = 3; // primo tentativo + 2 ritenti (attese 5 s e 15 s)
const MAX_RICHIESTE_FALLITE_CONSECUTIVE = 3;
const TIMEOUT_MS = 60000;

export class ErroreFatale extends Error {}
/** La richiesta ha esaurito i tentativi (es. un solo file che dà 500): non dice che il PVP è giù. */
export class ErroreRichiestaFallita extends Error {
  constructor(
    public url: string,
    public motivo: string,
  ) {
    super(`Richiesta fallita dopo ${MAX_TENTATIVI} tentativi: ${url} (${motivo})`);
  }
}
/** Risposta 404: probabile cambio dei codici degli endpoint. */
export class ErroreNonTrovato extends Error {
  constructor(public url: string) {
    super(`404 su ${url}`);
  }
}

const dormi = (ms: number) => new Promise((r) => setTimeout(r, ms));

let ultimaRichiesta = 0;
let coda: Promise<unknown> = Promise.resolve();
let richiesteFalliteConsecutive = 0;
export const statistiche = { richieste: 0, errori: 0 };

async function attendiTurno() {
  const attesa = ultimaRichiesta + MIN_INTERVALLO_MS + Math.random() * JITTER_MAX_MS - Date.now();
  if (attesa > 0) await dormi(attesa);
  ultimaRichiesta = Date.now();
}

/** Richiesta arrivata in fondo ai tentativi: se è la terza di fila su richieste diverse, il PVP è giù. */
function richiestaFallita(url: string, motivo: string): never {
  richiesteFalliteConsecutive++;
  if (richiesteFalliteConsecutive >= MAX_RICHIESTE_FALLITE_CONSECUTIVE) {
    throw new ErroreFatale(
      `${MAX_RICHIESTE_FALLITE_CONSECUTIVE} richieste diverse fallite di fila dal PVP, interrompo. Ultima: ${motivo} su ${url}`,
    );
  }
  throw new ErroreRichiestaFallita(url, motivo);
}

async function eseguiConRetry(url: string, init: RequestInit): Promise<Response> {
  for (let tentativo = 0; ; tentativo++) {
    await attendiTurno();
    statistiche.richieste++;
    let motivo: string;
    try {
      const res = await fetch(url, {
        ...init,
        headers: { "User-Agent": USER_AGENT, Accept: "application/json, */*", ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        richiesteFalliteConsecutive = 0;
        return res;
      }
      if (res.status === 404) {
        richiesteFalliteConsecutive = 0;
        throw new ErroreNonTrovato(url);
      }
      motivo = `HTTP ${res.status}`;
      // 4xx diversi da 429 non migliorano ritentando
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        statistiche.errori++;
        richiestaFallita(url, motivo);
      }
    } catch (e) {
      if (e instanceof ErroreNonTrovato || e instanceof ErroreFatale || e instanceof ErroreRichiestaFallita) throw e;
      motivo = e instanceof Error ? e.message : String(e);
    }
    statistiche.errori++;
    if (tentativo + 1 >= MAX_TENTATIVI) richiestaFallita(url, motivo);
    const attesa = ATTESE_RETRY_MS[tentativo];
    console.warn(`  ↻ ${motivo} — ritento tra ${attesa / 1000}s`);
    await dormi(attesa);
  }
}

/** Accoda la richiesta: ne parte sempre una sola alla volta. */
export function richiesta(url: string, init: RequestInit = {}): Promise<Response> {
  const p = coda.then(() => eseguiConRetry(url, init));
  coda = p.catch(() => undefined);
  return p;
}

export async function getJson(url: string): Promise<unknown> {
  return (await richiesta(url)).json();
}

export async function postJson(url: string, body: unknown): Promise<unknown> {
  const res = await richiesta(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

export async function getTesto(url: string): Promise<string> {
  return (await richiesta(url)).text();
}

export async function getBinario(url: string): Promise<Buffer> {
  return Buffer.from(await (await richiesta(url)).arrayBuffer());
}
