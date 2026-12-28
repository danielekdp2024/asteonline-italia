<?php
/**
 * AsteOnline Italia: riceve il modulo «Richiedi consulenza» e lo inoltra via email.
 *
 * Nessun indirizzo o password nel codice: le impostazioni stanno in `impostazioni-consulenza.php`,
 * caricato una volta a mano su Aruba (vedi `impostazioni-consulenza.esempio.php`) e mai nel repo.
 * Dove lo cerca, in ordine:
 *   1. il percorso nella variabile d'ambiente CONSULENZA_IMPOSTAZIONI (prova in locale);
 *   2. la cartella sopra questa (su Aruba: /www.asteonlineitalia.it/, sopra /prova/);
 *   3. questa stessa cartella.
 *
 * Protezione dallo spam: campo nascosto «sito_web» (lo compilano solo i programmi automatici),
 * invio troppo rapido (meno di 3 secondi dall'apertura della pagina), massimo 5 richieste all'ora
 * dallo stesso indirizzo IP, lunghezze massime e controllo dei campi anche qui sul server.
 *
 * Doppio invio (audit M2, 15/12/2026): il modulo manda un «gettone» casuale, uno per compilazione. Un gettone già visto
 * vuol dire lo stesso modulo inviato di nuovo (doppio clic, pagina ricaricata, rete lenta): si risponde «ok» senza una
 * seconda mail. Senza gettone (pagina vecchia in cache) si invia come prima. Se la mail non parte il gettone si libera,
 * così il nuovo tentativo passa. I gettoni sono file vuoti nella cartella dei limiti e si tolgono dopo 7 giorni.
 *
 * Risponde in JSON: {"ok":true} oppure {"ok":false,"errore":"…"}.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');

// Testi delle due caselle obbligatorie (parere del legale, 7/12/2026): devono restare identici a quelli di index.html.
const CONSENSO_EMAIL = 'Acconsento a essere contattato per email per la consulenza';
const CONSENSO_TELEFONO = 'Acconsento a essere contattato per telefono per la consulenza';
const MAX_ORA = 5;
// Da dove arriva la richiesta: chiave del campo «origine» => come si legge nella mail. Chiave vuota = «sito».
const ORIGINI = ['ebook' => "ebook «Il prezzo basso non basta» (link della mail)", 'pagina' => "pagina di un'asta",
                 'mail' => 'link di una nostra mail', 'scheda' => 'link nella Scheda Analisi'];
const FILE_CONTEGGIO = 'aoi-consulenze-conteggio.json';
const GIORNI_CONTEGGIO = 400;

/**
 * Contatore delle richieste di consulenza per giorno e per origine: SOLO numeri, nessun dato di chi scrive.
 * File nella cartella dei limiti: {"2026-12-22": {"sito": 2, "pagina": 1}, …}, ultimi GIORNI_CONTEGGIO giorni.
 * $aggiungi = false legge soltanto. Ritorna i numeri del giorno; se il file non si può leggere o scrivere, quelli che ha
 * (una richiesta non si perde mai per colpa del contatore).
 */
function conteggio_consulenze(string $cartella, string $giorno, string $origine, bool $aggiungi): array {
  $voci = array_fill_keys(array_merge(['sito'], array_keys(ORIGINI)), 0);
  $file = rtrim($cartella, '/') . '/' . FILE_CONTEGGIO;
  $h = @fopen($file, 'c+');
  if ($h === false) return $voci;
  if (!flock($h, $aggiungi ? LOCK_EX : LOCK_SH)) { fclose($h); return $voci; }
  $tutto = json_decode((string) stream_get_contents($h), true);
  if (!is_array($tutto)) $tutto = [];
  foreach (($tutto[$giorno] ?? []) as $k => $n) if (isset($voci[$k]) && is_int($n) && $n >= 0) $voci[$k] = $n;
  if ($aggiungi && isset($voci[$origine])) {
    $voci[$origine]++;
    $tutto[$giorno] = array_filter($voci);
    $limite = date('Y-m-d', strtotime($giorno . ' -' . GIORNI_CONTEGGIO . ' days'));
    $tutto = array_filter($tutto, fn($g) => is_string($g) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $g) && $g >= $limite, ARRAY_FILTER_USE_KEY);
    ksort($tutto);
    ftruncate($h, 0); rewind($h); fwrite($h, json_encode($tutto)); fflush($h);
  }
  flock($h, LOCK_UN); fclose($h);
  return $voci;
}

