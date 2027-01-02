/**
 * Tempi della raccolta (30/12/2026): ricontrolli in parti uguali e tempo riservato alle perizie.
 * Una prova per ogni regola di src/fasi/ricontrolli.ts, più il collegamento con database, giro e flusso notturno.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { Repo } from "../src/db/repo.js";
import { TempoScaduto } from "../src/fasi/contesto.js";
import {
  lavoraCoda, manutenzione, MINUTI_PERIZIE, pianoTempi, quotaPerNotte, scegliRicontrolli, TETTO_RICONTROLLI, type AstaFutura,
} from "../src/fasi/ricontrolli.js";
import { simula, type Dati } from "../scripts/simula-ricontrolli.js";
import { SUPABASE_FINTO } from "./supabase-finto.js";

/** Vendita tra `giorni` giorni dal 1° gennaio 2027, in forma ordinabile. */
const vendita = (giorni: number) => new Date(Date.UTC(2027, 0, 1 + giorni, 10)).toISOString().slice(0, 16).replace("T", " ");
const asta = (id: number, notti: number | null, giorniAllaVendita = id): AstaFutura => ({ id, notti, vendita: vendita(giorniAllaVendita) });
/** `n` aste con lo stesso numero di notti, id da `da` in su; la vendita si allontana con l'id. */
const gruppo = (da: number, n: number, notti: number | null) => Array.from({ length: n }, (_, i) => asta(da + i, notti));
/** Numeri a caso ma sempre uguali (le prove non devono cambiare esito da un giro all'altro). */
function casuale(seme: number) {
  let s = seme;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe("regola 1 — parti uguali: a ogni notte un settimo delle aste", () => {
  it("la quota è un settimo delle aste future, arrotondato in su", () => {
    expect(quotaPerNotte(16748, 7)).toBe(2393);
    expect(quotaPerNotte(7, 7)).toBe(1);
    expect(quotaPerNotte(8, 7)).toBe(2);
    expect(quotaPerNotte(0, 7)).toBe(0);
    expect(quotaPerNotte(10, 0)).toBe(10); // giorni sbagliati: mai una divisione per zero
  });

  it("se le scadute sono meno della quota, si anticipano le prossime a scadere fino alla quota", () => {
    // 70 aste: 3 scadute, le altre controllate da 1 a 6 notti fa → quota 10, quindi 7 anticipate
    const aste = [...gruppo(1, 3, 7), ...gruppo(100, 20, 6), ...gruppo(200, 20, 4), ...gruppo(300, 27, 1)];
    const t = scegliRicontrolli(aste, { giorni: 7 });
    expect(t.quota).toBe(10);
    expect(t.scadute).toBe(3);
    expect(t.anticipate).toBe(7);
    expect(t.ids).toHaveLength(10);
  });

  it("si anticipa il gruppo controllato da più notti; dentro il gruppo, prima la vendita più vicina", () => {
    // il gruppo di 6 notti fa ha 4 aste: passano tutte; le altre 3 vengono dal gruppo di 5 notti fa, le più vicine alla vendita
    const seiNotti = [asta(10, 6, 80), asta(11, 6, 20), asta(12, 6, 60), asta(13, 6, 40)];
    const cinqueNotti = [asta(20, 5, 9), asta(21, 5, 3), asta(22, 5, 7), asta(23, 5, 1), asta(24, 5, 5)];
    const recenti = gruppo(300, 40, 1).map((a) => ({ ...a, vendita: vendita(0) })); // vendita vicinissima, ma appena controllate
    const t = scegliRicontrolli([...seiNotti, ...cinqueNotti, ...recenti], { giorni: 7 });
    expect(t.quota).toBe(7);
    expect(t.anticipate).toBe(7);
    expect([...t.ids].sort((a, b) => a - b)).toEqual([10, 11, 12, 13, 21, 23, 24]);
    // ordine di lavoro: per vendita (giorni 1, 3, 5, 20, 40, 60, 80)
    expect(t.ids).toEqual([23, 21, 24, 11, 13, 12, 10]);
  });

  it("le aste già controllate oggi contano nella quota: un secondo giro nello stesso giorno non anticipa niente", () => {
    const aste = [...gruppo(1, 10, 0), ...gruppo(100, 60, 3)];
    const t = scegliRicontrolli(aste, { giorni: 7 });
    expect(t.quota).toBe(10);
    expect(t.giaOggi).toBe(10);
    expect(t.ids).toEqual([]);
    // con 4 già fatte oggi ne mancano 6
    expect(scegliRicontrolli([...gruppo(1, 4, 0), ...gruppo(100, 66, 3)], { giorni: 7 }).anticipate).toBe(6);
  });

  it("le aste arrivate oggi non sono ricontrolli: non entrano nella quota, non la consumano e non si riaprono", () => {
    // 70 aste già note e 300 arrivate stanotte: la quota resta 10 e si anticipano 10 delle 70
    const nuove = gruppo(1000, 300, 0).map((a) => ({ ...a, nuova: true }));
    const t = scegliRicontrolli([...gruppo(100, 70, 3), ...nuove], { giorni: 7 });
    expect(t.quota).toBe(10);
    expect(t.giaOggi).toBe(0);
    expect(t.anticipate).toBe(10);
    expect(t.ids.every((id) => id < 1000)).toBe(true);
    // ma un'asta segnata «arrivata oggi» che risulta scaduta o mai controllata si riapre comunque: nessuna si perde
    expect(scegliRicontrolli([{ ...asta(1, null), nuova: true }, { ...asta(2, 8), nuova: true }], { giorni: 7 }).ids).toEqual([1, 2]);
  });

  it("le aste cambiate secondo l'elenco contano nella quota e non si scelgono due volte", () => {
    const aste = gruppo(100, 70, 3);
    const t = scegliRicontrolli(aste, { giorni: 7, cambiate: [100, 101, 102, 103] });
    expect(t.giaOggi).toBe(4);
    expect(t.anticipate).toBe(6);
    expect(t.ids.some((id) => id <= 103)).toBe(false);
    // anche una cambiata che sarebbe scaduta la riapre chi chiama, una volta sola
    const conScaduta = scegliRicontrolli([asta(1, 9), ...aste], { giorni: 7, cambiate: [1] });
    expect(conScaduta.ids).not.toContain(1);
    expect(conScaduta.scadute).toBe(0);
  });

  it("un'ondata si spiana da sola: con le date vere del 30/12 in 8 notti ogni notte ha la sua quota; prima restava a ondate", () => {
    // aste per notti dall'ultimo controllo, come nel database il 30/12/2026 (sera): 23/12 → 6.042, 24/12 → 46…
    const ONDATE = [1453, 2809, 70, 4274, 1663, 391, 46, 6042]; // indice = notti fa (0 = oggi)
    const crea = () => ONDATE.flatMap((n, notti) => gruppo(notti * 10_000, n, notti));
    const totale = ONDATE.reduce((a, b) => a + b, 0);
    const quota = quotaPerNotte(totale, 7);

    const giro = (aste: AstaFutura[], scegli: (a: AstaFutura[]) => number[]) => {
      const perNotte: number[] = [];
      let attesaMassima = 0;
      for (let notte = 0; notte < 21; notte++) {
        const scelte = new Set(scegli(aste));
        for (const a of aste) {
          if (!scelte.has(a.id)) continue;
          attesaMassima = Math.max(attesaMassima, a.notti!);
          a.notti = 0;
        }
        perNotte.push(scelte.size);
        for (const a of aste) a.notti = a.notti! + 1; // passa una notte
      }
      return { perNotte, attesaMassima };
    };

    const dopo = giro(crea(), (a) => scegliRicontrolli(a, { giorni: 7, tetto: 100_000 }).ids);
    const prima = giro(crea(), (a) => a.filter((x) => x.notti! >= 7).map((x) => x.id));

    // nessuna asta aspetta più di 7 notti, né prima né dopo
    expect(dopo.attesaMassima).toBeLessThanOrEqual(7);
    expect(prima.attesaMassima).toBe(7);
    // dopo: dalla nona notte ogni notte lavora la quota, entro l'1%
    for (const n of dopo.perNotte.slice(8)) expect(Math.abs(n - quota) / quota).toBeLessThan(0.01);
    // prima: le ondate tornano uguali ogni settimana (6.042 una notte, 46 quella dopo)
    expect(Math.max(...prima.perNotte.slice(8))).toBeGreaterThan(6000);
    expect(Math.min(...prima.perNotte.slice(8))).toBeLessThan(100);
    // e il picco di lavoro non cresce mai: la notte più pesante dopo non supera quella di prima
    expect(Math.max(...dopo.perNotte)).toBeLessThanOrEqual(Math.max(...prima.perNotte));
  });
});

describe("regola 1 — con le aste che arrivano e le vendite che passano (simulazione su dati finti)", () => {
  /** Un database finto fatto come quello vero del 30/12/2026: stesse ondate, vendite sparse tra 8 e 100 giorni. */
  function datiFinti(): Dati {
    const caso = casuale(7);
    const ora = (giorno: string, minuti: number) => new Date(Date.parse(`${giorno}T05:10:00Z`) + minuti * 60_000).toISOString().slice(0, 19);
    const ONDATE: [string, number][] = [
      ["2026-12-23", 6042], ["2026-12-24", 46], ["2026-12-25", 391], ["2026-12-26", 1663],
      ["2026-12-27", 4274], ["2026-12-28", 70], ["2026-12-29", 2809], ["2026-12-30", 1453],
    ];
    let id = 0;
    const aste = ONDATE.flatMap(([giorno, n]) =>
      Array.from({ length: n }, (_, i) => ({
        id: ++id,
        ultimo: ora(giorno, (i / n) * 200), // controllate una dopo l'altra, dalle 05:10 in poi
        vendita: new Date(Date.parse("2026-12-31T10:00:00Z") + Math.floor(8 + caso() * 92) * 86_400_000).toISOString().slice(0, 19),
        creata: "2026-12-01T06:00:00",
        chiusa: false,
      })),
    );
    // 235 aste nuove per notte, in vendita tra 30 e 90 giorni dopo l'arrivo
    const distanze = Array.from({ length: 235 * 14 }, () => 30 + Math.floor(caso() * 60));
    return { adesso: "2026-12-30T17:00:00", aste, distanze };
  }

  it("dopo le prime notti ogni notte ha quasi lo stesso lavoro, l'attesa non cresce mai e le perizie si leggono sempre", async () => {
    const dati = datiFinti();
    const prima = await simula(dati, 21, "prima");
    const dopo = await simula(dati, 21, "dopo");

    // PRIMA: le ondate restano (una notte al tetto, un'altra quasi vuota) e nelle notti piene le perizie saltano
    const lavoroPrima = prima.slice(7).map((n) => n.ricontrollate);
    expect(Math.max(...lavoroPrima)).toBeGreaterThan(3 * Math.min(...lavoroPrima));
    expect(prima.filter((n) => n.perizieLette === 0).length).toBeGreaterThan(0);

    // DOPO: dalla seconda settimana ogni notte sta entro il 10% della media
    const lavoroDopo = dopo.slice(7).map((n) => n.ricontrollate);
    const media = lavoroDopo.reduce((a, b) => a + b, 0) / lavoroDopo.length;
    for (const n of lavoroDopo) expect(Math.abs(n - media) / media).toBeLessThan(0.1);
    // le perizie si leggono tutte, ogni notte, anche la prima (quella dell'ondata da 6.042)
    for (const n of dopo) expect(n.perizieLette).toBe(n.perizieDaLeggere);
    expect(dopo[0].rimaste).toBeGreaterThan(0); // la prima notte i ricontrolli non finiscono: passano alla notte dopo
    for (const n of dopo.slice(1)) expect(n.rimaste).toBe(0);
    // nessuna notte l'asta rimasta più indietro aspetta più di prima; a regime 7 giorni e non 8
    dopo.forEach((n, i) => expect(n.attesaMassima).toBeLessThanOrEqual(prima[i].attesaMassima));
    for (const n of dopo.slice(3)) expect(n.attesaMassima).toBeLessThan(7.5);
    for (const n of prima.slice(7)) expect(n.attesaMassima).toBeGreaterThan(7.9);
    // il giro più lungo non si allunga e dopo l'ondata iniziale resta lontano dal limite
    expect(Math.max(...dopo.map((n) => n.minuti))).toBeLessThanOrEqual(Math.max(...prima.map((n) => n.minuti)));
    for (const n of dopo.slice(7)) expect(n.minuti).toBeLessThan(280);
  }, 60000);
});

describe("regola 2 — nessuna asta aspetta più di prima", () => {
  it("chi non si controlla da 7 notti passa sempre, anche oltre la quota, prima la vendita più vicina", () => {
    const aste = [asta(1, 7, 50), asta(2, 9, 10), asta(3, 7, 30), ...gruppo(100, 4, 2)];
    const t = scegliRicontrolli(aste, { giorni: 7 });
    expect(t.quota).toBe(1);
    expect(t.ids).toEqual([2, 3, 1]);
    expect(t.scadute).toBe(3);
    expect(t.anticipate).toBe(0);
  });

  it("un'asta mai controllata vale come scaduta", () => {
    const t = scegliRicontrolli([asta(1, null, 5), ...gruppo(100, 20, 1)], { giorni: 7 });
    expect(t.ids[0]).toBe(1);
    expect(t.scadute).toBe(1);
  });

  it("le scadute si lavorano prima delle anticipate, anche se un'anticipata ha la vendita più vicina", () => {
    const aste = [asta(1, 7, 90), asta(2, 8, 70), ...Array.from({ length: 40 }, (_, i) => asta(100 + i, 6, i))];
    const t = scegliRicontrolli(aste, { giorni: 7 });
    expect(t.ids.slice(0, 2)).toEqual([2, 1]);
    expect(t.anticipate).toBe(t.quota - 2);
    expect(t.ids.slice(2)).toEqual([100, 101, 102, 103]); // poi le anticipate, per vendita
  });

  it("tutte le aste che la regola di prima avrebbe scelto ci sono, nello stesso ordine e davanti alle altre", () => {
    const caso = casuale(20261230);
    for (let giro = 0; giro < 30; giro++) {
      // ultimo controllo tra 0 e 10 giorni fa, a un'ora qualsiasi; il giro parte alle 05:08
      const ORA_GIRO = 5 + 8 / 60;
      const aste = Array.from({ length: 400 }, (_, i) => {
        const giorniFa = Math.floor(caso() * 11);
        const ora = caso() * 24;
        return { id: i + 1, notti: giorniFa, vendita: vendita(Math.floor(caso() * 120)), ore: giorniFa * 24 + ORA_GIRO - ora };
      });
      const sparite = new Set(aste.filter(() => caso() < 0.03).map((a) => a.id));
      const visti = new Set(aste.filter((a) => !sparite.has(a.id)).map((a) => a.id));
      // regola di prima: sparite, oppure ultimo controllo da più di 7 × 24 ore; ordine per vendita; tetto
      const prima = aste
        .filter((a) => sparite.has(a.id) || a.ore > 7 * 24)
        .sort((a, b) => (a.vendita < b.vendita ? -1 : a.vendita > b.vendita ? 1 : a.id - b.id))
        .map((a) => a.id);
      const dopo = scegliRicontrolli(aste, { giorni: 7, visti });
      const obbligatorie = dopo.ids.slice(0, dopo.scadute + dopo.sparite);
      // nessuna persa
      for (const id of prima) expect(obbligatorie).toContain(id);
      // stesso ordine tra loro
      expect(obbligatorie.filter((id) => prima.includes(id))).toEqual(prima);
      // e in più quelle che con le ore avrebbero aspettato un'ottava notte (controllate 7 notti fa dopo le 05:08)
      for (const id of obbligatorie.filter((x) => !prima.includes(x))) expect(aste[id - 1].notti).toBe(7);
    }
  });

  it("le aste sparite dall'elenco si riaprono sempre, come prima, e non entrano nella quota", () => {
    const aste = [asta(1, 0, 40), asta(2, 3, 20), ...gruppo(100, 70, 3)];
    const visti = new Set(aste.filter((a) => a.id >= 100).map((a) => a.id));
    const t = scegliRicontrolli(aste, { giorni: 7, visti });
    expect(t.sparite).toBe(2);
    expect(t.ids.slice(0, 2)).toEqual([2, 1]); // anche quella controllata oggi
    expect(t.quota).toBe(10); // un settimo delle 70 nell'elenco
    expect(t.anticipate).toBe(10);
    // senza elenco completo non si sa chi è sparito: nessuna si considera sparita
    expect(scegliRicontrolli(aste, { giorni: 7 }).sparite).toBe(0);
  });

  it("il tetto del giro resta 5.000: le scadute più lontane dalla vendita passano alla notte dopo, e non si anticipa niente", () => {
    expect(TETTO_RICONTROLLI).toBe(5000);
    const aste = [...gruppo(1, 6000, 7), ...gruppo(10_000, 30_000, 6)];
    const t = scegliRicontrolli(aste, { giorni: 7 });
    expect(t.ids).toHaveLength(5000);
    expect(t.ids[0]).toBe(1);
    expect(Math.max(...t.ids)).toBe(5000);
    expect(t.oltreTetto).toBe(1000);
    expect(t.anticipate).toBe(0);
    // tetto non pieno: le anticipate riempiono fino al tetto, non oltre
    const quasi = scegliRicontrolli([...gruppo(1, 4990, 7), ...gruppo(10_000, 60_000, 6)], { giorni: 7 });
    expect(quasi.ids).toHaveLength(5000);
    expect(quasi.anticipate).toBe(10);
  });

  it("--forza-ricontrollo: tutte le aste future per vendita, fino al tetto, come prima", () => {
    const aste = [asta(1, 0, 30), asta(2, 2, 10), asta(3, 9, 20)];
    expect(scegliRicontrolli(aste, { giorni: 7, forza: true }).ids).toEqual([2, 3, 1]);
    expect(scegliRicontrolli(aste, { giorni: 7, forza: true, tetto: 2 }).ids).toEqual([2, 3]);
  });
});

describe("regola 3 — tempo riservato alle perizie", () => {
  const MIN = 60_000;

  it("di 330 minuti gli ultimi 20 sono delle perizie: la raccolta lavora fino al minuto 310", () => {
    expect(MINUTI_PERIZIE).toBe(20);
    const t = pianoTempi(1000, 330, MINUTI_PERIZIE);
    expect(t.fine).toBe(1000 + 330 * MIN);
    expect(t.fineRaccolta).toBe(1000 + 310 * MIN);
    expect(t.riserva).toBe(20);
  });

  it("riserva a 0, vuota o sbagliata: nessun tempo riservato (come prima); mai più di metà del giro", () => {
    for (const valore of [0, -5, Number.NaN, Number("abc")]) {
      const t = pianoTempi(0, 330, valore);
      expect(t.fineRaccolta).toBe(t.fine);
      expect(t.riserva).toBe(0);
    }
    expect(pianoTempi(0, 330, 900).riserva).toBe(165);
    expect(pianoTempi(0, 30, 20).fineRaccolta).toBe(15 * MIN);
  });

  /** Un giro finto: ogni ricontrollo dura un minuto, le perizie quanto si dice; l'orologio è finto. */
  function giroFinto(opz: { ricontrolli: number; minutiPerizie?: number; perizie?: boolean; fonti?: boolean; riserva?: number }) {
    let ora = 0;
    const passi: string[] = [];
    const scadenze: number[] = [];
    const tempi = pianoTempi(0, 330, opz.riserva ?? 20);
    const coda = Array.from({ length: opz.ricontrolli }, (_, i) => i + 1);
    const fatto: number[] = [];
    const esito = manutenzione({
      coda,
      tempi,
      adesso: () => ora,
      scadenza: (t) => scadenze.push(t),
      ricontrolla: async (id) => {
        fatto.push(id);
        ora += MIN;
      },
      fonti: opz.fonti ? async () => void passi.push(`fonti al minuto ${ora / MIN}`) : undefined,
      perizie:
        opz.perizie === false
          ? undefined
          : async () => {
              passi.push(`perizie al minuto ${ora / MIN}`);
              const fine = scadenze.at(-1)!;
              for (let i = 0; i < (opz.minutiPerizie ?? 0); i++) {
                if (ora > fine) throw new TempoScaduto("tempo");
                ora += MIN;
              }
            },
    });
    return { esito, coda, fatto, passi, scadenze, tempi, minuto: () => ora / MIN };
  }

  it("i ricontrolli non sono finiti: si fermano al minuto 310, le perizie hanno i loro 20 minuti, i rimasti passano alla notte dopo", async () => {
    const g = giroFinto({ ricontrolli: 1000, minutiPerizie: 60 });
    const esito = await g.esito;
    expect(g.passi).toEqual(["perizie al minuto 311"]);
    expect(g.scadenze).toEqual([g.tempi.fineRaccolta, g.tempi.fine]); // durante le perizie il limite è la fine del giro
    expect(esito.ricontrollate).toBe(311);
    expect(esito.rimaste).toBe(689);
    expect(esito.perizieInterrotte).toBe(true); // le perizie rimaste si leggono alla prossima
    expect(esito.riprese).toBe(0);
    // restano in coda le ultime dell'ordine di lavoro, cioè le più lontane dalla vendita
    expect(g.coda[0]).toBe(312);
    expect(g.fatto).toEqual(Array.from({ length: 311 }, (_, i) => i + 1));
  });

  it("senza riserva (MINUTI_PERIZIE=0) è come prima: i ricontrolli vanno fino in fondo e le perizie saltano", async () => {
    const g = giroFinto({ ricontrolli: 1000, minutiPerizie: 60, riserva: 0 });
    const esito = await g.esito;
    expect(esito.ricontrollate).toBe(331);
    expect(g.passi).toEqual([]);
    expect(esito.perizieInterrotte).toBe(true);
  });

  it("le perizie finiscono prima: i ricontrolli rimasti riprendono fino alla fine del tempo", async () => {
    const g = giroFinto({ ricontrolli: 1000, minutiPerizie: 5 });
    const esito = await g.esito;
    expect(g.passi).toEqual(["perizie al minuto 311"]);
    expect(esito.perizieInterrotte).toBe(false);
    expect(esito.riprese).toBe(15); // dal minuto 316 al 330
    expect(esito.ricontrollate).toBe(326);
    expect(esito.rimaste).toBe(674);
    expect(g.minuto()).toBe(331);
  });

  it("i ricontrolli finiscono presto: poi i siti di pubblicità e le perizie, con tutto il tempo che resta", async () => {
    const g = giroFinto({ ricontrolli: 100, minutiPerizie: 200, fonti: true });
    const esito = await g.esito;
    expect(g.passi).toEqual(["fonti al minuto 100", "perizie al minuto 100"]);
    expect(esito).toEqual({ ricontrollate: 100, riprese: 0, rimaste: 0, perizieInterrotte: false });
    expect(g.minuto()).toBe(300);
  });

  it("i siti di pubblicità si saltano se i ricontrolli non sono finiti; se finiscono il tempo, le perizie si leggono lo stesso", async () => {
    const g = giroFinto({ ricontrolli: 1000, minutiPerizie: 5, fonti: true });
    await g.esito;
    expect(g.passi).toEqual(["perizie al minuto 311"]);

    const passi: string[] = [];
    const esito = await manutenzione({
      coda: [],
      tempi: pianoTempi(0, 330, 20),
      adesso: () => 0,
      scadenza: () => {},
      ricontrolla: async () => {},
      fonti: async () => {
        throw new TempoScaduto("tempo finito sui siti di pubblicità");
      },
      perizie: async () => void passi.push("perizie"),
    });
    expect(passi).toEqual(["perizie"]);
    expect(esito.perizieInterrotte).toBe(false);
  });

  it("giro senza lettura delle perizie: solo ricontrolli, fino alla fine", async () => {
    const g = giroFinto({ ricontrolli: 1000, perizie: false, riserva: 0 });
    const esito = await g.esito;
    expect(esito).toEqual({ ricontrollate: 331, riprese: 0, rimaste: 669, perizieInterrotte: false });
  });

  it("il tempo che scade a metà di un'asta è una fermata in ordine: l'asta resta in testa alla coda; gli altri errori passano", async () => {
    const coda = [1, 2, 3, 4];
    const fatte = await lavoraCoda(coda, 1000, async (id) => {
      if (id === 3) throw new TempoScaduto("a metà degli allegati");
    }, () => 0);
    expect(fatte).toBe(2);
    expect(coda).toEqual([3, 4]);
    await expect(lavoraCoda([1], 1000, async () => { throw new Error("schema PVP cambiato"); }, () => 0)).rejects.toThrow("schema PVP cambiato");
    // un errore vero durante le perizie (chiave non valida) non viene nascosto
    await expect(
      manutenzione({ coda: [], tempi: pianoTempi(0, 330, 20), adesso: () => 0, scadenza: () => {}, ricontrolla: async () => {}, perizie: async () => { throw new Error("chiave non valida"); } }),
    ).rejects.toThrow("chiave non valida");
  });
});

describe("collegamento con il database, il giro e il flusso notturno", () => {
  let db: PGlite;
  let repo: Repo;
  const q = async <T = any>(sql: string, params?: unknown[]) => (await db.query<T>(sql, params as any[])).rows as T[];
  /** Un'ora del giorno di Roma di `giorniFa` giorni fa, come timestamptz. */
  const roma = (giorniFa: number, ora: string) => `(((now() at time zone 'Europe/Rome')::date - ${giorniFa}) + time '${ora}') at time zone 'Europe/Rome'`;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SUPABASE_FINTO);
    for (const f of readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(`supabase/migrations/${f}`, "utf8"));
    }
    repo = new Repo(q as any);
    /** Un'asta futura completa di immobili; `altro` cambia qualche colonna (in SQL). */
    const nuova = (id: number, vendita: string, controllo: string, altro: Record<string, string> = {}) => {
      const c: Record<string, string> = {
        categoria: "'residenziale'", tipo_lotto: "'IMMOBILI'", dettaglio_completo: "true", data_ora_vendita: vendita, ultimo_controllo: controllo,
        creato_il: "now() - interval '30 days'", ...altro,
      };
      return q(`insert into aste (id_annuncio, ${Object.keys(c).join(", ")}) values ($1, ${Object.values(c).join(", ")})`, [id]);
    };
    const tra = (giorni: number) => `(now() at time zone 'Europe/Rome') + interval '${giorni} days'`;
    await nuova(1, tra(30), roma(7, "23:30")); // 7 notti fa, ma meno di 7 × 24 ore se il giro parte prima delle 23:30
    await nuova(2, tra(10), roma(0, "00:10")); // oggi
    await nuova(3, tra(20), "null"); // mai controllata
    await nuova(4, tra(40), roma(3, "06:00"));
    await nuova(5, `(now() at time zone 'Europe/Rome') - interval '2 days'`, roma(9, "06:00")); // vendita passata
    await nuova(6, tra(15), roma(9, "06:00"), { stato: "'rimossa'" });
    await nuova(7, tra(15), roma(9, "06:00"), { tipo_lotto: "'MOBILI'" }); // altro tipo di lotto
    await nuova(8, tra(15), roma(9, "06:00"), { dettaglio_completo: "false" }); // scheda a metà: la completa un'altra fase
    await nuova(9, tra(50), "now()", { creato_il: "now()" }); // arrivata oggi
  }, 60000);

  it("asteFuture: solo aste future, complete e del tipo raccolto, con le notti contate sulle date di Roma", async () => {
    const aste = await repo.asteFuture(["IMMOBILI"]);
    expect(aste.map((a) => [a.id, a.notti, a.nuova]).sort()).toEqual([[1, 7, false], [2, 0, false], [3, null, false], [4, 3, false], [9, 0, true]]);
    expect(aste.find((a) => a.id === 1)!.vendita).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    // senza filtro sul tipo entra anche il lotto di altro tipo
    expect((await repo.asteFuture()).map((a) => a.id).sort()).toEqual([1, 2, 3, 4, 7, 9]);
  });

  it("dal database alla scelta: la 23:30 di 7 notti fa passa stanotte (con le ore avrebbe aspettato un'altra notte)", async () => {
    const t = scegliRicontrolli(await repo.asteFuture(["IMMOBILI"]), { giorni: 7 });
    expect(t.ids).toEqual([3, 1]); // mai controllata e scaduta, per vendita; la 4 non serve: la quota (1) è già coperta
    expect(t.scadute).toBe(2);
    // la regola di prima, sullo stesso database, vede la 1 solo se sono passate 7 × 24 ore dalle 23:30
    const prima = await repo.daRicontrollare({ giorni: 7, limite: 100, tipi: ["IMMOBILI"] });
    const [{ passate }] = await q<{ passate: boolean }>(`select (${roma(7, "23:30")}) < now() - interval '7 days' passate`);
    expect(prima.includes(1)).toBe(passate);
    for (const id of prima) expect(t.ids).toContain(id);
  });

  it("il giro usa la regola nuova, tiene quella di prima dietro RICONTROLLI_UGUALI=false e riserva il tempo solo se leggerà le perizie", () => {
    const s = readFileSync("src/index.ts", "utf8");
    expect(s).toContain("scegliRicontrolli(await repo.asteFuture(TIPI_LOTTO)");
    expect(s).toContain("tetto: TETTO_RICONTROLLI");
    expect(s).toContain("limite: TETTO_RICONTROLLI");
    expect(s).toMatch(/process\.env\.RICONTROLLI_UGUALI \|\| "true"\)[^\n]*!== "false"/);
    expect(s).toMatch(/process\.env\.MINUTI_PERIZIE \|\| MINUTI_PERIZIE_PREDEFINITI/);
    expect(s).toContain("pianoTempi(inizio, MINUTI_MAX, conPerizie && !SOLO_PERIZIE && process.env.ANTHROPIC_API_KEY ? MINUTI_PERIZIE : 0)");
    expect(s).toContain("scadenza: tempi.fineRaccolta");
    expect(s).toContain("await manutenzione({");
    // il vecchio ciclo, che a tempo scaduto saltava le perizie, non c'è più
    expect(s).not.toContain("for (const id of daControllare)");
  });

  it("il flusso notturno passa le due variabili per tornare indietro e lascia il giro a 330 minuti", () => {
    const y = readFileSync(".github/workflows/raccolta.yml", "utf8");
    expect(y).toContain('MINUTI_MAX: "330"');
    expect(y).toContain("RICONTROLLI_UGUALI: ${{ vars.RICONTROLLI_UGUALI }}");
    expect(y).toContain("MINUTI_PERIZIE: ${{ vars.MINUTI_PERIZIE }}");
  });
});
