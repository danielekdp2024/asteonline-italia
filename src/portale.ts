/**
 * Interruttore unico di un portale esterno (oggi: astegiudiziarie.it, foto E perizie insieme).
 *
 *   npm run portale -- stato   astegiudiziarie.it
 *   npm run portale -- spegni  astegiudiziarie.it "no alla PEC del <data>"
 *   npm run portale -- accendi astegiudiziarie.it "riacceso da Daniele"
 *
 * Equivale a una riga SQL su portali_esterni (vedi supabase/migrations/0023_interruttore_aste_giudiziarie.sql).
 */
import "dotenv/config";
import { connettiPostgres } from "./db/repo.js";

const [azione, portale, ...resto] = process.argv.slice(2);
const motivo = resto.join(" ").trim();

async function main() {
  if (!["stato", "spegni", "accendi"].includes(azione ?? "") || !portale) {
    console.log('Uso: npm run portale -- stato|spegni|accendi <portale> ["motivo"]');
    return 1;
  }
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    if (azione !== "stato") {
      const r = await conn.q(
        `update portali_esterni set acceso = $2, motivo = $3, cambiato_il = now() where portale = $1 returning portale`,
        [portale, azione === "accendi", motivo || (azione === "accendi" ? "riacceso da Daniele" : "spento da Daniele")],
      );
      if (!r.length) {
        console.log(`❌ ${portale} non è in portali_esterni.`);
        return 1;
      }
    }
    const [s] = await conn.q<{ acceso: boolean; motivo: string; cambiato_il: Date; ultima_richiesta: Date | null }>(
      `select acceso, motivo, cambiato_il, ultima_richiesta from portali_esterni where portale = $1`,
      [portale],
    );
    if (!s) {
      console.log(`❌ ${portale} non è in portali_esterni.`);
      return 1;
    }
    const ora = (d: Date | null) => (d ? d.toLocaleString("it-IT", { timeZone: "Europe/Rome" }) : "—");
    console.log(`${s.acceso ? "🟢 ACCESO" : "🔴 SPENTO"} ${portale} — ${s.motivo ?? ""} (dal ${ora(s.cambiato_il)}; ultima richiesta ${ora(s.ultima_richiesta)})`);
    return 0;
  } finally {
    await conn.chiudi();
  }
}
main().then((c) => process.exit(c), (e) => { console.error(`❌ ${e instanceof Error ? e.message : e}`); process.exit(1); });
