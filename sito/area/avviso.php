<?php
/**
 * AsteOnline Italia: avvisa lo staff per email quando un cliente registrato invia una richiesta
 * (consulenza, contatto, cancellazione) o chiede l'analisi di una perizia.
 *
 * La richiesta è già nel database quando questa pagina viene chiamata: l'avviso è solo una
 * comodità per lo staff. Se non parte, la richiesta resta comunque nella pagina «Richieste».
 *
 * Non ci si fida di quello che manda il browser. Il browser manda solo: il tipo, il numero della
 * richiesta e il proprio gettone di accesso. Con quel gettone questa pagina rilegge la richiesta
 * dal database (viste `mie_richieste` / `mie_analisi`, che mostrano solo le righe di chi ha fatto
 * l'accesso): se non la trova, o è vecchia, o l'avviso è già partito, non spedisce nulla.
 * Qui non serve e non va messa nessuna chiave segreta del database.
 *
 * L'email riporta nome e telefono del cliente, se presenti, letti dal database (`mio_profilo`),
 * così lo staff può richiamare subito. Il messaggio del cliente e il resto si leggono nella
 * pagina «Richieste» dell'area gestione, dopo l'accesso.
 *
 * Impostazioni: lo stesso `impostazioni-consulenza.php` di sempre (vedi il file di esempio),
 * con in più `supabase_url` e `supabase_chiave` (la chiave PUBBLICA, la stessa di config.js).
 *
 * Risponde in JSON: {"ok":true} oppure {"ok":false,"errore":"…"}.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');

/** Oltre questo tempo dalla creazione la richiesta non genera più avvisi. */
const MINUTI_VALIDITA = 15;

function rispondi(int $codice, array $dati): void {
  http_response_code($codice);
  echo json_encode($dati, JSON_UNESCAPED_UNICODE);
  exit;
}
function errore(int $codice, string $testo): void { rispondi($codice, ['ok' => false, 'errore' => $testo]); }
function una_riga(string $s): string { return trim(preg_replace('/[\r\n\t]+/', ' ', $s) ?? ''); }
function intestazione(string $s): string { return '=?UTF-8?B?' . base64_encode($s) . '?='; }
function inviato(string $nome): string { return isset($_POST[$nome]) && is_string($_POST[$nome]) ? trim($_POST[$nome]) : ''; }

/** GET verso il database con il gettone del cliente. Restituisce [codice HTTP, corpo] oppure null. */
function leggi(string $indirizzo, array $intestazioni): ?array {
  if (function_exists('curl_init')) {
    $c = curl_init($indirizzo);
    curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $intestazioni,
      CURLOPT_TIMEOUT => 8, CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_FOLLOWLOCATION => false]);
    $corpo = curl_exec($c);
    $codice = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE);
    return $corpo === false ? null : [$codice, (string) $corpo];
  }
  $contesto = stream_context_create(['http' => ['method' => 'GET', 'header' => implode("\r\n", $intestazioni),
    'timeout' => 8, 'ignore_errors' => true, 'follow_location' => 0]]);
  $corpo = @file_get_contents($indirizzo, false, $contesto);
  if ($corpo === false) return null;
  $prima = (function_exists('http_get_last_response_headers') ? http_get_last_response_headers() : ($http_response_header ?? null))[0] ?? '';
  $codice = preg_match('/\s(\d{3})(\s|$)/', $prima, $m) ? (int) $m[1] : 0;
  return [$codice, $corpo];
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') errore(405, 'Metodo non consentito.');

// ── impostazioni ──
$percorsi = array_filter([getenv('CONSULENZA_IMPOSTAZIONI') ?: null,
  dirname(__DIR__, 2) . '/impostazioni-consulenza.php', dirname(__DIR__) . '/impostazioni-consulenza.php']);
$imp = null;
foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; break; } }
if (!is_array($imp) || empty($imp['destinatario']) || empty($imp['mittente']) || empty($imp['supabase_url']) || empty($imp['supabase_chiave']))
  errore(500, 'Avviso non configurato.');

// ── cosa manda il browser: tipo, numero, gettone ──
$tipo = inviato('tipo');
$id = inviato('id');
$gettone = inviato('gettone');
if (!in_array($tipo, ['richiesta', 'analisi'], true) || !preg_match('/^\d{1,12}$/', $id)
    || !preg_match('/^[A-Za-z0-9._-]{20,4000}$/', $gettone))
  errore(400, 'Dati non validi.');

// ── la richiesta, riletta dal database con il gettone del cliente ──
$vista = $tipo === 'analisi' ? 'mie_analisi' : 'mie_richieste';
$colonne = $tipo === 'analisi' ? 'id,id_annuncio,richiesta_il' : 'id,tipo,id_annuncio,creato_il';
$risposta = leggi(rtrim((string) $imp['supabase_url'], '/') . "/rest/v1/$vista?id=eq.$id&select=$colonne",
  ['apikey: ' . $imp['supabase_chiave'], 'Authorization: Bearer ' . $gettone, 'Accept: application/json']);