function rispondi(int $codice, array $dati): void {
  http_response_code($codice);
  echo json_encode($dati, JSON_UNESCAPED_UNICODE);
  exit;
}
function errore(int $codice, string $testo): void { rispondi($codice, ['ok' => false, 'errore' => $testo]); }
function campo(string $nome, int $max): string {
  $v = isset($_POST[$nome]) && is_string($_POST[$nome]) ? trim($_POST[$nome]) : '';
  $v = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $v) ?? '';
  return mb_substr($v, 0, $max);
}
function una_riga(string $s): string { return trim(preg_replace('/[\r\n\t]+/', ' ', $s) ?? ''); }
function intestazione(string $s): string { return '=?UTF-8?B?' . base64_encode($s) . '?='; }

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') errore(405, 'Metodo non consentito.');

// ── impostazioni ──
$percorsi = array_filter([getenv('CONSULENZA_IMPOSTAZIONI') ?: null, dirname(__DIR__) . '/impostazioni-consulenza.php', __DIR__ . '/impostazioni-consulenza.php']);
$imp = null;
foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; break; } }
if (!is_array($imp) || empty($imp['destinatario']) || empty($imp['mittente']))
  errore(500, 'Il servizio non è ancora configurato. Riprova più tardi.');
// ── ambiente (17/12/2026) ── Sul sito di prova il workflow «Sito di prova» carica ambiente-sito.php, che vale 'prova'.
// Le impostazioni devono dichiarare lo stesso ambiente ('ambiente' => 'prova'): un file copiato dalla produzione non
// viene usato, e viceversa.
$ambiente = @is_readable(__DIR__ . '/ambiente-sito.php') ? (string) (require __DIR__ . '/ambiente-sito.php') : 'produzione';
if (!in_array($ambiente, ['produzione', 'prova'], true) || ($imp['ambiente'] ?? 'produzione') !== $ambiente)
  errore(500, 'Sito «' . $ambiente . '»: le impostazioni sono di un altro ambiente o incomplete. Nessun dato è stato inviato.');
$imp['ambiente'] = $ambiente;

// ── spam: campo nascosto e tempo di compilazione ──
if (campo('sito_web', 200) !== '') rispondi(200, ['ok' => true]); // finto successo per i programmi automatici
$secondi = (int) campo('secondi', 10);
if ($secondi < 3) errore(400, 'Invio troppo rapido: attendi qualche secondo e riprova.');

// ── campi ──
$nome = una_riga(campo('nome', 120));
$recapito = una_riga(campo('recapito', 160));
$messaggio = campo('messaggio', 2000);
$okEmail = campo('consenso_email', 5) === '1';
$okTelefono = campo('consenso_telefono', 5) === '1';
$astaId = preg_match('/^\d{1,12}$/', campo('asta', 12)) ? campo('asta', 12) : '';
$pagina = una_riga(campo('pagina', 300));
// origine della richiesta (13/12): «ebook» = dal link della mail dell'ebook «Il prezzo basso non basta» (#consulenza-ebook).
// Dal 22/12/2026 anche «pagina» (modulo nella pagina di un'asta), «mail» (link di una nostra mail, ?da=mail) e «scheda»
// (link nella Scheda Analisi, ?da=scheda). Ogni altro valore vale «sito».
$origine = in_array(campo('origine', 10), array_keys(ORIGINI), true) ? campo('origine', 10) : '';

