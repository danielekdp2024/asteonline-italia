/**
 * Una scheda del Chrome dedicato del servizio (Mac mini, porta 9333) guidata con il protocollo DevTools, senza
 * librerie in più. Il Chrome ha già la sessione PRO di astalegale aperta da Daniele: qui non si inseriscono mai
 * credenziali e non si compila nessun modulo di accesso.
 */
export const CDP_URL = process.env.CHROME_CDP_URL ?? "http://127.0.0.1:9333";

type Messaggio = { id?: number; method?: string; params?: any; result?: any; error?: { message: string } };

export class SchedaChrome {
  private seq = 0;
  private attese = new Map<number, { ok: (v: any) => void; ko: (e: Error) => void }>();
  private ascolti: ((m: Messaggio) => void)[] = [];

  private constructor(private ws: WebSocket, private idScheda: string, private cdp: string) {
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data)) as Messaggio;
      if (m.id && this.attese.has(m.id)) {
        const a = this.attese.get(m.id)!;
        this.attese.delete(m.id);
        if (m.error) a.ko(new Error(m.error.message));
        else a.ok(m.result);
      } else if (m.method) for (const f of this.ascolti) f(m);
    });
  }

  /** Il Chrome dedicato risponde? */
  static async attivo(cdp = CDP_URL): Promise<boolean> {
    try {
      return (await fetch(`${cdp}/json/version`, { signal: AbortSignal.timeout(3000) })).ok;
    } catch {
      return false;
    }
  }

  static async apri(cdp = CDP_URL): Promise<SchedaChrome> {
    const r = await fetch(`${cdp}/json/new?about:blank`, { method: "PUT", signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Chrome: nuova scheda rifiutata (HTTP ${r.status})`);
    const t = (await r.json()) as { id: string; webSocketDebuggerUrl: string };
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise<void>((ok, ko) => {
      ws.addEventListener("open", () => ok(), { once: true });
      ws.addEventListener("error", () => ko(new Error("Chrome: collegamento alla scheda non riuscito")), { once: true });
    });
    const s = new SchedaChrome(ws, t.id, cdp);
    await s.invia("Page.enable");
    await s.invia("Network.enable");
    // mai scaricamenti nella cartella Download (18/12: aprire una foto grande la scaricava invece di mostrarla)
    await s.invia("Page.setDownloadBehavior", { behavior: "deny" });
    return s;
  }

  invia<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((ok, ko) => {
      this.attese.set(id, { ok, ko });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Apre l'indirizzo nella scheda e aspetta il caricamento. Ritorna stato HTTP e id della risposta principale. */
  async vai(url: string, timeoutMs = 60000, attesaMs = 3000): Promise<{ status: number | null; requestId: string | null; tipo: string }> {
    let status: number | null = null;
    let requestId: string | null = null;
    let tipo = "";
    let caricata!: () => void;
    const fine = new Promise<void>((ok) => (caricata = ok));
    const ascolto = (m: Messaggio) => {
      if (m.method === "Network.responseReceived" && m.params?.type === "Document") {
        status = m.params.response?.status ?? null;   // l'ultima vince: dopo i rimandi resta quella vera
        requestId = m.params.requestId ?? null;
        tipo = m.params.response?.mimeType ?? "";
      }
      if (m.method === "Page.loadEventFired") caricata();
    };
    this.ascolti.push(ascolto);
    try {
      const nav = await this.invia<{ errorText?: string }>("Page.navigate", { url });
      if (nav?.errorText) throw new Error(`Chrome: ${nav.errorText}`);
      await Promise.race([fine, new Promise((_, ko) => setTimeout(() => ko(new Error(`Chrome: pagina non caricata in ${timeoutMs / 1000} s`)), timeoutMs))]);
      await new Promise((r) => setTimeout(r, attesaMs));   // tempo per disegnare la galleria
      return { status, requestId, tipo };
    } finally {
      this.ascolti = this.ascolti.filter((f) => f !== ascolto);
    }
  }

  async valuta<T = any>(espressione: string): Promise<T> {
    const r = await this.invia<{ result: { value: T }; exceptionDetails?: { text: string } }>("Runtime.evaluate", {
      expression: espressione, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(`Chrome: ${r.exceptionDetails.text}`);
    return r.result.value;
  }

  /** Corpo della risposta già ricevuta (es. una foto aperta con vai()): nessuna richiesta in più. */
  async corpo(requestId: string): Promise<Buffer> {
    const r = await this.invia<{ body: string; base64Encoded: boolean }>("Network.getResponseBody", { requestId });
    return Buffer.from(r.body, r.base64Encoded ? "base64" : "utf8");
  }

  /**
   * Legge un file (foto, planimetria) DA DENTRO la scheda già aperta, con i cookie della sessione PRO, senza aprire
   * pagine e senza scaricamenti (19/12): Network.loadNetworkResource è il caricamento che DevTools usa per i file
   * collegati a una pagina. Una richiesta al sito, nessun ritentativo. Si ferma oltre `mbMax` MB.
   */
  async carica(url: string, mbMax = 15, timeoutMs = 60000): Promise<{ status: number | null; corpo: Buffer; tipo: string }> {
    const lavoro = (async () => {
      const albero = await this.invia<{ frameTree: { frame: { id: string } } }>("Page.getFrameTree");
      const r = await this.invia<{ resource: { success: boolean; httpStatusCode?: number; stream?: string; netErrorName?: string; headers?: Record<string, string> } }>(
        "Network.loadNetworkResource",
        { frameId: albero.frameTree.frame.id, url, options: { disableCache: false, includeCredentials: true } },
      );
      const res = r.resource;
      const tipo = Object.entries(res.headers ?? {}).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
      if (!res.stream) return { status: res.httpStatusCode ?? null, corpo: Buffer.alloc(0), tipo };
      const pezzi: Buffer[] = [];
      let tot = 0;
      try {
        for (;;) {
          const p = await this.invia<{ data: string; base64Encoded?: boolean; eof: boolean }>("IO.read", { handle: res.stream, size: 1 << 20 });
          const b = Buffer.from(p.data, p.base64Encoded ? "base64" : "utf8");
          tot += b.length;
          if (tot > mbMax * 1e6) throw new Error(`file oltre ${mbMax} MB`);
          pezzi.push(b);
          if (p.eof) break;
        }
      } finally {
        await this.invia("IO.close", { handle: res.stream }).catch(() => {});
      }
      return { status: res.httpStatusCode ?? null, corpo: Buffer.concat(pezzi), tipo };
    })();
    return Promise.race([lavoro, new Promise<never>((_, ko) => setTimeout(() => ko(new Error(`Chrome: file non letto in ${timeoutMs / 1000} s`)), timeoutMs))]);
  }

  async chiudi() {
    try {
      this.ws.close();
    } catch {}
    await fetch(`${this.cdp}/json/close/${this.idScheda}`, { method: "PUT", signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
}
