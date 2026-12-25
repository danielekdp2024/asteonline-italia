<?php
/**
 * ESEMPIO delle impostazioni di analizza.php (richiesta di analisi da un link).
 *
 * Su Aruba: copiare questo file come `impostazioni-coda.php` nella cartella del sito
 * (/www.asteonlineitalia.it/, cioè sopra /prova/) e caricarlo una volta via FTP.
 * Il file vero NON va nel repo (è in .gitignore) e il workflow notturno non lo carica né lo cancella.
 */
return [
  // ambiente di QUESTO sito: 'produzione' (si può omettere) oppure 'prova'. Sul sito di prova è obbligatorio 'prova':
  // lì un file senza questa riga, o copiato dalla produzione, viene rifiutato. Il database ricontrolla (migrazione 0026).
  // Sul sito di prova servono l'indirizzo e la chiave del progetto Supabase DI PROVA, mai quelli di produzione.
  'ambiente' => 'produzione',
  // indirizzo del progetto Supabase (Settings → API → Project URL)
  'supabase_url' => 'https://XXXXXXXX.supabase.co',
  // chiave "anon" (Settings → API → anon public). Può eseguire SOLO richiesta_crea e richiesta_stato.
  // NON usare qui la chiave service_role.
  'anon_key' => 'eyJ…',
  // sale per l'impronta dell'IP salvata nel database (una stringa a caso, mai cambiarla dopo)
  // (sul sito di prova è obbligatorio)
  'sale_ip' => 'cambia-questa-stringa',
  // firma del sito (facoltativa, migrazione 0022): un segreto lungo e a caso (es. `openssl rand -hex 32`) che analizza.php,
  // iscrizione.php e pagamento.php mandano al database a ogni chiamata. Finché nel database non c'è la sua impronta
  // (tabella sito_segreti) non ha effetto; dopo, il database rifiuta le chiamate che non la portano.
  // Istruzioni in fondo a supabase/migrations/0022_limiti_nel_database.sql. Non va mai nel repo.
  // 'firma_db' => 'segreto-lungo-e-a-caso',
  // pagamento.php: link fisso del portale clienti di Stripe («Gestisci o disdici l'abbonamento»), lo stesso delle mail.
  // È quello stampato da `python -m servizio.pagamenti --portale` sul Mac mini. In prova inizia con
  // https://billing.stripe.com/p/login/test_… ; alla messa in linea va sostituito con quello della modalità reale.
  // 'url_portale_clienti' => 'https://billing.stripe.com/p/login/…',
  // cartella scrivibile per il limite di richieste all'ora (di default la cartella temporanea del server)
  // 'cartella_limiti' => '/percorso/scrivibile',
];
