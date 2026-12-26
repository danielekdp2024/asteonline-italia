/**
 * Interruttore unico di un portale esterno (astalegale.net; astegiudiziarie.it se si unisce la PR #102).
 *
 *   npm run portale -- stato   astalegale.net
 *   npm run portale -- spegni  astalegale.net "motivo"
 *   npm run portale -- accendi astalegale.net "riacceso da Daniele"
 *   npm run portale -- fascia  astalegale.net 00:00 07:00   → le foto girano solo in quella fascia (ora di Roma)
 *   npm run portale -- fascia  astalegale.net h24           → nessuna fascia (oggi, 19/12)
 *   npm run portale -- tetto   astalegale.net 8000          → richieste al giorno (clienti compresi); «nessuno» = senza tetto
 *
 * Fascia e tetto valgono solo per il lavoro di fondo (foto): i clienti non vengono mai fermati (migrazione 0027).
 *
 * Equivale a una riga SQL su portali_esterni (vedi supabase/migrations/0024_interruttore_astalegale.sql).
 */
import "dotenv/config";
import { connettiPostgres } from "./db/repo.js";

const [azione, portale, ...resto] = process.argv.slice(2);
const motivo = resto.join(" ").trim();

async function main() {
  if (!["stato", "spegni", "accendi", "fascia", "tetto"].includes(azione ?? "") || !portale) {
    console.log('Uso: npm run portale -- stato|spegni|accendi <portale> ["motivo"]');
    console.log("     npm run portale -- fascia <portale> HH:MM HH:MM | h24");
    console.log("     npm run portale -- tetto  <portale> <richieste al giorno> | nessuno");
    return 1;
  }
  let fascia: [string | null, string | null] | null = null;
  let tetto: number | null | undefined;
  if (azione === "fascia") {
    const ora = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (resto.length === 1 && /^h24$/i.test(resto[0])) fascia = [null, null];
    else if (resto.length === 2 && ora.test(resto[0]) && ora.test(resto[1]) && resto[0] !== resto[1]) fascia = [resto[0], resto[1]];
    else {
      console.log("❌ Fascia: due orari HH:MM diversi (es. 00:00 07:00) oppure h24.");
      return 1;
    }
  }
  if (azione === "tetto") {
    if (resto.length === 1 && /^nessuno$/i.test(resto[0])) tetto = null;
    else if (resto.length === 1 && /^\d+$/.test(resto[0])) tetto = Number(resto[0]);
    else {
      console.log("❌ Tetto: un numero di richieste al giorno (es. 8000) oppure «nessuno».");
      return 1;
    }
  }
  const conn = await connettiPostgres(process.env.DATABASE_URL ?? "");
  try {
    if (azione === "fascia" || azione === "tetto") {
      const r = azione === "fascia"
        ? await conn.q(`update portali_esterni set fascia_inizio = $2::time, fascia_fine = $3::time where portale = $1 returning portale`, [portale, fascia![0], fascia![1]])
        : await conn.q(`update portali_esterni set tetto_giorno = $2 where portale = $1 returning portale`, [portale, tetto]);
      if (!r.length) {
        console.log(`❌ ${portale} non è in portali_esterni.`);
        return 1;
      }
    } else if (azione !== "stato") {
      const r = await conn.q(
        `update portali_esterni set acceso = $2, motivo = $3, cambiato_il = now() where portale = $1 returning portale`,
        [portale, azione === "accendi", motivo || (azione === "accendi" ? "riacceso da Daniele" : "spento da Daniele")],
      );
      if (!r.length) {
        console.log(`❌ ${portale} non è in portali_esterni.`);
        return 1;
      }
    }
    const [s] = await conn.q<{ acceso: boolean; motivo: string; cambiato_il: Date; ultima_richiesta: Date | null; fascia: string | null; tetto_giorno: number | null; oggi: number }>(
      `select acceso, motivo, cambiato_il, ultima_richiesta,
              case when fascia_inizio is not null and fascia_fine is not null then to_char(fascia_inizio, 'HH24:MI') || '–' || to_char(fascia_fine, 'HH24:MI') end fascia,
              tetto_giorno, case when giorno = (now() at time zone 'Europe/Rome')::date then richieste_giorno else 0 end oggi
       from portali_esterni where portale = $1`,
      [portale],
    );
    if (!s) {
      console.log(`❌ ${portale} non è in portali_esterni.`);
      return 1;
    }
    const ora = (d: Date | null) => (d ? d.toLocaleString("it-IT", { timeZone: "Europe/Rome" }) : "—");
    console.log(`${s.acceso ? "🟢 ACCESO" : "🔴 SPENTO"} ${portale} — ${s.motivo ?? ""} (dal ${ora(s.cambiato_il)}; ultima richiesta ${ora(s.ultima_richiesta)})`);
    console.log(`   fascia delle foto: ${s.fascia ?? "H24"}; richieste oggi ${s.oggi}${s.tetto_giorno != null ? ` su ${s.tetto_giorno}` : " (senza tetto)"}`);
    return 0;
  } finally {
    await conn.chiudi();
  }
}
main().then((c) => process.exit(c), (e) => { console.error(`❌ ${e instanceof Error ? e.message : e}`); process.exit(1); });
