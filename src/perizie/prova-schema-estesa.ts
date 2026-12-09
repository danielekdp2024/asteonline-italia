/**
 * Controlla che l'API accetti lo schema della scheda estesa (spesa: meno di un centesimo).
 * Uso: npm run prova:schema-estesa   (serve ANTHROPIC_API_KEY)
 * Perché: con troppi campi facoltativi l'API rifiuta lo schema («compiled grammar is too large») e TUTTE le schede
 * dei clienti falliscono (9/12/2026, dopo la #59). Va lanciato a ogni modifica di SchedaPerizia o SchedaPeriziaEstesa.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODELLO_PERIZIE, SchedaPerizia, SchedaPeriziaEstesaApi } from "./estrazione";

const client = new Anthropic();
let errori = 0;
for (const [nome, schema] of [["SchedaPerizia", SchedaPerizia], ["SchedaPeriziaEstesaApi", SchedaPeriziaEstesaApi]] as const) {
  try {
    await client.messages.create({
      model: MODELLO_PERIZIE, max_tokens: 5, messages: [{ role: "user", content: "x" }],
      output_config: { format: zodOutputFormat(schema as typeof SchedaPerizia) },
    });
    console.log(nome, "accettato");
  } catch (e) {
    const m = String((e as Error).message);
    if (/grammar is too large|schema/i.test(m)) { errori++; console.log(nome, "RIFIUTATO:", m.slice(0, 200)); }
    else console.log(nome, "accettato (errore non dello schema:", m.slice(0, 80) + ")");
  }
}
process.exit(errori ? 1 : 0);
