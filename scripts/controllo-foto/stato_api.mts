// Controlla se la chiave API risponde, con il conteggio dei token (gratuito). Non stampa mai la chiave.
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
const c = new Anthropic();
try {
  const r = await c.messages.countTokens({ model: "claude-haiku-5-5", messages: [{ role: "user", content: "prova" }] });
  console.log("API OK, token:", r.input_tokens);
} catch (e: any) {
  console.log("API NON disponibile:", e?.status, String(e?.error?.error?.message ?? e?.message).slice(0, 200));
}