$mancano = [];
if ($nome === '') $mancano[] = 'nome';
if ($recapito === '') $mancano[] = 'telefono o email';
if (!$okEmail) $mancano[] = 'consenso al contatto per email';
if (!$okTelefono) $mancano[] = 'consenso al contatto per telefono';
if ($mancano) errore(400, 'Mancano: ' . implode(', ', $mancano) . '.');
$email = filter_var($recapito, FILTER_VALIDATE_EMAIL) ? $recapito : '';
if ($email === '' && !preg_match('/^[+()\d][\d\s().\/-]{5,}$/', $recapito))
  errore(400, 'Scrivi un numero di telefono o un indirizzo email valido.');

// ── limite: massimo MAX_ORA richieste all'ora dallo stesso IP ──
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$cartellaLimiti = $imp['cartella_limiti'] ?? sys_get_temp_dir();
$fileLimite = rtrim($cartellaLimiti, '/') . '/aoi-consulenza-' . hash('sha256', $ip . '|aoi') . '.json';
$adesso = time();
$invii = [];
if (@is_readable($fileLimite)) $invii = json_decode((string) @file_get_contents($fileLimite), true) ?: [];
$invii = array_values(array_filter($invii, fn($t) => is_int($t) && $t > $adesso - 3600));
if (count($invii) >= MAX_ORA) errore(429, 'Hai già inviato diverse richieste: riprova tra un\'ora oppure attendi che ti ricontattiamo.');

// ── doppio invio: gettone del modulo già visto = la richiesta è già arrivata ──
$fileGettone = '';
$gettone = campo('gettone', 64);
if (preg_match('/^[A-Za-z0-9-]{16,64}$/', $gettone)) {
  $cartellaGettoni = rtrim($cartellaLimiti, '/');
  if (mt_rand(1, 50) === 1) // pulizia ogni tanto: solo i gettoni di questo modulo, più vecchi di 7 giorni
    foreach (glob($cartellaGettoni . '/aoi-gettone-*.txt') ?: [] as $vecchio)
      if ((int) @filemtime($vecchio) < $adesso - 7 * 86400) @unlink($vecchio);
  $percorso = $cartellaGettoni . '/aoi-gettone-' . hash('sha256', $gettone . '|aoi') . '.txt';
  $h = @fopen($percorso, 'x'); // crea solo se non esiste: due invii simultanei non passano entrambi
  if ($h !== false) { fclose($h); $fileGettone = $percorso; }
  elseif (@is_file($percorso)) rispondi(200, ['ok' => true, 'doppione' => true]);
  // cartella non scrivibile: si invia come prima (meglio una mail doppia che una richiesta persa)
}

// ── l'asta, letta dai dati del sito (non da quello che manda il browser) ──
$asta = null;
if ($astaId !== '' && @is_readable(__DIR__ . "/dati/aste/$astaId.json"))
  $asta = json_decode((string) file_get_contents(__DIR__ . "/dati/aste/$astaId.json"), true);
$host = preg_replace('/[^a-z0-9.:-]/i', '', $_SERVER['HTTP_HOST'] ?? '');
$schema = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
$base = $schema . '://' . $host . rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/') . '/';

