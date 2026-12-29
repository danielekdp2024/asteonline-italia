/**
 * npm run prova:accessi
 * Sola verifica degli accessi dell'ambiente «prova» (Daniele, 29/12/2026): entra in FTP ed elenca la cartella del sito
 * di prova. NON carica, NON modifica e NON cancella nulla. Stampa solo conteggi: nessun valore, nessun nome di file.
 * Il database si controlla a parte con `npm run db:ambiente -- prova` (sola lettura).
 * Legge: AMBIENTE, FTP_HOST, FTP_UTENTE, FTP_PASSWORD, FTP_CARTELLA.
 */
import { Client } from "basic-ftp";

const { AMBIENTE, FTP_HOST, FTP_UTENTE, FTP_PASSWORD, FTP_CARTELLA } = process.env;
if (AMBIENTE !== "prova") {
  console.error("⛔ Questa verifica vale solo per l'ambiente «prova».");
  process.exit(1);
}
if (!FTP_HOST || !FTP_UTENTE || !FTP_PASSWORD || !FTP_CARTELLA) {
  console.error("⛔ Mancano FTP_HOST, FTP_UTENTE, FTP_PASSWORD o FTP_CARTELLA.");
  process.exit(1);
}
const ftp = new Client(60_000);
try {
  await ftp.access({ host: FTP_HOST, user: FTP_UTENTE, password: FTP_PASSWORD, secure: process.env.FTP_SICURO !== "no", secureOptions: { servername: FTP_HOST } });
  console.log("✓ FTP: accesso riuscito.");
  const voci = await ftp.list(FTP_CARTELLA);
  const cartelle = voci.filter((v) => v.isDirectory).length;
  console.log(`✓ FTP: la cartella del sito di prova si legge (${voci.length - cartelle} file, ${cartelle} cartelle). Nulla è stato caricato o modificato.`);
} catch (e) {
  // mai il messaggio grezzo: può riportare utente o indirizzo
  const codice = (e as { code?: number | string }).code;
  console.error(`⛔ FTP: verifica non riuscita (${codice === 530 ? "utente o password rifiutati" : codice === 550 ? "cartella non trovata o non leggibile" : "errore di collegamento" + (codice ? " " + codice : "")}).`);
  process.exitCode = 1;
} finally {
  ftp.close();
}
