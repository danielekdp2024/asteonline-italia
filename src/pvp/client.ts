/**
 * Client HTTP "educato" verso il PVP.
 * - una richiesta alla volta (coda seriale)
 * - almeno MIN_INTERVALLO_MS tra due richieste + pausa casuale
 * - ritentativi con attesa crescente, anche quando la risposta arriva ma si interrompe mentre la si scarica
 * - una richiesta che dopo i ritenti continua a fallire lancia ErroreRichiestaFallita: chi la fa decide se saltarla
 * - dopo MAX_RICHIESTE_FALLITE_CONSECUTIVE richieste DIVERSE fallite di fila (nessun successo in mezzo)
 *   l'esecuzione si interrompe (ErroreFatale): il PVP è giù, non è un file rotto
 * - al primo contatto della raccolta (primoContatto) si insiste per PRIMO_CONTATTO_MINUTI prima di arrendersi
 * - quando la rete non risponde il motivo scritto nel registro è quello tecnico (motivoTecnico), non solo «fetch failed»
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
/**
 * Minuti per cui si insiste al primo contatto con il PVP (Daniele 20/12). Il 16/12 e il 19/12 il PVP non accettava la
 * connessione all'avvio: tre tentativi in 50 secondi e la raccolta del giorno era persa. PVP_PRIMO_CONTATTO_MINUTI=0
 * toglie l'insistenza.
 */
export const PRIMO_CONTATTO_MINUTI = Number(process.env.PVP_PRIMO_CONTATTO_MINUTI ?? 12);
const PRIMO_CONTATTO_PAUSA_MS = 60000;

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

/**
 * Motivo tecnico di una richiesta che non è arrivata al server. Node dice solo «fetch failed»: il perché (tempo di
 * connessione scaduto, nome non risolto, connessione chiusa…) sta in `cause`, con un codice (es. UND_ERR_CONNECT_TIMEOUT,
 * ENOTFOUND, ECONNRESET). Contiene al massimo nome e porta del server, mai intestazioni o corpo della richiesta.
 */
export function motivoTecnico(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const pezzi: string[] = [];
  const guarda = (c: unknown) => {
    if (!c || typeof c !== "object") return;
    const { code, message } = c as { code?: unknown; message?: unknown };
    if (typeof code === "string" && code) pezzi.push(code);
    if (typeof message === "string" && message && message !== code) pezzi.push(message);
  };
  const causa = (e as { cause?: unknown }).cause;
  guarda(causa);
  // più indirizzi provati (IPv4 e IPv6): Node li raccoglie in un AggregateError senza messaggio proprio
  const interni = (causa as { errors?: unknown } | undefined)?.errors;
  if (Array.isArray(interni)) for (const i of interni.slice(0, 3)) guarda(i);
  const dettaglio = [...new Set(pezzi)].join(": ").slice(0, 200);
  return dettaglio ? `${e.message} (${dettaglio})` : e.message;
}

/**
 * Primo contatto della raccolta con il PVP: se la richiesta esaurisce i tentativi perché il PVP non risponde, non ci si
 * arrende subito. Pausa di un minuto e si riprova, per `minuti` in tutto; poi l'errore sale come prima (e la raccolta
 * finisce in errore). Non si insiste sui rifiuti (HTTP 4xx diversi da 429): riprovare non li cambia.
 * Vale solo qui: più avanti nella raccolta un file rotto si salta e tre richieste fallite di fila fermano tutto, come prima.
 */
export async function primoContatto<T>(fn: () => Promise<T>, minuti = PRIMO_CONTATTO_MINUTI): Promise<T> {
  const fine = Date.now() + minuti * 60000;
  for (let giro = 1; ; giro++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ErroreRichiestaFallita) || /^HTTP 4(?!29)\d\d$/.test(e.motivo)) throw e;
      if (Date.now() + PRIMO_CONTATTO_PAUSA_MS >= fine) {
        if (giro === 1) throw e;
        const finale = new ErroreRichiestaFallita(e.url, e.motivo);
        finale.message =
          `Richiesta fallita al primo contatto con il PVP: ho insistito per ${minuti} minuti ` +
          `(${giro} giri da ${MAX_TENTATIVI} tentativi). Ultimo motivo: ${e.motivo} su ${e.url}`;
        throw finale;
      }
      // i giri sono sulla stessa richiesta: non contano come «richieste diverse fallite di fila»
      richiesteFalliteConsecutive = 0;
      const restano = Math.max(1, Math.round((fine - Date.now()) / 60000));
      console.warn(`  ⏳ primo contatto con il PVP non riuscito (${e.motivo}): riprovo tra ${PRIMO_CONTATTO_PAUSA_MS / 1000}s, insisto ancora per ${restano} min`);
      await dormi(PRIMO_CONTATTO_PAUSA_MS);
    }
  }
}

/**
 * `leggi` scarica il corpo della risposta (JSON, testo, file) DENTRO il tentativo. Il tempo massimo (TIMEOUT_MS) vale
 * anche per lo scaricamento: se scade lì, o la connessione cade a metà, o il JSON arriva troncato, è un tentativo fallito
 * come gli altri e si ritenta. Prima il corpo si leggeva fuori da qui: il 22/12 alle 08:07, con il PVP lento, un tempo
 * scaduto mentre scaricava una pagina dell'elenco («The operation was aborted due to timeout») ha chiuso la raccolta
 * del giorno senza nessun ritento.
 */
async function eseguiConRetry<T>(url: string, init: RequestInit, leggi: (res: Response) => Promise<T>): Promise<T> {
  for (let tentativo = 0; ; tentativo++) {
    await attendiTurno();
    statistiche.richieste++;
    let motivo: string;
    let scaricando = false;
    try {
      const res = await fetch(url, {
        ...init,
        headers: { "User-Agent": USER_AGENT, Accept: "application/json, */*", ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        scaricando = true;
        const dato = await leggi(res);
        richiesteFalliteConsecutive = 0;
        return dato;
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
      motivo = scaricando ? `risposta non scaricata per intero: ${motivoTecnico(e)}` : motivoTecnico(e);
    }
    statistiche.errori++;
    if (tentativo + 1 >= MAX_TENTATIVI) richiestaFallita(url, motivo);
    const attesa = ATTESE_RETRY_MS[tentativo];
    console.warn(`  ↻ ${motivo} — ritento tra ${attesa / 1000}s`);
    await dormi(attesa);
  }
}

/** Accoda la richiesta: ne parte sempre una sola alla volta. Il corpo si scarica dentro la coda e dentro i tentativi. */
function accoda<T>(url: string, init: RequestInit, leggi: (res: Response) => Promise<T>): Promise<T> {
  const p = coda.then(() => eseguiConRetry(url, init, leggi));
  coda = p.catch(() => undefined);
  return p;
}

/** Solo la risposta, senza scaricarne il corpo: chi lo legge da sé non ha il ritento sullo scaricamento. */
export function richiesta(url: string, init: RequestInit = {}): Promise<Response> {
  return accoda(url, init, async (res) => res);
}

export function getJson(url: string): Promise<unknown> {
  return accoda(url, {}, (res) => res.json() as Promise<unknown>);
}

export function postJson(url: string, body: unknown): Promise<unknown> {
  return accoda(
    url,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    (res) => res.json() as Promise<unknown>,
  );
}

export function getTesto(url: string): Promise<string> {
  return accoda(url, {}, (res) => res.text());
}

export function getBinario(url: string): Promise<Buffer> {
  return accoda(url, {}, async (res) => Buffer.from(await res.arrayBuffer()));
}
