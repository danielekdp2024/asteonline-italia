/**
 * Client HTTP "educato" verso il PVP.
 * - una richiesta alla volta (coda seriale)
 * - almeno MIN_INTERVALLO_MS tra due richieste + pausa casuale
 * - ritentativi con attesa crescente
 * - dopo MAX_ERRORI_CONSECUTIVI errori interrompe l'esecuzione (ErroreFatale)
 */
export const USER_AGENT =
  process.env.PVP_USER_AGENT ??
  "AsteOnlineItalia-bot/1.0 (raccolta aste giudiziarie; contatto: daniele962@gmail.com)";

const MIN_INTERVALLO_MS = 2000;
const JITTER_MAX_MS = 1500;
const ATTESE_RETRY_MS = [5000, 15000, 45000];
const MAX_ERRORI_CONSECUTIVI = 3;
const TIMEOUT_MS = 60000;

export class ErroreFatale extends Error {}
/** Risposta 404: probabile cambio dei codici degli endpoint. */
export class ErroreNonTrovato extends Error {
  constructor(public url: string) {
    super(`404 su ${url}`);
  }
}

const dormi = (ms: number) => new Promise((r) => setTimeout(r, ms));

let ultimaRichiesta = 0;
let coda: Promise<unknown> = Promise.resolve();
let erroriConsecutivi = 0;
export const statistiche = { richieste: 0, errori: 0 };

async function attendiTurno() {
  const attesa = ultimaRichiesta + MIN_INTERVALLO_MS + Math.random() * JITTER_MAX_MS - Date.now();
  if (attesa > 0) await dormi(attesa);
  ultimaRichiesta = Date.now();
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
        erroriConsecutivi = 0;
        return res;
      }
      if (res.status === 404) {
        erroriConsecutivi = 0;
        throw new ErroreNonTrovato(url);
      }
      motivo = `HTTP ${res.status}`;
      // 4xx diversi da 429 non migliorano ritentando
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        registraErrore(url, motivo);
        throw new Error(`${motivo} su ${url}`);
      }
    } catch (e) {
      if (e instanceof ErroreNonTrovato || e instanceof ErroreFatale) throw e;
      if (e instanceof Error && e.message.startsWith("HTTP ")) throw e;
      motivo = e instanceof Error ? e.message : String(e);
    }
    registraErrore(url, motivo);
    if (tentativo >= ATTESE_RETRY_MS.length) throw new Error(`Richiesta fallita dopo ${tentativo + 1} tentativi: ${url} (${motivo})`);
    const attesa = ATTESE_RETRY_MS[tentativo];
    console.warn(`  ↻ ${motivo} — ritento tra ${attesa / 1000}s`);
    await dormi(attesa);
  }
}

function registraErrore(url: string, motivo: string) {
  statistiche.errori++;
  erroriConsecutivi++;
  if (erroriConsecutivi >= MAX_ERRORI_CONSECUTIVI) {
    throw new ErroreFatale(`${MAX_ERRORI_CONSECUTIVI} errori consecutivi dal PVP, interrompo. Ultimo: ${motivo} su ${url}`);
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
