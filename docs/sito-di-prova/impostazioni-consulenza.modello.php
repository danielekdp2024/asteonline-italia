<?php
/**
 * SITO DI PROVA (aoi-prova.it): modello di `impostazioni-consulenza.php`.
 * Lo usa richiesta.php, il modulo «Richiedi consulenza».
 *
 * Cosa fare (una volta sola, dal pannello Aruba dell'account di PROVA → File Manager):
 *   1. apri la cartella del sito di prova (www.aoi-prova.it);
 *   2. crea un file nuovo che si chiama esattamente  impostazioni-consulenza.php
 *   3. incolla tutto questo testo e sostituisci le DUE scritte in maiuscolo tra «<<» e «>>»;
 *   4. salva.
 * Qui non ci sono password. Questo modello non viene caricato sul sito e il workflow «Sito di prova» non tocca
 * il file che crei tu.
 */
return [
  // NON cambiare: dice che queste impostazioni sono del sito di prova.
  'ambiente' => 'prova',

  // A chi arrivano le richieste di consulenza fatte sul sito di prova: un indirizzo TUO, di test.
  // Mai la casella delle consulenze del sito vero.
  'destinatario' => '<<IL TUO INDIRIZZO DI TEST>>',

  // Da chi partono: una casella che ESISTE sul dominio di prova (creata dal pannello Aruba di aoi-prova.it),
  // altrimenti Aruba scarta la mail. Per esempio una casella «prova» creata apposta.
  'mittente' => '<<UNA CASELLA ESISTENTE DEL DOMINIO DI PROVA>>',

  // 'mail' = spedisce davvero all'indirizzo di test qui sopra.
  'modo' => 'mail',
];