if ($risposta === null || $risposta[0] >= 500) errore(502, 'Database non raggiungibile.');
if ($risposta[0] !== 200) errore(403, 'Accesso non valido.');
$righe = json_decode($risposta[1], true);
if (!is_array($righe) || count($righe) !== 1 || !is_array($righe[0])) errore(404, 'Richiesta non trovata.');
$riga = $righe[0];

$creata = strtotime((string) ($riga[$tipo === 'analisi' ? 'richiesta_il' : 'creato_il'] ?? ''));
if ($creata === false || abs(time() - $creata) > MINUTI_VALIDITA * 60) rispondi(200, ['ok' => true, 'inviato' => false]);

// ── un solo avviso per richiesta ──
$cartella = rtrim((string) ($imp['cartella_limiti'] ?? sys_get_temp_dir()), '/');
$segno = "$cartella/aoi-avviso-$tipo-$id.txt";
$f = @fopen($segno, 'x'); // fallisce se esiste già: due chiamate insieme non spediscono due volte
if ($f === false) rispondi(200, ['ok' => true, 'inviato' => false]);
fclose($f);

// ── nome e telefono del cliente, se presenti (se la lettura fallisce l'avviso parte lo stesso) ──
$nome = $telefono = '';
$profilo = leggi(rtrim((string) $imp['supabase_url'], '/') . '/rest/v1/mio_profilo?select=nome,cognome,telefono',
  ['apikey: ' . $imp['supabase_chiave'], 'Authorization: Bearer ' . $gettone, 'Accept: application/json']);
if ($profilo !== null && $profilo[0] === 200) {
  $p = json_decode($profilo[1], true);
  if (is_array($p) && isset($p[0]) && is_array($p[0])) {
    $pulito = fn($v) => mb_substr(una_riga(preg_replace('/[\x00-\x1F\x7F]/u', ' ', is_string($v) ? $v : '') ?? ''), 0, 120);
    $nome = trim($pulito($p[0]['nome'] ?? '') . ' ' . $pulito($p[0]['cognome'] ?? ''));
    $telefono = $pulito($p[0]['telefono'] ?? '');
  }
}

// ── email ──
date_default_timezone_set('Europe/Rome');
$nomi = ['consulenza' => 'Richiesta di consulenza', 'contatto' => 'Richiesta di contatto',
  'cancellazione' => 'Richiesta di cancellazione dell\'account'];
$cosa = $tipo === 'analisi' ? 'Richiesta di analisi della perizia' : ($nomi[$riga['tipo'] ?? ''] ?? 'Nuova richiesta');
$asta = isset($riga['id_annuncio']) && preg_match('/^\d{1,12}$/', (string) $riga['id_annuncio']) ? (string) $riga['id_annuncio'] : '';

$host = preg_replace('/[^a-z0-9.:-]/i', '', $_SERVER['HTTP_HOST'] ?? '');
$schema = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
$sito = $schema . '://' . $host . rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/', 2)), '/') . '/';
$gestione = una_riga((string) ($imp['indirizzo_gestione'] ?? ($sito . 'gestione/richieste.html')));

$oggetto = "$cosa n. $id" . ($asta !== '' ? " (asta $asta)" : '');
$corpo = implode("\n", [
  "$cosa da un cliente registrato del sito AsteOnline Italia.",
  '',
  "  Numero: $id",
  '  Arrivata il ' . date('d/m/Y \a\l\l\e H:i', $creata),
  '  Asta: ' . ($asta !== '' ? "n. $asta · {$sito}#asta/$asta" : 'nessuna in particolare'),
  '',
  '  Cliente: ' . ($nome !== '' ? $nome : '(nome non presente)'),
  '  Telefono: ' . ($telefono !== '' ? $telefono : '(non presente)'),
  '',
  'Il messaggio del cliente e gli altri dati si leggono nell\'area gestione, pagina «Richieste»:',
  "  $gestione",
  '',
  $tipo === 'analisi'
    ? 'L\'analisi va scritta e resa pronta da una persona dello staff.'
    : ($cosa === $nomi['cancellazione'] ? 'La cancellazione dei dati va fatta entro un mese dalla richiesta.'
        : 'La prima consulenza è sempre gratuita: ricontattare nel più breve tempo possibile.'),
]);

$mittente = una_riga((string) $imp['mittente']);
$intestazioni = [
  'From: ' . intestazione('AsteOnline Italia') . " <$mittente>",
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=UTF-8',
  'Content-Transfer-Encoding: 8bit',
];
if (($imp['modo'] ?? 'mail') === 'file') {
  // prova in locale: l'email viene scritta in un file invece di essere spedita
  $testo = "==== " . date('c') . "\nA: {$imp['destinatario']}\nOggetto: $oggetto\n" . implode("\n", $intestazioni) . "\n\n$corpo\n\n";
  $ok = @file_put_contents($imp['file_prova'] ?? (sys_get_temp_dir() . '/aoi-consulenze.txt'), $testo, FILE_APPEND) !== false;
} else {
  $ok = mail((string) $imp['destinatario'], intestazione($oggetto), $corpo, implode("\r\n", $intestazioni), '-f' . $mittente);
}
if (!$ok) { @unlink($segno); errore(502, 'Avviso non inviato.'); } // si potrà riprovare
rispondi(200, ['ok' => true, 'inviato' => true]);
