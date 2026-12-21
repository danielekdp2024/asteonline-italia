import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODELLO_PERIZIE } from "../src/perizie/estrazione.js";
import { PagineEFormalita } from "../src/perizie/pagine.js";
try {
  await new Anthropic().messages.create({ model: MODELLO_PERIZIE, max_tokens: 5, messages: [{ role: "user", content: "x" }],
    output_config: { format: zodOutputFormat(PagineEFormalita) } });
  console.log("PagineEFormalita accettato");
} catch (e) { console.log("esito:", String((e as Error).message).slice(0, 200)); }
