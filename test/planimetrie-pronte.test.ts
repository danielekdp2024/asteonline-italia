import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { astePronte, scrivi } from "../src/sito/planimetrie-pronte.js";
import { connettiPglite } from "../src/db/repo.js";

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
let R: string;
function file(rel: string, dati: Buffer | string = JPG) {
  mkdirSync(join(R, rel, ".."), { recursive: true });
  writeFileSync(join(R, rel), dati);
}
function regPvp(...r: [string, string, string][]) {
  writeFileSync(join(R, "registro_planimetrie_pvp.tsv"),
    "id\tasta\tprov\tregione\tesito\tdettaglio\tpagine\tfile\r\n" + r.map(([asta, esito, f]) => `1\t${asta}\tLT\tLazio\t${esito}\tx\t1\t${f}`).join("\r\n") + "\r\n");
}

beforeEach(() => {
  if (R) rmSync(R, { recursive: true, force: true });
  R = mkdtempSync(join(tmpdir(), "plan-"));
});

describe("aste con planimetria pronta (voce «Planimetria» della pagina dell'asta)", () => {
  it("sì solo se la pagina c'è, è un JPEG vero ed è approvata nel registro", () => {
    file("pvp/LT/111/planimetria-1_s1.jpg");
    file("pvp/LT/222/planimetria-1_s1.jpg");                // pagina presente ma non approvata
    file("pvp/RM/333/planimetria-1_s1.jpg", "non è un jpeg"); // approvata ma file rotto
    writeFileSync(join(R, "registro_pulizia.tsv"), "portale\ttipo\toriginale\tsha256\tesito\tdettaglio\tpulito\r\n");
    regPvp(["111", "pulita", "pvp/LT/111/planimetria-1_s1.jpg"], ["222", "scartata", ""],
      ["333", "pulita", "pvp/RM/333/planimetria-1_s1.jpg"]);
    expect([...astePronte(R)]).toEqual(["111"]);
  });

  it("astalegale: vale la riga «pulita» del PDF, per tutte le sue pagine", () => {
    file("astalegale.net/FR/444/planimetria-2_s1.jpg");
    file("astalegale.net/FR/555/planimetria-1_s1.jpg");
    writeFileSync(join(R, "registro_pulizia.tsv"),
      "portale\ttipo\toriginale\tsha256\tesito\tdettaglio\tpulito\r\n" +
      "astalegale.net\tplanimetria\tx\ty\tpulita\td\tastalegale.net/FR/444/planimetria-2.pdf\r\n" +
      "astalegale.net\tplanimetria\tx\ty\tscartata\td\t\r\n");
    expect([...astePronte(R)]).toEqual(["444"]);
  });

  it("cartella o registro della pulizia mancanti o illeggibili: errore, così la tabella non si svuota per sbaglio", () => {
    expect(() => astePronte(join(R, "non-esiste"))).toThrow(/mancante/);
    file("pvp/LT/111/planimetria-1_s1.jpg");
    expect(() => astePronte(R)).toThrow(/registro mancante/);
    writeFileSync(join(R, "registro_pulizia.tsv"), "spazzatura\n");
    expect(() => astePronte(R)).toThrow(/illeggibile/);
  });

  it("stessa regola del servizio (#64): se pvp ha pagine, astalegale non conta; prima pagina JPEG entro il budget", () => {
    file("pvp/LT/111/planimetria-1_s1.jpg");                 // pvp presente ma non approvata
    file("astalegale.net/LT/111/planimetria-1_s1.jpg");      // approvata, ma il servizio non la userebbe
    file("pvp/LT/666/planimetria-1_s1.jpg", Buffer.concat([JPG, Buffer.alloc(340 * 1024)])); // oltre il budget
    file("pvp/LT/666/planimetria-1_s2.jpg");
    regPvp(["666", "pulita", "pvp/LT/666/planimetria-1_s1.jpg pvp/LT/666/planimetria-1_s2.jpg"]);
    writeFileSync(join(R, "registro_pulizia.tsv"),
      "portale\ttipo\toriginale\tsha256\tesito\tdettaglio\tpulito\r\n" +
      "astalegale.net\tplanimetria\tx\ty\tpulita\td\tastalegale.net/LT/111/planimetria-1.pdf\r\n");
    expect(astePronte(R).size).toBe(0);
  });

  it("nel database va solo il numero dell'asta; una planimetria tolta torna «no» al giro dopo", { timeout: 60000 }, async () => {
    const db = await connettiPglite();
    const mig = readFileSync("supabase/migrations/0030_planimetrie_pronte.sql", "utf8").replace(/^--.*$/gm, "");
    for (const s of mig.split(";").map((x) => x.trim()).filter(Boolean)) await db.q(s);
    expect(await scrivi(db.q, new Set(["111", "222"]))).toEqual({ aggiunte: 2, tolte: 0, totale: 2 });
    expect(await scrivi(db.q, new Set(["222", "333"]))).toEqual({ aggiunte: 1, tolte: 1, totale: 2 });
    const r = await db.q("select id_annuncio::text id from planimetrie_pronte order by 1");
    expect(r.map((x: any) => x.id)).toEqual(["222", "333"]);
    const col = await db.q("select column_name from information_schema.columns where table_name = 'planimetrie_pronte' order by 1");
    expect(col.map((x: any) => x.column_name)).toEqual(["aggiornato", "id_annuncio"]);
    await db.chiudi();
  });
});
