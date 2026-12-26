import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErroreFatale, ErroreRichiestaFallita, getBinario, getJson, getTesto, postJson, richiesta, statistiche } from "../src/pvp/client.js";

const risposta = (status: number) => new Response("x", { status });

let base = Date.now();

describe("client PVP: un file rotto non ferma la raccolta", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    base += 10_000_000; // il client ricorda l'ora dell'ultima richiesta: ogni test parte più avanti
    vi.setSystemTime(base);
    // il contatore del client è globale: un successo lo azzera prima di ogni test
    vi.stubGlobal("fetch", async () => risposta(200));
    const azzera = richiesta("https://x/azzera");
    await vi.advanceTimersByTimeAsync(10_000);
    await azzera;
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const esegui = async (url: string) => {
    const p = richiesta(url).then(
      (r) => r,
      (e) => e as Error,
    );
    await vi.advanceTimersByTimeAsync(120_000);
    return p;
  };

  it("un solo file con 500 dà ErroreRichiestaFallita (non fatale) e la richiesta dopo funziona", async () => {
    vi.stubGlobal("fetch", async (u: string) => risposta(u.includes("rotto") ? 500 : 200));
    const e = await esegui("https://x/rotto.pdf");
    expect(e).toBeInstanceOf(ErroreRichiestaFallita);
    expect(e).not.toBeInstanceOf(ErroreFatale);
    const ok = await esegui("https://x/buono.pdf");
    expect((ok as Response).ok).toBe(true);
  });

  it("tre richieste diverse fallite di fila sono ErroreFatale (PVP giù)", async () => {
    vi.stubGlobal("fetch", async () => risposta(500));
    expect(await esegui("https://x/a")).toBeInstanceOf(ErroreRichiestaFallita);
    expect(await esegui("https://x/b")).toBeInstanceOf(ErroreRichiestaFallita);
    expect(await esegui("https://x/c")).toBeInstanceOf(ErroreFatale);
  });

  it("un successo in mezzo azzera il conteggio", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async (u: string) => (u.includes("ok") ? risposta(200) : (n++, risposta(500))));
    expect(await esegui("https://x/a")).toBeInstanceOf(ErroreRichiestaFallita);
    expect(await esegui("https://x/b")).toBeInstanceOf(ErroreRichiestaFallita);
    await esegui("https://x/ok");
    expect(await esegui("https://x/c")).toBeInstanceOf(ErroreRichiestaFallita);
    expect(n).toBe(9);
  });
});

// 22/12/2026, raccolta delle 08:07: il PVP rispondeva ma lentamente; il tempo è scaduto mentre si scaricava una pagina
// dell'elenco e la raccolta del giorno si è chiusa senza ritenti, perché il corpo si leggeva fuori dal ciclo dei tentativi.
describe("client PVP: una risposta che si interrompe mentre la si scarica viene ritentata", () => {
  const tempoScaduto = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");
  /** Risposta 200 il cui corpo si interrompe: come quando il tempo scade (o la connessione cade) a metà scaricamento. */
  const interrotta = () =>
    new Response(
      new ReadableStream({
        pull(c) {
          c.error(tempoScaduto());
        },
      }),
      { status: 200 },
    );
  const intera = (corpo: string) => new Response(corpo, { status: 200 });
  let avvisi: string[] = [];

  beforeEach(async () => {
    vi.useFakeTimers();
    base += 10_000_000;
    vi.setSystemTime(base);
    vi.stubGlobal("fetch", async () => intera("x"));
    const azzera = richiesta("https://x/azzera");
    await vi.advanceTimersByTimeAsync(10_000);
    await azzera;
    avvisi = [];
    vi.spyOn(console, "warn").mockImplementation((m: unknown) => void avvisi.push(String(m)));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const esegui = async <T>(fn: () => Promise<T>) => {
    const p = fn().then(
      (r) => r,
      (e) => e as Error,
    );
    await vi.advanceTimersByTimeAsync(120_000);
    return p;
  };

  it("pagina dell'elenco (POST): il primo scaricamento si interrompe, il secondo riesce e la raccolta va avanti", async () => {
    let chiamate = 0;
    vi.stubGlobal("fetch", async () => (++chiamate === 1 ? interrotta() : intera('{"pagina":15}')));
    const prima = { ...statistiche };
    expect(await esegui(() => postJson("https://x/ricerca/vendite?page=14", { a: 1 }))).toEqual({ pagina: 15 });
    expect(chiamate).toBe(2);
    expect(statistiche.richieste - prima.richieste).toBe(2);
    expect(statistiche.errori - prima.errori).toBe(1);
    expect(avvisi.join("\n")).toMatch(/risposta non scaricata per intero: .*aborted due to timeout.*ritento tra 5s/);
  });

  it("vale per JSON, testo e file", async () => {
    for (const [fn, corpo, atteso] of [
      [() => getJson("https://x/a.json"), '{"ok":true}', { ok: true }],
      [() => getTesto("https://x/a.html"), "<p>ciao</p>", "<p>ciao</p>"],
      [() => getBinario("https://x/a.pdf"), "%PDF", Buffer.from("%PDF")],
    ] as const) {
      let chiamate = 0;
      vi.stubGlobal("fetch", async () => (++chiamate === 1 ? interrotta() : intera(corpo)));
      expect(await esegui(fn as () => Promise<unknown>)).toEqual(atteso);
      expect(chiamate).toBe(2);
    }
  });

  it("un JSON arrivato troncato si ritenta come una risposta interrotta", async () => {
    let chiamate = 0;
    vi.stubGlobal("fetch", async () => (++chiamate === 1 ? intera('{"pagina":') : intera('{"pagina":1}')));
    expect(await esegui(() => getJson("https://x/b.json"))).toEqual({ pagina: 1 });
    expect(chiamate).toBe(2);
  });

  it("se lo scaricamento si interrompe a ogni tentativo è una richiesta fallita (non l'errore grezzo), e un file così si può saltare", async () => {
    let chiamate = 0;
    vi.stubGlobal("fetch", async (u: string) => (u.includes("lento") ? (chiamate++, interrotta()) : intera("%PDF")));
    const e = await esegui(() => getBinario("https://x/lento.pdf"));
    expect(e).toBeInstanceOf(ErroreRichiestaFallita);
    expect(e).not.toBeInstanceOf(ErroreFatale);
    expect((e as ErroreRichiestaFallita).motivo).toMatch(/^risposta non scaricata per intero: /);
    expect(chiamate).toBe(3);
    expect(await esegui(() => getBinario("https://x/buono.pdf"))).toEqual(Buffer.from("%PDF"));
  });

  it("tre richieste diverse che non si scaricano mai fermano la raccolta come un PVP giù", async () => {
    vi.stubGlobal("fetch", async () => interrotta());
    expect(await esegui(() => getJson("https://x/a"))).toBeInstanceOf(ErroreRichiestaFallita);
    expect(await esegui(() => getJson("https://x/b"))).toBeInstanceOf(ErroreRichiestaFallita);
    expect(await esegui(() => getJson("https://x/c"))).toBeInstanceOf(ErroreFatale);
  });
});
