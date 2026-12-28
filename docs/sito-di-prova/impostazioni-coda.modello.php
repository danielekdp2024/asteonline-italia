<?php
/**
 * SITO DI PROVA (aoi-prova.it): modello di `impostazioni-coda.php`.
 * Lo usano analizza.php, pagamento.php, iscrizione.php e disiscrizione.php.
 *
 * Cosa fare (una volta sola, dal pannello Aruba dell'account di PROVA → File Manager):
 *   1. apri la cartella del sito di prova (www.aoi-prova.it);
 *   2. crea un file nuovo che si chiama esattamente  impostazioni-coda.php
 *   3. incolla tutto questo testo e sostituisci le TRE scritte in maiuscolo tra «<<» e «>>» con i valori del
 *      progetto Supabase «aoi-prova». Le virgolette semplici attorno ai valori restano;
 *   4. salva.
 * I valori veri si scrivono SOLO lì, sul server di prova: non in questo modello, non su Drive, non in una mail.
 * Questo modello non viene caricato sul sito (sta fuori dalla cartella sito/) e il workflow «Sito di prova» non tocca
 * né cancella il file che crei tu.
 */
return [
  // NON cambiare: dice che queste impostazioni sono del sito di prova. Un file copiato dal sito vero viene rifiutato.
  'ambiente' => 'prova',

  // Supabase → progetto «aoi-prova» → Project Settings → Data API → «Project URL».
  // Deve essere il progetto di PROVA: se metti quello vero, il database rifiuta ogni richiesta.
  'supabase_url' => '<<PROJECT URL DEL PROGETTO AOI-PROVA, comincia con https:// e finisce con .supabase.co>>',

  // Supabase → progetto «aoi-prova» → Project Settings → API Keys → chiave «anon» «public».
  // MAI la chiave «service_role».
  'anon_key' => '<<CHIAVE ANON PUBLIC DEL PROGETTO AOI-PROVA>>',

  // Una frase lunga a caso, inventata da te (almeno 30 caratteri, lettere e cifre). Sul sito di prova è obbligatoria.
  // Diversa da quella del sito vero. Una volta scelta non si cambia più.
  'sale_ip' => '<<FRASE LUNGA A CASO>>',

  // Facoltativa: il link del portale clienti di Stripe in modalità di TEST (comincia con
  // https://billing.stripe.com/p/login/test_). Se non ce l'hai, lascia la riga com'è, con le due barre davanti.
  // 'url_portale_clienti' => 'https://billing.stripe.com/p/login/test_…',
];
