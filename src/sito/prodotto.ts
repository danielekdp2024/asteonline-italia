/**
 * Il nome del prodotto a pagamento in un solo punto (Daniele, 29/12/2026): config/prodotto.json.
 *
 * Nei file di sito/ (pagine, JavaScript, PHP) il nome non è mai scritto: al suo posto ci sono i segni {{PRODOTTO}}
 * (singolare) e {{PRODOTTI}} (plurale). Si sostituiscono quando il sito viene preparato per il caricamento, sia per il
 * sito di prova (prova.ts) sia per quello vero (pubblica.ts). Dopo la sostituzione i ?v= delle pagine si ricalcolano sui
 * file pronti: se cambia solo il nome, cambia anche il link a app.js e il browser non tiene la copia vecchia.
 *
 * Un segno che non si conosce, o rimasto dopo la sostituzione, ferma tutto: una pagina con «{{…}}» non va mai online.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { versiona } from "./versioni.js";

export interface Prodotto { nome: string; plurale: string }

export const FILE_PRODOTTO = join(import.meta.dirname, "..", "..", "config", "prodotto.json");
const RX_SEGNO = /\{\{([A-Z_]+)\}\}/g;
/** I file in cui si cercano i segni: le nostre pagine e i nostri programmi, non il kit grafico né i file binari. */
export const CON_SEGNI = /\.(?:html?|js|php|css)$/i;
export const SENZA_SEGNI = /^assets\//;

export function leggiProdotto(file = FILE_PRODOTTO): Prodotto {
  const p = JSON.parse(readFileSync(file, "utf8")) as Partial<Prodotto>;
  const nome = (p.nome ?? "").trim(), plurale = (p.plurale ?? "").trim();
  if (!nome || !plurale) throw new Error(`${file}: mancano «nome» o «plurale» del prodotto.`);
  if (/[<>{}"&]/.test(nome + plurale)) throw new Error(`${file}: il nome del prodotto non può contenere < > { } " &.`);
  return { nome, plurale };
}

/** Il testo con il nome del prodotto al posto dei segni. Errore se c'è un segno che non si conosce. */
export function conProdotto(testo: string, p: Prodotto = leggiProdotto()): string {
  const valori: Record<string, string> = { PRODOTTO: p.nome, PRODOTTI: p.plurale };
  return testo.replace(RX_SEGNO, (tutto, nome: string) => {
    if (!(nome in valori)) throw new Error(`Segno sconosciuto ${tutto}: si conoscono solo {{PRODOTTO}} e {{PRODOTTI}}.`);
    return valori[nome];
  });
}

/** I segni {{…}} presenti in un testo (dopo la sostituzione devono essere zero). */
export const segni = (testo: string): string[] => [...testo.matchAll(/\{\{[^}]*\}\}/g)].map((m) => m[0]);

function elenco(cartella: string, base = cartella): string[] {
  return readdirSync(cartella).sort().flatMap((n) => {
    const p = join(cartella, n);
    return statSync(p).isDirectory() ? elenco(p, base) : [relative(base, p).split("\\").join("/")];
  });
}

/** Scrive in `uscita` il file `f` di `sito` con il nome del prodotto (gli altri file si copiano così come sono). */
export function copiaConProdotto(sito: string, uscita: string, f: string, p: Prodotto): void {
  mkdirSync(join(uscita, f, ".."), { recursive: true });
  if (CON_SEGNI.test(f) && !SENZA_SEGNI.test(f)) {
    const pronto = conProdotto(readFileSync(join(sito, f), "utf8"), p);
    if (segni(pronto).length) throw new Error(`${f}: restano segni non sostituiti (${segni(pronto).slice(0, 3).join(", ")}).`);
    writeFileSync(join(uscita, f), pronto);
  } else cpSync(join(sito, f), join(uscita, f));
}

/** Ricalcola i ?v= delle pagine di `uscita` sui file già pronti (quelli con il nome del prodotto). */
export function riversiona(uscita: string, pagine: string[]): void {
  for (const f of pagine) {
    if (!/\.html?$/i.test(f) || f.includes("/")) continue;
    const r = versiona(readFileSync(join(uscita, f), "utf8"), uscita);
    writeFileSync(join(uscita, f), r.html);
  }
}

/**
 * Una copia pronta per il caricamento delle voci `solo` di `sito` (file o cartelle; senza `solo`, tutto): stessi file,
 * con il nome del prodotto al posto dei segni e i ?v= ricalcolati. La usa il giro del sito vero (pubblica.ts) con il suo
 * elenco FILE_SITO, così i dati e le foto di sito/dati non vengono copiati; il sito di prova fa lo stesso dentro
 * preparaCartella.
 */
export function sitoPronto(sito: string, p: Prodotto = leggiProdotto(), solo?: string[], uscita = mkdtempSync(join(tmpdir(), "sito-pronto-"))): string {
  const file = solo
    ? solo.flatMap((v) => {
        const q = join(sito, v);
        if (!existsSync(q)) return [];
        return statSync(q).isDirectory() ? elenco(q).map((f) => `${v}/${f}`) : [v];
      })
    : elenco(sito);
  for (const f of file) copiaConProdotto(sito, uscita, f, p);
  riversiona(uscita, file);
  return uscita;
}
