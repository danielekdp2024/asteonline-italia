import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErroreFatale, ErroreRichiestaFallita, richiesta } from "../src/pvp/client.js";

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
