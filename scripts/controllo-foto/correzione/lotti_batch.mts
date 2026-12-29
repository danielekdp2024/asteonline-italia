/**
 * Lotti Batch che non vanno persi (Daniele, 29/12/2026 sera, punto 3).
 * Prima: se il lotto superava l'attesa massima o la lettura dello stato andava in errore, il lotto veniva annullato
 * o abbandonato, la spesa delle foto già controllate non veniva registrata e gli esiti si perdevano.
 * Ora:
 *  - l'id del lotto si salva nel registro (lotti_batch.json) appena il lotto è inviato, prima di aspettare;
 *  - oltre l'attesa massima o con la lettura in errore il lotto NON si annulla: resta nel registro e il programma si ferma
 *    (fermo.json), così le foto restano «da controllare»;
 *  - al giro dopo si riprende quel lotto: se è finito si leggono gli esiti, si registra la spesa (una volta sola) e gli esiti
 *    si tengono nel registro per impronta del file (sha256 + regole), così la stessa foto non si paga di nuovo;
 *  - se è ancora in corso si aspetta quello, senza inviare di nuovo le sue foto;
 *  - caso raro (Daniele, 29/12 notte): se il lotto non è più leggibile in modo definitivo (non esiste più, esiti scaduti),
 *    esce dal registro, l'avviso con l'id va in lotti_batch_persi.jsonl (letto dal resoconto) e le sue foto tornano in coda.
 *    Solo per errori definitivi: con gli errori di rete il lotto resta e si riprova al giro dopo.
 * Le funzioni ricevono il client e i percorsi da fuori: le prove (test/lotti-batch.test.ts) usano un client finto.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export type Richiesta = { custom_id: string; params: Record<string, unknown> };
export type Riga = Record<string, unknown> & { id: string };
/** Il minimo dell'SDK che serve qui (client.messages.batches). */
export type ClientLotti = {
  create(p: { requests: Richiesta[] }): Promise<{ id: string; processing_status: string }>;
  retrieve(id: string): Promise<{ id: string; processing_status: string; request_counts: { processing: number; succeeded: number; errored: number } }>;
  results(id: string): Promise<AsyncIterable<{ custom_id: string; result: any }>>;
};
export type Voce = { id: string; impronta: string };
export type LottoSospeso = { lotto: string; inviato: string; voci: Record<string, Voce> };
export type EsitoSalvato = { esito: unknown; stop: string; ingresso: number; uscita: number; dollari: number; lotto: string; quando: string };
export type Registro = { lotti: LottoSospeso[]; esiti: Record<string, EsitoSalvato> };

/** Impronta di una richiesta: byte del file + regole + modello. Stessa foto e stesse regole → stesso esito. */
export const impronta = (byte: Buffer, regole: string) => createHash("sha256").update(regole).update("\0").update(byte).digest("hex");

export function leggiRegistro(f: string): Registro {
  if (!existsSync(f)) return { lotti: [], esiti: {} };
  const r = JSON.parse(readFileSync(f, "utf8"));
  return { lotti: r.lotti ?? [], esiti: r.esiti ?? {} };
}
/** Scrittura in due passi (file temporaneo + rinomina): un'interruzione non lascia il registro a metà. */
export function scriviRegistro(f: string, r: Registro) {
  writeFileSync(f + ".tmp", JSON.stringify(r));
  renameSync(f + ".tmp", f);
}

export type Opzioni = {
  client: ClientLotti;
  registro: string;
  /** costo in dollari di una risposta (prezzi del lotto) */
  prezzo: (ingresso: number, uscita: number) => number;
  /** legge l'esito dal messaggio; null se non valido */
  leggiEsito: (m: any) => unknown;
  /** aggiunge la spesa (dollari, chiamate) e la salva subito */
  spendi: (dollari: number, chiamate: number) => void;
  attesaMaxMs: number;
  pausaMs?: number;
  /** letture dello stato fallite di fila prima di fermarsi */
  erroriLetturaMax?: number;
  ora?: () => number;
  dormi?: (ms: number) => Promise<void>;
  log?: (s: string) => void;
};

