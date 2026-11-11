/**
 * Caratteristiche dell'immobile lette con regole dal testo libero della scheda PVP
 * (descrizione del lotto e dei beni). Gratis e immediato, ma copre solo le formule più comuni:
 * "n. 3 vani", "due camere", "mq 85", "superficie commerciale di circa 147 Mq", "piano primo".
 * Quello che non si trova qui va cercato nella perizia.
 */

export interface Caratteristiche {
  vani: number | null; // vani / locali (catastali o descritti)
  camere: number | null; // camere da letto / stanze
  bagni: number | null;
  mq: number | null; // superficie (commerciale se indicata)
  piano: string | null;
}

const NUMERI: Record<string, number> = {
  un: 1, uno: 1, una: 1, unico: 1, unica: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10,
};
const NUM = String.raw`(\d+(?:[.,]5)?|un|uno|una|due|tre|quattro|cinque|sei|sette|otto|nove|dieci)`;
const valore = (s: string) => NUMERI[s.toLowerCase()] ?? Number(s.replace(",", "."));

/** Somma le occorrenze "N <parola>" (es. "due camere" + "camera" → 3); null se non ce n'è nessuna. */
function conta(testo: string, parole: string, singolare: RegExp | null): number | null {
  let tot = 0;
  let trovato = false;
  const conNumero = new RegExp(String.raw`(?:n\.?\s*)?\b${NUM}\s+(?:${parole})\b`, "gi");
  let resto = testo;
  for (const m of testo.matchAll(conNumero)) {
    tot += valore(m[1]);
    trovato = true;
    resto = resto.replace(m[0], " ");
  }
  if (singolare) {
    const s = resto.match(singolare);
    if (s) {
      tot += s.length;
      trovato = true;
    }
  }
  return trovato ? tot : null;
}

const NUMERO_MQ = String.raw`(\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:[.,]\d+)?)`;
const MQ = String.raw`(?:mq\.?|m2|m²|metri\s+quadr[ia]ti|metri\s+quadri)`;
const numeroMq = (s: string) => {
  const n = /,\d+$/.test(s) || /\.\d{3}/.test(s) ? Number(s.replace(/\./g, "").replace(",", ".")) : Number(s.replace(",", "."));
  return n >= 10 && n <= 5000 ? Math.round(n) : null;
};

function superficie(testo: string): number | null {
  const prima = new RegExp(String.raw`${MQ}\s*(?:netti\s*|lordi\s*|commerciali\s*|di\s*|pari\s+a\s*|circa\s*)*${NUMERO_MQ}`, "gi");
  const dopo = new RegExp(String.raw`${NUMERO_MQ}\s*${MQ}`, "gi");
  const trovati: { pos: number; mq: number }[] = [];
  for (const re of [prima, dopo])
    for (const m of testo.matchAll(re)) {
      const mq = numeroMq(m[1]);
      if (mq) trovati.push({ pos: m.index ?? 0, mq });
    }
  if (!trovati.length) return null;
  // preferisco la superficie "commerciale" se il testo la nomina poco prima del numero
  const comm = trovati.find((t) => /commercial/i.test(testo.slice(Math.max(0, t.pos - 60), t.pos + 30)));
  return (comm ?? trovati.sort((a, b) => a.pos - b.pos)[0]).mq;
}

const PIANI = String.raw`(terra|terreno|rialzato|seminterrato|interrato|primo|secondo|terzo|quarto|quinto|sesto|settimo|ottavo|nono|decimo|attico|\d{1,2}(?:°|º)?|T|S1)`;
function piano(testo: string): string | null {
  const m = testo.match(new RegExp(String.raw`\bpiano\s+${PIANI}\b`, "i")) ?? testo.match(new RegExp(String.raw`\b${PIANI}\s+piano\b`, "i"));
  if (!m) return null;
  const p = m[1].toLowerCase().replace(/[°º]/, "");
  return p === "t" || p === "terreno" ? "terra" : p;
}

export function caratteristicheDaTesto(testo: string): Caratteristiche {
  const t = testo.replace(/\s+/g, " ");
  return {
    vani: conta(t, "vani|locali|ambienti", null),
    camere: conta(t, String.raw`camere(?:\s+da\s+letto)?|stanze(?:\s+da\s+letto)?|camerette`, /\bcamer(?:a|etta)\b(?!\s+di\s+commercio)/gi),
    bagni: conta(t, String.raw`bagni|servizi\s+igienici|wc`, /\b(?:bagno|servizio\s+igienico|w\.?c\.?)\b/gi),
    mq: superficie(t),
    piano: piano(t),
  };
}
