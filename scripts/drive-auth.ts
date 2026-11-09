/**
 * npm run drive:auth
 * Apre la pagina di consenso Google, riceve il codice su 127.0.0.1:53682 e stampa il refresh token
 * da mettere in .env (GOOGLE_REFRESH_TOKEN) e nei secret di GitHub.
 */
import "dotenv/config";
import { createServer } from "node:http";
import { exec } from "node:child_process";
import { clientOAuth, SCOPE_DRIVE } from "../src/storage/drive.js";

const auth = clientOAuth();
const url = auth.generateAuthUrl({ access_type: "offline", prompt: "consent", scope: SCOPE_DRIVE });

const server = createServer(async (req, res) => {
  const u = new URL(req.url ?? "/", "http://127.0.0.1:53682");
  if (u.pathname !== "/oauth2callback") return res.end();
  const code = u.searchParams.get("code");
  if (!code) {
    res.end("Autorizzazione annullata.");
    return server.close();
  }
  const { tokens } = await auth.getToken(code);
  res.end("Fatto! Puoi chiudere questa scheda e tornare al terminale.");
  server.close();
  if (!tokens.refresh_token) {
    console.error("Google non ha restituito un refresh token. Revoca l'accesso su myaccount.google.com/permissions e riprova.");
    process.exit(1);
  }
  console.log("\n✅ Autorizzazione riuscita. Aggiungi questa riga al file .env:\n");
  console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`);
});

server.listen(53682, "127.0.0.1", () => {
  console.log("Si apre il browser per autorizzare l'accesso a Google Drive (solo ai file creati da questa app).");
  console.log("Se non si apre, copia questo indirizzo nel browser:\n" + url);
  exec(`open "${url}"`);
});