export type Risultato = {
  /** esiti per impronta, pronti per le foto di questa lista */
  esiti: Map<string, EsitoSalvato>;
  /** impronte delle richieste andate in errore (si possono rimandare una volta) */
  errori: Set<string>;
  /** motivo del fermo, vuoto se tutto è finito */
  fermo: string;
  /** lotti tolti dal registro perché non più leggibili in modo definitivo: le loro foto tornano in coda */
  persi: { lotto: string; motivo: string; foto: number }[];
};

/** Errore definitivo: il lotto non esiste più (404, 410) o non ha più gli esiti (results_url assente, esiti scaduti).
 * Gli altri (rete, 429, 5xx, tempo scaduto) sono passeggeri. */
export function erroreDefinitivo(err: any): boolean {
  if ([404, 410].includes(err?.status)) return true;
  return /results_url/.test(String(err?.message ?? ""));
}

/** File degli avvisi accanto al registro: una riga per lotto perso, con id, motivo e data. */
export const filePersi = (registro: string) => registro.replace(/\.json$/, "") + "_persi.jsonl";

/**
 * Chiude i lotti del registro che sono finiti: legge gli esiti, registra la spesa una volta sola, toglie il lotto.
 * Restituisce il motivo del fermo se un lotto non si riesce a leggere o non finisce entro l'attesa massima
 * (solo per i lotti in `aspetta`: quelli che contengono foto di questa lista).
 */
