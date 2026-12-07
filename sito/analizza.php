<?php
/**
 * AsteOnline Italia: richiesta di analisi da un link (Idealista / Immobiliare.it).
 *
 *   POST  link, email, contatto (facoltativo: 1 = vuole essere ricontattato), sito_web (trappola), secondi → crea la richiesta in coda, risponde {ok, codice, posizione}
 *   GET   ?codice=…                                           → stato della richiesta {ok, stato, posizione, asta_trovata, email (mascherata), email_inviata, servizio_attivo}
 *
 * Consegna SOLO via mail (decisione di Daniele, 6/12/2026): il codice che torna al browser serve solo a seguire lo stato.
 * La scheda si apre con un altro codice (codice_scheda, migration 0015), che sta solo nella mail.
 *
 * La coda sta nel database (funzioni richiesta_crea e richiesta_stato, migration 0013): questo file le chiama
 * con la chiave anon di Supabase, che può eseguire SOLO quelle due funzioni. La chiave sta in
 * `impostazioni-coda.php`, caricato una volta a mano su Aruba (vedi `impostazioni-coda.esempio.php`), mai nel repo.
 * Dove lo cerca, in ordine: variabile d'ambiente ANALISI_IMPOSTAZIONI; la cartella sopra questa; questa cartella.
 *
 * Protezione dallo spam: campo nascosto, invio troppo rapido (< 3 s), massimo 5 richieste all'ora dallo stesso IP
 * (anche nel database), controlli sui campi qui e nel database.
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Robots-Tag: noindex');
header('Cache-Control: no-store');

const MAX_ORA = 5;
const ERRORI = [
  'link_non_valido' => [400, 'Incolla il link di un annuncio di Idealista o Immobiliare.it (deve cominciare con https://).'],
  'email_non_valida' => [400, 'Scrivi un indirizzo email valido.'],
  'troppe_richieste' => [429, 'Hai già inviato diverse richieste: riprova tra un\'ora.'],
  'coda_piena' => [503, 'In questo momento abbiamo molte richieste: riprova tra qualche ora.'],
  'non_trovata' => [404, 'Richiesta non trovata.'],
];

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

// ── impostazioni ──
$percorsi = array_filter([getenv('ANALISI_IMPOSTAZIONI') ?: null, dirname(__DIR__) . '/impostazioni-coda.php', __DIR__ . '/impostazioni-coda.php']);
$imp = null;
foreach ($percorsi as $p) { if (@is_readable($p)) { $imp = require $p; break; } }
if (!is_array($imp) || empty($imp['supabase_url']) || empty($imp['anon_key']))
  errore(500, 'Il servizio non è ancora configurato. Riprova più tardi.');

/** Chiama una funzione del database con la chiave anon; ritorna il JSON della risposta o null se il servizio non risponde. */
function rpc(array $imp, string $funzione, array $argomenti): ?array {
  $url = rtrim((string) $imp['supabase_url'], '/') . '/rest/v1/rpc/' . $funzione;
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode($argomenti, JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'apikey: ' . $imp['anon_key'], 'Authorization: Bearer ' . $imp['anon_key']],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 10,
  ]);
  $corpo = curl_exec($ch);
  $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
  if ($corpo === false || $http < 200 || $http >= 300) return null;
  $j = json_decode((string) $corpo, true);
  return is_array($j) ? $j : null;
}
function risposta_funzione(?array $r): void {
  if ($r === null) errore(502, 'Il servizio non risponde in questo momento. Riprova tra qualche minuto.');
  if (!empty($r['ok'])) rispondi(200, $r);
  [$http, $testo] = ERRORI[$r['errore'] ?? ''] ?? [400, 'Richiesta non valida.'];
  errore($http, $testo);
}

$metodo = $_SERVER['REQUEST_METHOD'] ?? '';

// ── stato di una richiesta ──
if ($metodo === 'GET') {
  $codice = isset($_GET['codice']) && is_string($_GET['codice']) ? $_GET['codice'] : '';
  if (!preg_match('/^[a-f0-9]{32}$/', $codice)) errore(400, 'Codice non valido.');
  $r = rpc($imp, 'richiesta_stato', ['p_codice' => $codice]);
  // Consegna solo via mail: allo schermo arrivano solo stato, posizione, asta trovata sì/no ed email mascherata.
  // Mai l'esito, la scheda o il suo link, anche se il database ne restituisse di più (migration 0015 non ancora applicata).
  if (is_array($r) && !empty($r['ok'])) {
    $r = array_intersect_key($r, array_flip(['ok', 'stato', 'posizione', 'asta_trovata', 'email', 'email_inviata', 'servizio_attivo']));
    if (isset($r['email']) && !preg_match('/^[^@\s]{1,2}\*\*\*@[^@\s]+$/', (string) $r['email'])) unset($r['email']);
  }
  risposta_funzione($r);
}
if ($metodo !== 'POST') errore(405, 'Metodo non consentito.');

// ── nuova richiesta ──
if (campo('sito_web', 200) !== '') rispondi(200, ['ok' => true, 'codice' => str_repeat('0', 32), 'posizione' => 1]); // finto successo ai programmi automatici
if ((int) campo('secondi', 10) < 3) errore(400, 'Invio troppo rapido: attendi qualche secondo e riprova.');
$link = campo('link', 500);
$email = campo('email', 200);
$contatto = campo('contatto', 5) === '1'; // casella FACOLTATIVA: la scheda si riceve anche senza
if (!preg_match('~^https://(www\.)?(idealista\.it|immobiliare\.it)/[^\s]+$~i', $link)) errore(400, ERRORI['link_non_valido'][1]);
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) errore(400, ERRORI['email_non_valida'][1]);

// ── limite per IP (file) ──
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
$cartella = $imp['cartella_limiti'] ?? sys_get_temp_dir();
$fileLimite = rtrim((string) $cartella, '/') . '/aoi-analisi-' . hash('sha256', $ip . '|aoi') . '.json';
$adesso = time();
$invii = [];
if (@is_readable($fileLimite)) $invii = json_decode((string) @file_get_contents($fileLimite), true) ?: [];
$invii = array_values(array_filter($invii, fn($t) => is_int($t) && $t > $adesso - 3600));
if (count($invii) >= MAX_ORA) errore(429, ERRORI['troppe_richieste'][1]);

$r = rpc($imp, 'richiesta_crea', [
  'p_link' => $link, 'p_email' => $email, 'p_consenso_contatto' => $contatto,
  'p_ip_hash' => hash('sha256', $ip . '|' . ($imp['sale_ip'] ?? 'aoi')),
]);
if (!empty($r['ok'])) {
  $invii[] = $adesso;
  @file_put_contents($fileLimite, json_encode($invii), LOCK_EX);
}
risposta_funzione($r);
