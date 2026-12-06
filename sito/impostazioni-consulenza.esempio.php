<?php
/**
 * ESEMPIO delle impostazioni delle email verso lo staff (richiesta.php e area/avviso.php).
 *
 * Su Aruba: copiare questo file come `impostazioni-consulenza.php` nella cartella del sito
 * (/www.asteonlineitalia.it/, cioè sopra /prova/) e caricarlo una volta via FTP.
 * Il file vero NON va nel repo (è in .gitignore) e il workflow notturno non lo carica né lo cancella.
 */
return [
  // dove arrivano le richieste (casella o inoltro da creare su Aruba)
  'destinatario' => 'consulenze@asteonlineitalia.it',
  // mittente: una casella ESISTENTE del dominio, altrimenti Aruba la scarta o finisce nello spam
  'mittente' => 'consulenze@asteonlineitalia.it',
  // 'mail' = spedisce davvero; 'file' = scrive l'email in un file (solo per le prove in locale)
  'modo' => 'mail',
  // 'file_prova' => '/percorso/consulenze-prova.txt',
  // ── avviso allo staff per le richieste dei clienti registrati (area/avviso.php) ──
  // gli stessi due valori PUBBLICI di gestione/config.js; qui NON va mai la chiave segreta
  'supabase_url' => 'https://IL-TUO-PROGETTO.supabase.co',
  'supabase_chiave' => 'CHIAVE-PUBBLICA (anon / publishable key)',
  // dove porta il collegamento nell'email (di default: gestione/richieste.html accanto ad area/)
  // 'indirizzo_gestione' => 'https://www.asteonlineitalia.it/gestione/richieste.html',
  // cartella per il limite di richieste all'ora (di default la cartella temporanea del server)
  // 'cartella_limiti' => '/percorso/scrivibile',
];
