<?php
/**
 * ESEMPIO delle impostazioni del modulo «Richiedi consulenza» (richiesta.php).
 *
 * Su Aruba: copiare questo file come `impostazioni-consulenza.php` nella cartella del sito
 * (/www.asteonlineitalia.it/, cioè sopra /prova/) e caricarlo una volta via FTP.
 * Il file vero NON va nel repo (è in .gitignore) e il workflow notturno non lo carica né lo cancella.
 */
return [
  // ambiente di QUESTO sito: 'produzione' (si può omettere) oppure 'prova'. Sul sito di prova è obbligatorio 'prova'
  // e il destinatario deve essere l'indirizzo di test.
  'ambiente' => 'produzione',
  // dove arrivano le richieste (casella o inoltro da creare su Aruba)
  'destinatario' => 'consulenze@asteonlineitalia.it',
  // mittente: una casella ESISTENTE del dominio, altrimenti Aruba la scarta o finisce nello spam
  'mittente' => 'consulenze@asteonlineitalia.it',
  // 'mail' = spedisce davvero; 'file' = scrive l'email in un file (solo per le prove in locale)
  'modo' => 'mail',
  // 'file_prova' => '/percorso/consulenze-prova.txt',
  // cartella per il limite di richieste all'ora (di default la cartella temporanea del server)
  // 'cartella_limiti' => '/percorso/scrivibile',
];