export async function chiudiLotti(o: Opzioni, aspetta: Set<string>, t0: number): Promise<Risultato> {
  const ora = o.ora ?? Date.now;
  const dormi = o.dormi ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const log = o.log ?? console.log;
  const errori = new Set<string>();
  const esiti = new Map<string, EsitoSalvato>();
  const persi: Risultato["persi"] = [];
  let fermo = "";
  const perdi = (sosp: LottoSospeso, err: unknown) => {
    const motivo = String((err as any)?.message ?? err).slice(0, 160);
    const reg = leggiRegistro(o.registro);
    reg.lotti = reg.lotti.filter((l) => l.lotto !== sosp.lotto);
    scriviRegistro(o.registro, reg);
    const foto = Object.keys(sosp.voci).length;
    appendFileSync(filePersi(o.registro), JSON.stringify({ lotto: sosp.lotto, motivo, foto, quando: new Date(ora()).toISOString() }) + "\n");
    persi.push({ lotto: sosp.lotto, motivo, foto });
    log(`AVVISO: lotto ${sosp.lotto} non più leggibile (${motivo}): tolto dal registro, le sue ${foto} foto tornano in coda`);
  };
  for (const sosp of [...leggiRegistro(o.registro).lotti]) {
    const serve = aspetta.has(sosp.lotto);
    let stato: Awaited<ReturnType<ClientLotti["retrieve"]>> | null = null;
    let falliti = 0;
    for (;;) {
      try {
        stato = await o.client.retrieve(sosp.lotto);
        falliti = 0;
      } catch (err) {
        if (erroreDefinitivo(err)) { perdi(sosp, err); stato = null; break; }
        falliti++;
        log(`  lettura del lotto ${sosp.lotto} non riuscita (${falliti}): ${String(err).slice(0, 100)}`);
        if (!serve || falliti >= (o.erroriLetturaMax ?? 5)) {
          if (serve) fermo ||= `lettura del lotto ${sosp.lotto} in errore: resta nel registro, lo riprendo al giro dopo`;
          stato = null;
          break;
        }
      }
      if (stato?.processing_status === "ended") break;
      if (!serve) { stato = null; break; } // lotto vecchio ancora in corso, senza foto di questa lista: lo si guarda al giro dopo
      if (ora() - t0 > o.attesaMaxMs) {
        fermo ||= `lotto ${sosp.lotto} non finito in ${Math.round(o.attesaMaxMs / 60_000)} minuti: non annullato, lo riprendo al giro dopo`;
        stato = null;
        break;
      }
      if (stato) {
        const c = stato.request_counts;
        log(`  ${Math.round((ora() - t0) / 1000)} s, lotto ${sosp.lotto}: in corso ${c.processing}, riuscite ${c.succeeded}, errori ${c.errored}`);
      }
      await dormi(o.pausaMs ?? 20_000);
    }
    if (!stato) continue;
    // lotto finito: prima si leggono tutti i risultati in memoria, poi si scrive (registro e spesa) in una volta
    const letti: [Voce, any][] = [];
    try {
      for await (const r of await o.client.results(sosp.lotto)) {
        const v = sosp.voci[r.custom_id];
        if (v) letti.push([v, r.result]);
      }
    } catch (err) {
      if (erroreDefinitivo(err)) { perdi(sosp, err); continue; }
      if (serve) fermo ||= `esiti del lotto ${sosp.lotto} non letti (${String(err).slice(0, 100)}): resta nel registro`;
      continue;
    }
    const reg = leggiRegistro(o.registro);
    let dollari = 0;
    let chiamate = 0;
    const quando = new Date(ora()).toISOString();
    for (const [v, res] of letti) {
      if (res?.type !== "succeeded") { errori.add(v.impronta); continue; } // errore, scaduta, annullata: non si paga
      const m = res.message;
      const d = o.prezzo(m.usage.input_tokens, m.usage.output_tokens);
      dollari += d;
      chiamate++;
      const esito = m.stop_reason === "end_turn" ? o.leggiEsito(m) : null;
      const s: EsitoSalvato = { esito, stop: esito ? m.stop_reason : "errore", ingresso: m.usage.input_tokens, uscita: m.usage.output_tokens, dollari: d, lotto: sosp.lotto, quando };
      if (esito) reg.esiti[v.impronta] = s; // solo gli esiti validi si riusano; un esito illeggibile si rifà
      esiti.set(v.impronta, s);
    }
    reg.lotti = reg.lotti.filter((l) => l.lotto !== sosp.lotto);
    // gli esiti salvati valgono 90 giorni: dopo la foto, se torna in coda, si ricontrolla
    const limite = ora() - 90 * 86_400_000;
    for (const [h, s] of Object.entries(reg.esiti)) if (Date.parse(s.quando) < limite) delete reg.esiti[h];
    // ordine: prima il lotto esce dal registro (insieme agli esiti), poi la spesa. Se il programma si interrompe tra i due
    // passi la spesa di quel lotto manca (si vede nella console Anthropic), ma non viene mai contata due volte.
    scriviRegistro(o.registro, reg);
    o.spendi(dollari, chiamate);
    log(`lotto ${sosp.lotto} chiuso: ${chiamate} risposte, ${dollari.toFixed(4)} $ registrati`);
  }
  return { esiti, errori, fermo, persi };
}

/** Invia un lotto e lo scrive subito nel registro, prima di aspettarlo. */
export async function inviaLotto(o: Opzioni, rich: (Richiesta & { voce: Voce })[]): Promise<string> {
  const lotto = await o.client.create({ requests: rich.map(({ voce: _v, ...q }) => q) });
  const reg = leggiRegistro(o.registro);
  reg.lotti.push({ lotto: lotto.id, inviato: new Date((o.ora ?? Date.now)()).toISOString(), voci: Object.fromEntries(rich.map((q) => [q.custom_id, q.voce])) });
  scriviRegistro(o.registro, reg);
  return lotto.id;
}

/** Lotti del registro che contengono almeno una di queste impronte. */
export function lottiCon(registro: string, impronte: Set<string>): Map<string, string> {
  const dove = new Map<string, string>(); // impronta → lotto
  for (const l of leggiRegistro(registro).lotti) for (const v of Object.values(l.voci)) if (impronte.has(v.impronta)) dove.set(v.impronta, l.lotto);
  return dove;
}

/** Esiti già pagati e salvati nel registro per queste impronte. */
export function esitiSalvati(registro: string, impronte: Iterable<string>): Map<string, EsitoSalvato> {
  const e = leggiRegistro(registro).esiti;
  return new Map([...impronte].filter((h) => e[h]).map((h) => [h, e[h]]));
}
