<?php
/**
 * ESEMPIO delle impostazioni di analizza.php (richiesta di analisi da un link).
 *
 * Su Aruba: copiare questo file come `impostazioni-coda.php` nella cartella del sito
 * (/www.asteonlineitalia.it/, cioè sopra /prova/) e caricarlo una volta via FTP.
 * Il file vero NON va nel repo (è in .gitignore) e il workflow notturno non lo carica né lo cancella.
 */
return [
  // indirizzo del progetto Supabase (Settings → API → Project URL)
  'supabase_url' => 'https://XXXXXXXX.supabase.co',
  // chiave "anon" (Settings → API → anon public). Può eseguire SOLO richiesta_crea e richiesta_stato.
  // NON usare qui la chiave service_role.
  'anon_key' => 'eyJ…',
  // sale per l'impronta dell'IP salvata nel database (una stringa a caso, mai cambiarla dopo)
  'sale_ip' => 'cambia-questa-stringa',
  // cartella scrivibile per il limite di richieste all'ora (di default la cartella temporanea del server)
  // 'cartella_limiti' => '/percorso/scrivibile',
];