// ── email ──
date_default_timezone_set('Europe/Rome');
$quando = date('d/m/Y \a\l\l\e H:i');
// contatore per giorno e origine (solo numeri): qui si legge, si scrive dopo che la mail è partita
$voceOrigine = $origine === '' ? 'sito' : $origine;
$oggiPerOrigine = conteggio_consulenze($cartellaLimiti, date('Y-m-d'), $voceOrigine, false);
$oggiPerOrigine[$voceOrigine]++;
if ($asta) {
  $titoloAsta = trim(($asta['tip'] ?? 'Immobile') . ' a ' . ($asta['com'] ?? ''));
  $oggetto = "Richiesta di consulenza: $titoloAsta (asta $astaId)";
  $righeAsta = [
    'ASTA',
    "  $titoloAsta" . (!empty($asta['prov']) ? " ({$asta['prov']})" : ''),
    '  Tribunale di ' . ($asta['trib'] ?? '–') . ' · RGE ' . ($asta['rge'] ?? '–') . ' · lotto ' . ($asta['lotto'] ?? '–'),
    '  Offerta minima € ' . (isset($asta['off']) ? number_format((float) $asta['off'], 0, ',', '.') : '–') . ' · vendita del ' . (!empty($asta['data']) ? date('d/m/Y H:i', strtotime($asta['data'])) : '–'),
    "  Scheda sul sito: {$base}#asta/$astaId",
    // il link al Portale non sta più nei dati pubblici del sito (Daniele, 28/12/2026): nella mail interna si costruisce dal numero
    '  Asta sul PVP: ' . (ctype_digit((string) $astaId) ? 'https://pvp.giustizia.it/pvp/it/detail_annuncio.page?idAnnuncio=' . $astaId : '–'),
  ];
} elseif ($astaId !== '') {
  $oggetto = "Richiesta di consulenza (asta $astaId, non più in programma)";
  $righeAsta = ['ASTA', "  Numero $astaId: non è più tra le aste in programma."];
} else {
  $oggetto = 'Richiesta di consulenza (senza asta specifica)';
  $righeAsta = ['ASTA', '  Nessuna: richiesta generica dalla pagina principale.'];
}
if ($origine === 'ebook') $oggetto = 'Richiesta di consulenza dall\'ebook «Il prezzo basso non basta»';
$corpo = implode("\n", array_merge(
  ['Nuova richiesta di consulenza dal sito AsteOnline Italia.', ''],
  ['CHI SCRIVE', "  Nome: $nome", "  Recapito: $recapito", ''],
  ['MESSAGGIO', $messaggio !== '' ? '  ' . str_replace("\n", "\n  ", $messaggio) : '  (nessun messaggio)', ''],
  $righeAsta, [''],
  ['CONSENSI (caselle obbligatorie, non preselezionate)', "  Accettato: «" . CONSENSO_EMAIL . "» il $quando",
   "  Accettato: «" . CONSENSO_TELEFONO . "» il $quando", "  Informativa privacy: presa visione", "  Indirizzo IP: $ip",
   "  Pagina: " . ($pagina !== '' ? $pagina : $base),
   "  Origine: " . (ORIGINI[$origine] ?? 'sito'),
   "  Richieste di oggi per origine, questa compresa: " . implode(' · ', array_map(fn($k, $n) => "$k $n", array_keys($oggiPerOrigine), $oggiPerOrigine)), ''],
  ['La prima consulenza è sempre gratuita: ricontattare nel più breve tempo possibile.']
));

$mittente = una_riga((string) $imp['mittente']);
$intestazioni = [
  'From: ' . intestazione('AsteOnline Italia') . " <$mittente>",
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=UTF-8',
  'Content-Transfer-Encoding: 8bit',
];
if ($email !== '') $intestazioni[] = 'Reply-To: ' . intestazione($nome) . " <$email>";

$modo = $imp['modo'] ?? 'mail';
if ($modo === 'file') {
  // prova in locale: l'email viene scritta in un file invece di essere spedita
  $riga = "==== " . date('c') . "\nA: {$imp['destinatario']}\nOggetto: $oggetto\n" . implode("\n", $intestazioni) . "\n\n$corpo\n\n";
  $ok = @file_put_contents($imp['file_prova'] ?? (sys_get_temp_dir() . '/aoi-consulenze.txt'), $riga, FILE_APPEND) !== false;
} else {
  $ok = mail((string) $imp['destinatario'], intestazione($oggetto), $corpo, implode("\r\n", $intestazioni), '-f' . $mittente);
}
if (!$ok) {
  if ($fileGettone !== '') @unlink($fileGettone); // il nuovo tentativo con lo stesso modulo deve poter passare
  errore(502, 'Non siamo riusciti a inviare la richiesta. Riprova tra qualche minuto.');
}

$invii[] = $adesso;
@file_put_contents($fileLimite, json_encode($invii), LOCK_EX);
conteggio_consulenze($cartellaLimiti, date('Y-m-d'), $voceOrigine, true);
rispondi(200, ['ok' => true]);
