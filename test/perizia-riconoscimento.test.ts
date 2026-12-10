/**
 * Quali allegati sono perizie (E_PERIZIA). Caso dell'asta 4655417 (Daniele 10/12): la perizia era caricata sul PVP
 * come avviso di vendita («11 RELAZIONE PERITALE in forma riservata.pdf», tipo AVEND) e l'asta risultava senza perizia.
 */
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { E_PERIZIA } from "../src/db/repo.js";

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec("create table allegati (tipo text, nome_file text)");
}, 60000);

async function perizia(tipo: string | null, nome: string): Promise<boolean> {
  await db.query("delete from allegati");
  await db.query("insert into allegati values ($1, $2)", [tipo, nome]);
  const r = await db.query<{ si: boolean }>(`select ${E_PERIZIA} si from allegati`);
  return r.rows[0].si;
}

describe("E_PERIZIA", () => {
  it("riconosce la perizia caricata come avviso di vendita (asta 4655417)", async () => {
    expect(await perizia("AVEND", "11 RELAZIONE PERITALE in forma riservata.pdf")).toBe(true);
    expect(await perizia("AVEND", "AVVISO-DI-VENDITA-REV.-01.2026.pdf")).toBe(false);
    expect(await perizia("ALTRO", "9 DOCUMENTAZIONE FOTO_compressed.pdf")).toBe(false);
    expect(await perizia("ORDIN", "ORDINANZA DI VENDITA TELEMATICA RGE 210.2025.pdf")).toBe(false);
    expect(await perizia("PROVV", "ORDINANZA INTEGRATIVA DEL 08.04.2026.pdf")).toBe(false);
  });

  it("riconosce gli altri nomi da perizia con qualsiasi tipo", async () => {
    for (const nome of [
      "Relazione di stima lotto 1.pdf",
      "relazione tecnica estimativa.pdf",
      "Elaborato peritale oscurato.pdf",
      "CTU esec 78-2024 - RELAZIONE LOTTO 1_Redacted.pdf",
      "Relazione di Consulenza Tecnica di Ufficio.pdf",
      "rapporto di valutazione privacy.pdf",
      "Perizia PRIVACY lotti 6-7.pdf",
    ]) expect(await perizia("AVEND", nome), nome).toBe(true);
  });

  it("non scambia per perizia avvisi, ordinanze, foto, planimetrie ed elaborati grafici", async () => {
    for (const [tipo, nome] of [
      ["AVEND", "avviso di vendita con valore di stima.pdf"],
      ["ORDIN", "ordinanza nomina CTU.pdf"],
      ["ALTRO", "Elaborato grafico lotto 2.pdf"],
      ["AVEND", "planimetria allegata alla perizia.pdf"],
      ["ALTRO", "Regolamento tecnico.pdf"],
    ] as const) expect(await perizia(tipo, nome), nome).toBe(false);
  });

  it("tiene la regola storica: PERIZ, STIMA e ALTRO con perizia/stima/CTU nel nome", async () => {
    expect(await perizia("PERIZ", "qualsiasi.pdf")).toBe(true);
    expect(await perizia("STIMA", "qualsiasi.pdf")).toBe(true);
    expect(await perizia("ALTRO", "foto perizia.pdf")).toBe(true);
    expect(await perizia(null, "integrazione ctu.pdf")).toBe(true);
  });
});
